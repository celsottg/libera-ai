import type {
  Autorizacao,
  Cadastro,
  CodigoPergunta,
  Conta,
  NovaSessao,
  Sessao,
  SessaoComConta,
  Tentativa,
  Tokens,
} from '../domain/modelo';

export interface RelogioIdentidade {
  agora(): number;
}

export interface RepositorioCadastro {
  reservarCadastro(cadastro: Cadastro): Promise<boolean>;
  ativarCadastro(cadastroRef: string, authId: string): Promise<boolean>;
  liberarReserva(cadastroRef: string): Promise<boolean>;
  buscarReserva(cadastroRef: string): Promise<Conta | null>;
  listarReservasPendentes(): Promise<string[]>;
}

export interface RepositorioIdentidade extends RepositorioCadastro {
  buscarContaPorEmail(email: string): Promise<Conta | null>;
  buscarContaPorId(id: bigint): Promise<Conta | null>;
  criarSessao(sessao: NovaSessao): Promise<void>;
  buscarSessaoComConta(
    identificadorHash: string,
  ): Promise<SessaoComConta | null>;
  substituirTokensSeAtiva(
    identificadorHash: string,
    tokensLidos: Uint8Array,
    tokensNovos: Uint8Array,
    agora: number,
    expiraEm: number,
  ): Promise<boolean>;
  revogarSessao(
    identificadorHash: string,
    agora: number,
    tokensLidos?: Uint8Array,
  ): Promise<Sessao | null>;
  definirPrimeiraPergunta(
    id: bigint,
    pergunta: CodigoPergunta,
    hash: string,
  ): Promise<boolean>;
  emitirAutorizacao(autorizacao: Autorizacao): Promise<boolean>;
  consumirAutorizacaoERevogarAcessos(entrada: {
    usuarioId: bigint;
    tentativaId: string;
    tokenHash: string;
    agora: number;
  }): Promise<string | null>;
  listarAnalistasAtivos(): Promise<Array<Pick<Conta, 'id' | 'nome'>>>;
}

type Sucesso<T = object> = { tipo: 'sucesso' } & T;
type Recusa = { tipo: 'recusa'; codigoAuth?: CodigoAuth };
export type CodigoAuth =
  | 'refresh_token_not_found'
  | 'refresh_token_already_used'
  | 'session_not_found'
  | 'session_expired'
  | 'user_banned'
  | 'bad_jwt'
  | 'validation_failed'
  | 'unexpected_failure'
  | 'request_timeout'
  | 'over_request_rate_limit'
  | 'sem_resposta'
  | 'resposta_inesperada';
type Incerto = {
  tipo: 'incerto';
  codigoAuth?: CodigoAuth;
  accessToken?: string;
};
export type ResultadoAuth<T = object> = Sucesso<T> | Recusa | Incerto;
export type SessaoAuth = ResultadoAuth<{ authId: string; tokens: Tokens }>;

export interface Auth {
  criarIdentidade(entrada: {
    email: string;
    senha: string;
    cadastroRef: string;
  }): Promise<
    ResultadoAuth<{ authId: string; cadastroRef: string }> | { tipo: 'ocupado' }
  >;
  conferirVinculoExterno(entrada: {
    email: string;
    cadastroRef: string;
  }): Promise<
    | Sucesso<{ authId: string; cadastroRef: string }>
    | { tipo: 'ausente' | 'divergente' | 'incerto' }
  >;
  autenticarNoProvedor(entrada: {
    email: string;
    senha: string;
  }): Promise<SessaoAuth>;
  renovarNoProvedor(
    refreshToken: string,
    sinal?: AbortSignal,
  ): Promise<SessaoAuth>;
  revogarNoProvedor(
    accessToken: string,
    sinal?: AbortSignal,
  ): Promise<ResultadoAuth>;
  alterarSenhaNoProvedor(authId: string, senha: string): Promise<ResultadoAuth>;
}

export interface HashResposta {
  gerar(resposta: string): Promise<string>;
  verificar(resposta: string, hash: string | null): Promise<boolean>;
}

export interface SegredosIdentidade {
  uuid(): string;
  token(): string;
  hashToken(token: string): string;
  csrfDaSessao(cookie: string): string;
  chaveLimite(valor: string): string;
  perguntaFicticia(email: string): CodigoPergunta;
  cifrarTokens(tokens: Tokens, identificadorHash: string): Uint8Array;
  decifrarTokens(dados: Uint8Array, identificadorHash: string): Tokens;
  emitirDesafio(tentativa: Tentativa): string;
  validarDesafio(referencia: string): Tentativa | null;
}

export interface Renovacao {
  sessao: SessaoComConta | null;
  revogouNoAuth?: boolean;
}

export interface Coordenacao {
  porConta<T>(chave: string, agir: () => Promise<T>): Promise<T>;
  porRenovacao(
    chave: string,
    agir: () => Promise<Renovacao>,
  ): Promise<Renovacao>;
  renovacaoPendente(chave: string): Promise<Renovacao> | undefined;
}

export type CodigoOcorrencia =
  | 'CADASTRO_EM_CONFERENCIA'
  | 'CADASTRO_AUTH_RECUSADO'
  | 'REVOGACAO_AUTH_FALHOU'
  | 'REDEFINICAO_INCERTA'
  | 'TOKENS_ILEGIVEIS'
  | 'RENOVACAO_AUTH_FALHOU'
  | 'LOGIN_AUTH_INDISPONIVEL'
  | 'REDEFINICAO_AUTH_RECUSADA';

export interface Ocorrencias {
  registrar(codigo: CodigoOcorrencia, codigoAuth?: CodigoAuth): void;
}
