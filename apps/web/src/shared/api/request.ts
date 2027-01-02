import { createApiClient } from '@libera-ai/api-client';
import type { ApiQueryKey } from './keys';
import { ApiError, GENERIC_ERROR, httpError, isCancellation } from './error';

type ApiClient = ReturnType<typeof createApiClient>;
type ApiRequestOptions = { middleware: Parameters<ApiClient['use']> };
type Send<T> = (
  client: ApiClient,
  options: ApiRequestOptions,
) => Promise<{ data?: T; response: Response }>;

export type ApiIntent = {
  reler?: readonly ApiQueryKey[];
  sessionWrite?: 'login' | 'logout';
  avisoCsrfAtivo?: () => boolean;
};
export type FailedRequest = Omit<ApiIntent, 'avisoCsrfAtivo'> & {
  mostrarAvisoCsrf?: boolean;
  requestId: string | undefined;
  pedidoProtegido: boolean;
  pathname: string | undefined;
};
export type ApiRequest = <T>(send: Send<T>, intent?: ApiIntent) => Promise<T>;

const csrfHeader = 'X-CSRF-Token';
const writes = new Set(['POST', 'PUT', 'DELETE']);
const rotasDoPedido = new Set([
  '/solicitacoes/{id}',
  '/solicitacoes/{id}/revelacoes',
  '/solicitacoes/{id}/arquivos/{arquivoId}',
  '/solicitacoes/{id}/transferencias',
  '/solicitacoes/{id}/analise/inicio',
  '/solicitacoes/{id}/analise/pausas',
  '/solicitacoes/{id}/analise/retomadas',
  '/solicitacoes/{id}/risco',
  '/solicitacoes/{id}/conferencias-renda',
]);
const client = createApiClient({
  baseUrl: new URL('/api/v1', globalThis.location.origin).href,
  credentials: 'same-origin',
  async fetch(request) {
    let response: Response;
    try {
      response = await globalThis.fetch(request);
    } catch (error) {
      if (request.signal.aborted || isCancellation(error)) throw error;
      throw new ApiError({
        kind: 'network',
        status: null,
        codigo: null,
        mensagem: GENERIC_ERROR,
      });
    }

    if (response.ok) return response;

    // Gateways can return HTML, an empty body, or another JSON shape.
    const body: unknown = await response.json().catch((error: unknown) => {
      if (request.signal.aborted || isCancellation(error)) throw error;
      return null;
    });
    throw httpError(response.status, body, response.headers.get('Retry-After'));
  },
});

export function invalidResponse(status: number | null): ApiError {
  return new ApiError({
    kind: 'invalid-response',
    status,
    codigo: null,
    mensagem: GENERIC_ERROR,
  });
}

export function createApiRequest({
  getCsrfToken,
  onError,
  onWriteStart,
  onWrite,
  getAccountVersion,
  getCsrfNoticeVersion,
  getPathname,
}: {
  getCsrfToken: () => string | undefined;
  onError?: (error: ApiError, request: FailedRequest) => void;
  onWriteStart?: (csrfNoticeVersion: number | undefined) => void;
  onWrite?: (queryKeys: readonly ApiQueryKey[]) => void;
  getAccountVersion?: () => number;
  getCsrfNoticeVersion?: () => number;
  getPathname?: () => string;
}): ApiRequest {
  async function request<T>(send: Send<T>, intent?: ApiIntent): Promise<T> {
    const accountVersion = getAccountVersion?.();
    const csrfNoticeVersion = getCsrfNoticeVersion?.();
    const pathname = getPathname?.();
    let outgoing: Request | undefined;
    let requestId: string | undefined;
    let pedidoProtegido = false;
    let status: number | null = null;
    try {
      const result = await send(client, {
        middleware: [
          {
            onRequest({ request, params, schemaPath }) {
              outgoing = request;
              pedidoProtegido = rotasDoPedido.has(schemaPath);
              if (typeof params.path?.id === 'string')
                requestId = params.path.id;
              request.headers.delete(csrfHeader);
              if (writes.has(request.method)) {
                request.signal.throwIfAborted();
                onWriteStart?.(csrfNoticeVersion);
                const token = getCsrfToken();
                if (token) request.headers.set(csrfHeader, token);
              }
            },
            onResponse({ response }) {
              status = response.status;
            },
          },
        ],
      });
      outgoing?.signal.throwIfAborted();
      if (!intent?.sessionWrite && accountVersion !== getAccountVersion?.())
        throw new DOMException('A conta mudou.', 'AbortError');
      if (outgoing && writes.has(outgoing.method))
        onWrite?.(intent?.reler ?? []);
      return result.data as T;
    } catch (error) {
      if (outgoing?.signal.aborted || isCancellation(error)) throw error;
      if (!intent?.sessionWrite && accountVersion !== getAccountVersion?.())
        throw new DOMException('A conta mudou.', 'AbortError');
      const failure =
        error instanceof ApiError ? error : invalidResponse(status);
      onError?.(failure, {
        sessionWrite: intent?.sessionWrite,
        reler:
          outgoing && writes.has(outgoing.method) ? intent?.reler : undefined,
        requestId,
        pedidoProtegido,
        pathname,
        mostrarAvisoCsrf: intent?.avisoCsrfAtivo?.(),
      });
      throw failure;
    }
  }
  return request;
}
