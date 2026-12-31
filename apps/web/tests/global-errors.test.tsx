import { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { ApiError } from '../src/shared/api/error';
import { useApiRequest } from '../src/shared/api/use-api';
import { apiExample } from './msw/examples';
import { createMockServer, mockContexto } from './msw/server';

const server = createMockServer(mockContexto('analista'));
const cases = [
  ['SESSAO_INVALIDA', 401, 'ID05', 'session-expired'],
  ['CSRF_INVALIDO', 403, 'ID01', 'csrf'],
  ['ACESSO_NEGADO', 403, 'ID05', 'access-denied'],
  ['NAO_ENCONTRADO', 404, 'S12', 'not-found'],
  ['SESSAO_ATIVA', 409, 'ID01', 'session-active'],
  ['VERSAO_DESATUALIZADA', 409, 'S05', 'stale-version'],
  ['ESTADO_INVALIDO', 409, 'S12', 'invalid-state'],
  ['CAMPO_INVALIDO', 422, 'ID01', 'invalid-fields'],
  ['LIMITE_TENTATIVAS', 429, 'ID01', 'attempt-limit'],
  ['LIMITE_ENVIOS', 429, 'S12', 'upload-limit'],
  ['ERRO_INTERNO', 500, 'ID01', 'unavailable'],
  ['SERVICO_INDISPONIVEL', 503, 'ID01', 'unavailable'],
  ['REQUISICAO_INVALIDA', 400, 'ID01', 'invalid-request'],
  ['TIPO_NAO_ACEITO', 415, 'ID01', 'unsupported-type'],
] as const;

describe('códigos globais no cliente real', () => {
  it.each(cases)(
    '%s é classificado após resposta HTTP',
    async (codigo, status, caseId, reaction) => {
      const example = apiExample(caseId, status, codigo);
      server.use(
        http.get('*/api/v1/solicitacoes/1042', () =>
          HttpResponse.json(example.body!, {
            status,
            headers: example.headers,
          }),
        ),
      );
      let failure: unknown;
      function Panel() {
        const request = useApiRequest();
        const [done, setDone] = useState(false);
        return (
          <button
            onClick={() =>
              void request((client, options) =>
                client.GET('/solicitacoes/{id}', {
                  ...options,
                  params: { path: { id: '1042' } },
                }),
              ).catch((error: unknown) => {
                failure = error;
                setDone(true);
              })
            }
          >
            {done ? 'Concluído' : 'Consultar'}
          </button>
        );
      }
      const app = createApp({ initialEntry: '/fila', testPanel: <Panel /> });
      render(app.element);
      fireEvent.click(await screen.findByRole('button', { name: 'Consultar' }));
      await waitFor(() => expect(failure).toBeInstanceOf(ApiError));
      expect((failure as ApiError).codigo).toBe(codigo);
      expect((failure as ApiError).status).toBe(status);
      expect((failure as ApiError).reaction).toBe(reaction);
    },
  );
});
