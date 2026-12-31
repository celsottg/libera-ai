import {
  contaAtiva,
  usuarioPublico,
  type SessaoComConta,
  type Tokens,
} from '../domain/modelo';
import {
  validarEmail,
  validarSenha,
  verificarCampos,
} from '../domain/validacao';
import { FalhaIdentidade, consultarBanco } from './falha';
import type { ControleTentativas } from './limites';
import type {
  Auth,
  Coordenacao,
  Ocorrencias,
  RelogioIdentidade,
  Renovacao,
  RepositorioIdentidade,
  SegredosIdentidade,
} from './portas';

export const VALIDADE_SESSAO_MS = 30 * 24 * 60 * 60_000;
const ANTECEDENCIA_RENOVACAO_MS = 60_000;

export interface ContextoSessao {
  identificadorHash: string;
  usuario: ReturnType<typeof usuarioPublico>;
  csrfToken: string;
  ator: { id: bigint; perfil: 'CLIENTE' | 'ANALISTA' };
}

export class SessoesIdentidade {
  constructor(
    private readonly repositorio: RepositorioIdentidade,
    private readonly auth: Pick<
      Auth,
      'autenticarNoProvedor' | 'renovarNoProvedor' | 'revogarNoProvedor'
    >,
    private readonly segredos: SegredosIdentidade,
    private readonly relogio: RelogioIdentidade,
    private readonly coordenacao: Coordenacao,
    private readonly limites: Pick<ControleTentativas, 'reservarLogin'>,
    private readonly ocorrencias: Ocorrencias,
    private readonly prazoSaida: () => AbortSignal = () =>
      new AbortController().signal,
  ) {}

  async entrar(entrada: Record<string, unknown>, origem: string) {
    verificarCampos(entrada, ['email', 'senha']);
    const email = validarEmail(entrada.email);
    const senha = validarSenha(entrada.senha, 'senha', 1);
    const chaveConta = this.segredos.chaveLimite(email);
    const reserva = this.limites.reservarLogin(chaveConta, origem);
    try {
      return await this.coordenacao.porConta(chaveConta, async () => {
        const resultado = await this.auth
          .autenticarNoProvedor({ email, senha })
          .catch(() => ({
            tipo: 'incerto' as const,
            codigoAuth: 'sem_resposta' as const,
          }));
        if (resultado.tipo === 'recusa')
          throw new FalhaIdentidade('CREDENCIAIS_INVALIDAS');
        if (resultado.tipo === 'incerto') {
          this.ocorrencias.registrar(
            'LOGIN_AUTH_INDISPONIVEL',
            resultado.codigoAuth,
          );
          if ('accessToken' in resultado && resultado.accessToken)
            await this.revogarNoAuth(resultado.accessToken);
          throw new FalhaIdentidade('SERVICO_INDISPONIVEL');
        }

        try {
          const conta = await consultarBanco(() =>
            this.repositorio.buscarContaPorEmail(email),
          );
          if (!contaAtiva(conta) || resultado.authId !== conta.authId)
            throw new FalhaIdentidade('CREDENCIAIS_INVALIDAS');
          const cookie = this.segredos.token();
          const identificadorHash = this.segredos.hashToken(cookie);
          const tokensCifrados = this.segredos.cifrarTokens(
            resultado.tokens,
            identificadorHash,
          );
          const criadaEm = this.relogio.agora();
          const expiraEm = criadaEm + VALIDADE_SESSAO_MS;
          const csrfToken = this.segredos.csrfDaSessao(cookie);
          await consultarBanco(() =>
            this.repositorio.criarSessao({
              usuarioId: conta.id,
              identificadorHash,
              tokensCifrados,
              criadaEm,
              expiraEm,
            }),
          );
          reserva.devolver();
          return {
            cookie,
            usuario: usuarioPublico(conta),
            csrfToken,
            expiraEm: new Date(expiraEm).toISOString(),
          };
        } catch (erro) {
          await this.revogarNoAuth(resultado.tokens.accessToken);
          throw erro;
        }
      });
    } catch (erro) {
      if (!(
        erro instanceof FalhaIdentidade &&
        erro.codigo === 'CREDENCIAIS_INVALIDAS'
      ))
        reserva.devolver();
      throw erro;
    }
  }

  async identificar(
    cookie: string | undefined,
    renovar: boolean,
  ): Promise<ContextoSessao | null> {
    if (!cookie || !/^[A-Za-z0-9_-]{43}$/.test(cookie)) return null;
    const identificadorHash = this.segredos.hashToken(cookie);
    let sessao = await this.buscarAtiva(identificadorHash);
    if (!sessao) return null;
    const tokens = await this.lerTokens(sessao);
    if (!tokens) return null;

    if (
      renovar &&
      tokens.expiraEm <= this.relogio.agora() + ANTECEDENCIA_RENOVACAO_MS
    ) {
      const renovada = await this.coordenacao.porRenovacao(
        identificadorHash,
        () => this.renovar(identificadorHash),
      );
      sessao = renovada.sessao;
      if (!sessao) return null;
    }

    return {
      identificadorHash,
      usuario: usuarioPublico(sessao.usuario),
      csrfToken: this.segredos.csrfDaSessao(cookie),
      ator: { id: sessao.usuario.id, perfil: sessao.usuario.perfil },
    };
  }

  private async buscarAtiva(identificadorHash: string) {
    const sessao = await consultarBanco(() =>
      this.repositorio.buscarSessaoComConta(identificadorHash),
    );
    return sessao &&
      sessao.revogadaEm === null &&
      sessao.expiraEm > this.relogio.agora() &&
      contaAtiva(sessao.usuario)
      ? sessao
      : null;
  }

  private async lerTokens(sessao: SessaoComConta): Promise<Tokens | null> {
    try {
      return this.segredos.decifrarTokens(
        sessao.tokensCifrados,
        sessao.identificadorHash,
      );
    } catch {
      this.ocorrencias.registrar('TOKENS_ILEGIVEIS');
      await consultarBanco(() =>
        this.repositorio.revogarSessao(
          sessao.identificadorHash,
          this.relogio.agora(),
          sessao.tokensCifrados,
        ),
      );
      return null;
    }
  }

  private async renovar(hash: string): Promise<Renovacao> {
    const sessao = await this.buscarAtiva(hash);
    if (!sessao) return { sessao: null };
    const tokens = await this.lerTokens(sessao);
    if (!tokens) return { sessao: null };
    if (tokens.expiraEm > this.relogio.agora() + ANTECEDENCIA_RENOVACAO_MS)
      return { sessao };

    const resultado = await this.auth
      .renovarNoProvedor(tokens.refreshToken)
      .catch(() => ({
        tipo: 'incerto' as const,
        codigoAuth: 'sem_resposta' as const,
      }));
    if (resultado.tipo === 'incerto') {
      this.ocorrencias.registrar('RENOVACAO_AUTH_FALHOU', resultado.codigoAuth);
      if (tokens.expiraEm <= this.relogio.agora())
        throw new FalhaIdentidade('SERVICO_INDISPONIVEL');
      return { sessao: await this.buscarAtiva(hash) };
    }

    if (
      resultado.tipo === 'recusa' ||
      resultado.authId !== sessao.usuario.authId
    ) {
      const revogada = await consultarBanco(() =>
        this.repositorio.revogarSessao(
          hash,
          this.relogio.agora(),
          sessao.tokensCifrados,
        ),
      );
      if (resultado.tipo === 'sucesso')
        await this.revogarNoAuth(resultado.tokens.accessToken);
      return {
        sessao: revogada ? null : await this.buscarAtiva(hash),
        revogouNoAuth: Boolean(revogada),
      };
    }

    const agora = this.relogio.agora();
    const expiraEm = agora + VALIDADE_SESSAO_MS;
    const tokensCifrados = this.segredos.cifrarTokens(resultado.tokens, hash);
    const atualizou = await consultarBanco(() =>
      this.repositorio.substituirTokensSeAtiva(
        hash,
        sessao.tokensCifrados,
        tokensCifrados,
        agora,
        expiraEm,
      ),
    );
    if (atualizou) return { sessao: { ...sessao, tokensCifrados, expiraEm } };
    const atual = await this.buscarAtiva(hash);
    if (atual) return { sessao: atual };
    await this.revogarNoAuth(resultado.tokens.accessToken);
    return { sessao: null, revogouNoAuth: true };
  }

  async encerrar(contexto: ContextoSessao | null, limparCookie: () => void) {
    if (!contexto) return;
    const hash = contexto.identificadorHash;
    const renovacaoInicial = this.coordenacao.renovacaoPendente(hash);
    const sessao = await consultarBanco(() =>
      this.repositorio.revogarSessao(hash, this.relogio.agora()),
    );
    limparCookie();
    if (!sessao) return;

    try {
      const sinal = this.prazoSaida();
      const renovacao =
        this.coordenacao.renovacaoPendente(hash) ?? renovacaoInicial;
      const resultado = renovacao
        ? await aguardarRenovacao(renovacao, sinal)
        : undefined;
      if (resultado?.revogouNoAuth) return;
      const tokens = this.segredos.decifrarTokens(
        resultado?.sessao?.tokensCifrados ?? sessao.tokensCifrados,
        hash,
      );
      if (tokens.expiraEm > this.relogio.agora()) {
        await this.revogarNoAuth(tokens.accessToken, sinal);
        return;
      }
      const renovados = await this.auth.renovarNoProvedor(
        tokens.refreshToken,
        sinal,
      );
      if (renovados.tipo === 'sucesso')
        await this.revogarNoAuth(renovados.tokens.accessToken, sinal);
      if (renovados.tipo === 'incerto')
        this.ocorrencias.registrar(
          'REVOGACAO_AUTH_FALHOU',
          renovados.codigoAuth,
        );
    } catch {
      this.ocorrencias.registrar('REVOGACAO_AUTH_FALHOU');
    }
  }

  private async revogarNoAuth(accessToken: string, sinal?: AbortSignal) {
    const resultado = await (
      sinal
        ? this.auth.revogarNoProvedor(accessToken, sinal)
        : this.auth.revogarNoProvedor(accessToken)
    ).catch(() => ({
      tipo: 'incerto' as const,
      codigoAuth: 'sem_resposta' as const,
    }));
    if (resultado.tipo !== 'sucesso')
      this.ocorrencias.registrar('REVOGACAO_AUTH_FALHOU', resultado.codigoAuth);
  }
}

async function aguardarRenovacao(
  renovacao: Promise<Renovacao>,
  sinal: AbortSignal,
): Promise<Renovacao> {
  sinal.throwIfAborted();
  let abortar: () => void = () => {};
  const expirou = new Promise<never>((_resolve, rejeitar) => {
    abortar = () => rejeitar(new Error('Prazo da saída encerrado.'));
    sinal.addEventListener('abort', abortar, { once: true });
  });
  try {
    return await Promise.race([renovacao, expirou]);
  } finally {
    sinal.removeEventListener('abort', abortar);
  }
}
