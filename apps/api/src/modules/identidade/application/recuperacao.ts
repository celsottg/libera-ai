import { contaAtiva, obterPergunta } from '../domain/modelo';
import {
  exigirTexto,
  validarEmail,
  validarResposta,
  validarSenha,
  verificarCampos,
} from '../domain/validacao';
import { FalhaIdentidade, consultarBanco } from './falha';
import type { ControleTentativas } from './limites';
import type {
  Auth,
  Coordenacao,
  HashResposta,
  Ocorrencias,
  RelogioIdentidade,
  RepositorioIdentidade,
  SegredosIdentidade,
} from './portas';

const VALIDADE_MS = 5 * 60_000;

export class RecuperacaoIdentidade {
  constructor(
    private readonly repositorio: Pick<
      RepositorioIdentidade,
      | 'buscarContaPorEmail'
      | 'buscarContaPorId'
      | 'emitirAutorizacao'
      | 'consumirAutorizacaoERevogarAcessos'
    >,
    private readonly auth: Pick<Auth, 'alterarSenhaNoProvedor'>,
    private readonly respostas: Pick<HashResposta, 'verificar'>,
    private readonly segredos: Pick<
      SegredosIdentidade,
      | 'uuid'
      | 'token'
      | 'hashToken'
      | 'chaveLimite'
      | 'perguntaFicticia'
      | 'emitirDesafio'
      | 'validarDesafio'
    >,
    private readonly relogio: RelogioIdentidade,
    private readonly coordenacao: Pick<Coordenacao, 'porConta'>,
    private readonly limites: Pick<ControleTentativas, 'reservarRecuperacao'>,
    private readonly ocorrencias: Ocorrencias,
  ) {}

  async iniciar(entrada: Record<string, unknown>) {
    verificarCampos(entrada, ['email']);
    const email = validarEmail(entrada.email);
    const conta = await consultarBanco(() =>
      this.repositorio.buscarContaPorEmail(email),
    );
    const cadastrada =
      contaAtiva(conta) && conta.respostaHash
        ? obterPergunta(conta.perguntaCodigo)
        : undefined;
    const pergunta =
      cadastrada?.codigo ?? this.segredos.perguntaFicticia(email);
    const expiraEm = this.relogio.agora() + VALIDADE_MS;
    const tentativa = this.segredos.emitirDesafio({
      id: this.segredos.uuid(),
      pergunta,
      usuarioId: cadastrada && conta ? conta.id : null,
      chaveConta: this.segredos.chaveLimite(email),
      expiraEm,
    });
    return { tentativa, pergunta, expiraEm: new Date(expiraEm).toISOString() };
  }

  async validarResposta(entrada: Record<string, unknown>, origem: string) {
    let referencia: string;
    let resposta: string;
    try {
      verificarCampos(entrada, ['tentativa', 'resposta']);
      referencia = exigirTexto(entrada.tentativa, 'tentativa');
      resposta = validarResposta(entrada.resposta);
    } catch {
      throw new FalhaIdentidade('TENTATIVA_INVALIDA');
    }
    const tentativa = this.segredos.validarDesafio(referencia);
    const reserva = this.limites.reservarRecuperacao(
      tentativa?.chaveConta,
      origem,
    );
    const validar = async () => {
      const usuarioId = tentativa?.usuarioId ?? 0n;
      const conta = await consultarBanco(() =>
        this.repositorio.buscarContaPorId(usuarioId),
      );
      const hash =
        tentativa &&
        tentativa.usuarioId !== null &&
        this.relogio.agora() < tentativa.expiraEm &&
        contaAtiva(conta) &&
        conta.perguntaCodigo === tentativa.pergunta
          ? conta.respostaHash
          : null;
      const acerto = await this.respostas.verificar(resposta, hash);
      const agora = this.relogio.agora();
      if (
        !tentativa ||
        !conta ||
        !hash ||
        !acerto ||
        agora >= tentativa.expiraEm
      )
        throw new FalhaIdentidade('TENTATIVA_INVALIDA');
      const autorizacao = this.segredos.token();
      const expiraEm = agora + VALIDADE_MS;
      if (
        !(await consultarBanco(() =>
          this.repositorio.emitirAutorizacao({
            usuarioId: conta.id,
            tentativaId: tentativa.id,
            tokenHash: this.segredos.hashToken(autorizacao),
            emitidaEm: agora,
            expiraEm,
          }),
        ))
      ) {
        reserva.devolver();
        throw new FalhaIdentidade('TENTATIVA_INVALIDA');
      }
      reserva.devolver();
      return { autorizacao, expiraEm: new Date(expiraEm).toISOString() };
    };
    try {
      return await (tentativa
        ? this.coordenacao.porConta(tentativa.chaveConta, validar)
        : validar());
    } catch (erro) {
      if (!(
        erro instanceof FalhaIdentidade && erro.codigo === 'TENTATIVA_INVALIDA'
      ))
        reserva.devolver();
      throw erro;
    }
  }

  async redefinir(entrada: Record<string, unknown>): Promise<void> {
    verificarCampos(entrada, [
      'tentativa',
      'autorizacao',
      'novaSenha',
      'confirmacaoSenha',
    ]);
    const senha = validarSenha(entrada.novaSenha, 'novaSenha', 15);
    const confirmacao = validarSenha(
      entrada.confirmacaoSenha,
      'confirmacaoSenha',
      15,
    );
    if (senha !== confirmacao) throw new FalhaIdentidade('SENHAS_DIVERGENTES');
    const referencia = exigirTexto(entrada.tentativa, 'tentativa');
    const token = exigirTexto(entrada.autorizacao, 'autorizacao');
    const tentativa = this.segredos.validarDesafio(referencia);
    if (!tentativa || tentativa.usuarioId === null)
      throw new FalhaIdentidade('AUTORIZACAO_INVALIDA');

    const usuarioId = tentativa.usuarioId;
    await this.coordenacao.porConta(tentativa.chaveConta, async () => {
      const authId = await consultarBanco(() =>
        this.repositorio.consumirAutorizacaoERevogarAcessos({
          usuarioId,
          tentativaId: tentativa.id,
          tokenHash: this.segredos.hashToken(token),
          agora: this.relogio.agora(),
        }),
      );
      if (!authId) throw new FalhaIdentidade('AUTORIZACAO_INVALIDA');
      const resultado = await this.auth
        .alterarSenhaNoProvedor(authId, senha)
        .catch(() => ({
          tipo: 'incerto' as const,
          codigoAuth: 'sem_resposta' as const,
        }));
      if (resultado.tipo === 'incerto') {
        this.ocorrencias.registrar('REDEFINICAO_INCERTA', resultado.codigoAuth);
        throw new FalhaIdentidade('REDEFINICAO_INCERTA', {
          limparSessao: true,
        });
      }
      if (resultado.tipo === 'recusa') {
        this.ocorrencias.registrar(
          'REDEFINICAO_AUTH_RECUSADA',
          resultado.codigoAuth,
        );
        throw new FalhaIdentidade('SERVICO_INDISPONIVEL', {
          limparSessao: true,
        });
      }
    });
  }
}
