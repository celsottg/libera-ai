import { uuidValido } from '../application/cadastro';
import type {
  Auth,
  CodigoAuth,
  ResultadoAuth,
  SessaoAuth,
} from '../application/portas';

const PRAZO_AUTH_MS = 4_000;
const TAMANHO_PAGINA = 100;
const recusasRenovacao = new Set([
  'refresh_token_not_found',
  'refresh_token_already_used',
  'session_not_found',
  'session_expired',
  'user_banned',
]);
const identidadesExistentes = new Set(['email_exists', 'user_already_exists']);
const codigosRegistraveis = new Set<CodigoAuth>([
  'refresh_token_not_found',
  'refresh_token_already_used',
  'session_not_found',
  'session_expired',
  'user_banned',
  'bad_jwt',
  'validation_failed',
  'unexpected_failure',
  'request_timeout',
  'over_request_rate_limit',
]);

function codigoRegistravel({ codigo, status }: RespostaProvedor): CodigoAuth {
  if (codigosRegistraveis.has(codigo as CodigoAuth))
    return codigo as CodigoAuth;
  if (!status) return 'sem_resposta';
  if (status === 408) return 'request_timeout';
  return 'resposta_inesperada';
}

interface RespostaProvedor {
  status: number;
  corpo: Record<string, unknown> | null;
  codigo: string;
}

function objeto(valor: unknown): Record<string, unknown> | null {
  return valor && typeof valor === 'object' && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : null;
}

export class AuthGoTrue implements Auth {
  constructor(
    private readonly url: string,
    private readonly chave: string,
    private readonly solicitar: typeof fetch = fetch,
  ) {}

  async criarIdentidade({
    email,
    senha,
    cadastroRef,
  }: Parameters<Auth['criarIdentidade']>[0]): ReturnType<
    Auth['criarIdentidade']
  > {
    const resposta = await this.requisicao('POST', '/admin/users', {
      email,
      password: senha,
      email_confirm: true,
      app_metadata: { cadastro_ref: cadastroRef },
    });
    if (recusaDefinitiva(resposta.status)) {
      return identidadesExistentes.has(resposta.codigo)
        ? { tipo: 'ocupado' }
        : { tipo: 'recusa', codigoAuth: codigoRegistravel(resposta) };
    }
    const authId = resposta.corpo?.id;
    const marca = objeto(resposta.corpo?.app_metadata)?.cadastro_ref;
    if (
      sucesso(resposta.status) &&
      typeof authId === 'string' &&
      uuidValido(authId) &&
      marca === cadastroRef
    )
      return { tipo: 'sucesso', authId, cadastroRef };
    return { tipo: 'incerto', codigoAuth: codigoRegistravel(resposta) };
  }

  async conferirVinculoExterno({
    cadastroRef,
    email,
  }: Parameters<Auth['conferirVinculoExterno']>[0]): ReturnType<
    Auth['conferirVinculoExterno']
  > {
    // Um único prazo para toda a paginação. Uma leitura parcial nunca prova ausência.
    const signal = AbortSignal.timeout(PRAZO_AUTH_MS);
    let encontrado: string | undefined;
    let emailEmOutraConta = false;
    for (let pagina = 1; !signal.aborted; pagina++) {
      const resposta = await this.requisicao(
        'GET',
        '/admin/users?page=' + pagina + '&per_page=' + TAMANHO_PAGINA,
        undefined,
        this.chave,
        signal,
      );
      const usuarios: unknown = resposta.corpo?.users;
      if (!sucesso(resposta.status) || !Array.isArray(usuarios))
        return { tipo: 'incerto' };
      for (const valor of usuarios) {
        const usuario = objeto(valor);
        const id = usuario?.id;
        if (typeof id !== 'string' || !uuidValido(id))
          return { tipo: 'incerto' };
        if (objeto(usuario?.app_metadata)?.cadastro_ref === cadastroRef) {
          if (encontrado || usuario?.email !== email)
            return { tipo: 'divergente' };
          encontrado = id;
        } else if (usuario?.email === email) {
          emailEmOutraConta = true;
        }
      }
      if (usuarios.length < TAMANHO_PAGINA) {
        if (emailEmOutraConta) return { tipo: 'divergente' };
        return encontrado
          ? { tipo: 'sucesso', authId: encontrado, cadastroRef }
          : { tipo: 'ausente' };
      }
    }
    return { tipo: 'incerto' };
  }

  async autenticarNoProvedor({
    email,
    senha,
  }: Parameters<Auth['autenticarNoProvedor']>[0]): Promise<SessaoAuth> {
    const resposta = await this.requisicao(
      'POST',
      '/token?grant_type=password',
      { email, password: senha },
    );
    if (resposta.status === 400 && resposta.codigo === 'invalid_credentials')
      return { tipo: 'recusa' };
    return this.sessao(resposta, true);
  }

  async renovarNoProvedor(
    refreshToken: string,
    sinal?: AbortSignal,
  ): Promise<SessaoAuth> {
    const resposta = await this.requisicao(
      'POST',
      '/token?grant_type=refresh_token',
      { refresh_token: refreshToken },
      this.chave,
      sinal,
    );
    if (
      recusaDefinitiva(resposta.status) &&
      resposta.status !== 429 &&
      recusasRenovacao.has(resposta.codigo)
    )
      return { tipo: 'recusa' };
    return this.sessao(resposta);
  }

  async revogarNoProvedor(
    accessToken: string,
    sinal?: AbortSignal,
  ): Promise<ResultadoAuth> {
    const resposta = await this.requisicao(
      'POST',
      '/logout?scope=local',
      undefined,
      accessToken,
      sinal,
    );
    if (
      resposta.status === 204 ||
      (recusaDefinitiva(resposta.status) &&
        resposta.codigo === 'session_not_found')
    )
      return { tipo: 'sucesso' };
    return { tipo: 'incerto', codigoAuth: codigoRegistravel(resposta) };
  }

  async alterarSenhaNoProvedor(
    authId: string,
    senha: string,
  ): Promise<ResultadoAuth> {
    if (!uuidValido(authId)) return { tipo: 'incerto' };
    const resposta = await this.requisicao('PUT', '/admin/users/' + authId, {
      password: senha,
    });
    if (recusaDefinitiva(resposta.status))
      return { tipo: 'recusa', codigoAuth: codigoRegistravel(resposta) };
    if (sucesso(resposta.status) && resposta.corpo?.id === authId)
      return { tipo: 'sucesso' };
    return { tipo: 'incerto', codigoAuth: codigoRegistravel(resposta) };
  }

  private sessao(resposta: RespostaProvedor, login = false): SessaoAuth {
    const { status, corpo } = resposta;
    if (!sucesso(status) || !corpo)
      return { tipo: 'incerto', codigoAuth: codigoRegistravel(resposta) };
    const {
      access_token: accessToken,
      refresh_token: refreshToken,
      expires_at: expiraEm,
    } = corpo;
    const authId = objeto(corpo.user)?.id;
    if (
      typeof authId === 'string' &&
      uuidValido(authId) &&
      typeof accessToken === 'string' &&
      accessToken &&
      typeof refreshToken === 'string' &&
      refreshToken &&
      typeof expiraEm === 'number' &&
      expiraEm > 0 &&
      Number.isSafeInteger(expiraEm * 1000)
    ) {
      return {
        tipo: 'sucesso',
        authId,
        tokens: { accessToken, refreshToken, expiraEm: expiraEm * 1000 },
      };
    }
    return {
      tipo: 'incerto',
      codigoAuth: 'resposta_inesperada',
      ...(login && typeof accessToken === 'string' && accessToken
        ? { accessToken }
        : {}),
    };
  }

  private async requisicao(
    method: string,
    caminho: string,
    corpo?: Record<string, unknown>,
    bearer = this.chave,
    prazo?: AbortSignal,
  ): Promise<RespostaProvedor> {
    const limite = AbortSignal.timeout(PRAZO_AUTH_MS);
    const signal = prazo ? AbortSignal.any([limite, prazo]) : limite;
    try {
      const resposta = await this.solicitar(
        new URL('/auth/v1' + caminho, this.url),
        {
          method,
          headers: {
            apikey: this.chave,
            Authorization: 'Bearer ' + bearer,
            'Content-Type': 'application/json',
          },
          body: corpo && JSON.stringify(corpo),
          signal,
          redirect: 'error',
        },
      );
      const dados =
        resposta.status === 204
          ? null
          : objeto(await resposta.json().catch(() => null));
      const codigo =
        resposta.headers.get('x-sb-error-code') ?? dados?.error_code;
      return {
        status: resposta.status,
        corpo: dados,
        codigo: typeof codigo === 'string' ? codigo : '',
      };
    } catch {
      return { status: 0, corpo: null, codigo: '' };
    }
  }
}

function sucesso(status: number) {
  return status >= 200 && status < 300;
}
function recusaDefinitiva(status: number) {
  return status >= 400 && status < 500 && status !== 408;
}
