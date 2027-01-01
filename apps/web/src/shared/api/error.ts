import { isCancelledError } from '@tanstack/react-query';
import type { components } from '@libera-ai/api-client';

export type FieldError = NonNullable<
  components['schemas']['Erro']['erros']
>[number];
export type ErrorKind = 'http' | 'network' | 'invalid-response';
export type ErrorReaction =
  | 'session-expired'
  | 'csrf'
  | 'access-denied'
  | 'not-found'
  | 'session-active'
  | 'stale-version'
  | 'invalid-state'
  | 'invalid-fields'
  | 'attempt-limit'
  | 'upload-limit'
  | 'unavailable'
  | 'invalid-request'
  | 'unsupported-type'
  | 'file-too-large'
  | 'message';

export type ApiFailure = {
  kind: ErrorKind;
  status: number | null;
  codigo: string | null;
  mensagem: string;
  erros?: readonly FieldError[];
  retryAfter?: number | null;
  novaSimulacao?: unknown;
};

export class ApiError extends Error {
  readonly kind;
  readonly status;
  readonly codigo;
  readonly erros;
  readonly retryAfter;
  readonly novaSimulacao;

  constructor(failure: ApiFailure) {
    super(failure.mensagem);
    this.name = 'ApiError';
    this.kind = failure.kind;
    this.status = failure.status;
    this.codigo = failure.codigo;
    this.erros = failure.erros ?? [];
    this.retryAfter = failure.retryAfter ?? null;
    this.novaSimulacao = failure.novaSimulacao;
  }

  get mensagem() {
    return this.message;
  }

  get reaction(): ErrorReaction {
    return classifyError(this);
  }
}

const reactions: ReadonlyMap<string, ErrorReaction> = new Map([
  ['401:SESSAO_INVALIDA', 'session-expired'],
  ['403:CSRF_INVALIDO', 'csrf'],
  ['403:ACESSO_NEGADO', 'access-denied'],
  ['404:NAO_ENCONTRADO', 'not-found'],
  ['409:SESSAO_ATIVA', 'session-active'],
  ['409:VERSAO_DESATUALIZADA', 'stale-version'],
  ['409:ESTADO_INVALIDO', 'invalid-state'],
  ['422:CAMPO_INVALIDO', 'invalid-fields'],
  ['429:LIMITE_TENTATIVAS', 'attempt-limit'],
  ['429:LIMITE_ENVIOS', 'upload-limit'],
  ['500:ERRO_INTERNO', 'unavailable'],
  ['503:SERVICO_INDISPONIVEL', 'unavailable'],
  ['503:CADASTRO_EM_CONFERENCIA', 'message'],
  ['503:REDEFINICAO_INCERTA', 'message'],
  ['400:REQUISICAO_INVALIDA', 'invalid-request'],
  ['415:TIPO_NAO_ACEITO', 'unsupported-type'],
]);

export const GENERIC_ERROR = 'Não foi possível concluir a operação.';

export function isUncertainWrite(error: ApiError): boolean {
  return (
    error.kind !== 'http' ||
    (error.status !== null &&
      error.status >= 500 &&
      error.status < 600 &&
      !(error.status === 500 && error.codigo === 'ERRO_INTERNO') &&
      !(error.status === 503 && error.codigo === 'SERVICO_INDISPONIVEL'))
  );
}

export function isCancellation(error: unknown): boolean {
  return (
    isCancelledError(error) ||
    ((error instanceof Error || error instanceof DOMException) &&
      error.name === 'AbortError')
  );
}

export function classifyError({
  status,
  codigo,
  kind,
}: Pick<ApiFailure, 'status' | 'codigo' | 'kind'>): ErrorReaction {
  if (status === 413) return 'file-too-large';
  if (kind !== 'http') return 'unavailable';
  const reaction = reactions.get(`${status}:${codigo}`);
  return (
    reaction ??
    (status !== null && status >= 500 && status < 600
      ? 'unavailable'
      : 'message')
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFieldError(value: unknown): value is FieldError {
  return (
    isRecord(value) &&
    typeof value.campo === 'string' &&
    typeof value.mensagem === 'string' &&
    (value.codigo === 'CAMPO_INVALIDO' ||
      value.codigo === 'FORA_DA_FAIXA' ||
      value.codigo === 'SENHA_EXCEDE_BYTES' ||
      value.codigo === 'REFERENCIA_EXPIRADA')
  );
}

export function httpError(
  status: number,
  body: unknown,
  retryAfter: string | null = null,
): ApiError {
  const envelope =
    isRecord(body) &&
    typeof body.codigo === 'string' &&
    typeof body.mensagem === 'string'
      ? {
          codigo: body.codigo,
          mensagem: body.mensagem,
          novaSimulacao:
            status === 409 && body.codigo === 'CATALOGO_ALTERADO'
              ? body.novaSimulacao
              : undefined,
          erros: Array.isArray(body.erros)
            ? body.erros.filter(isFieldError)
            : [],
        }
      : { codigo: null, mensagem: GENERIC_ERROR, erros: [] };
  return new ApiError({
    kind: 'http',
    status,
    ...envelope,
    mensagem: status === 413 ? 'O arquivo passa de 5 MB.' : envelope.mensagem,
    retryAfter: parseRetryAfter(retryAfter),
  });
}

export function parseRetryAfter(
  value: string | null,
  now = Date.now(),
): number | null {
  const dateOrSeconds = value?.trim();
  if (!dateOrSeconds) return null;
  if (/^\d+$/.test(dateOrSeconds)) {
    const seconds = Number(dateOrSeconds);
    return Number.isSafeInteger(seconds) ? seconds : null;
  }
  if (!dateOrSeconds.endsWith(' GMT')) return null;
  const time = Date.parse(dateOrSeconds);
  return Number.isNaN(time)
    ? null
    : Math.max(0, Math.ceil((time - now) / 1000));
}
