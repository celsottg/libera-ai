import { http, HttpResponse } from 'msw';
import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { apiExample, contextoExample } from './examples';

const methods = {
  get: http.get,
  post: http.post,
  put: http.put,
  delete: http.delete,
};

export function mockApi(caseId: string, status: number, example?: string) {
  const { method, path, body, headers } = apiExample(caseId, status, example);
  const register = methods[method as keyof typeof methods];
  if (!register)
    throw new Error(`Método de teste não configurado (${method}).`);
  return register(`*/api/v1${path.replace(/\{([^}]+)\}/g, ':$1')}`, () =>
    body === undefined
      ? new HttpResponse(null, { status, headers })
      : HttpResponse.json(body, { status, headers }),
  );
}

export function mockContexto(profile: Parameters<typeof contextoExample>[0]) {
  return http.get('*/api/v1/contexto', () =>
    HttpResponse.json(contextoExample(profile)),
  );
}

export function createMockServer(...handlers: Parameters<typeof setupServer>) {
  const server = setupServer(...handlers);
  beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
  afterEach(() => server.resetHandlers());
  afterAll(() => server.close());
  return server;
}
