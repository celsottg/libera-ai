import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { ApiError, GENERIC_ERROR } from '../src/shared/api/error';
import { useApiRequest } from '../src/shared/api/use-api';
import { FalhaApi } from '../src/shared/ui/FalhaApi';
import { apiExample, contextoExample } from './msw/examples';
import { createMockServer } from './msw/server';
const server = createMockServer();
function TestScreen() {
  const request = useApiRequest();
  const [error, setError] = useState<ApiError>();
  return (
    <>
      <button
        onClick={() =>
          void request((client, options) =>
            client.POST('/sessao', {
              ...options,
              body: {
                email: 'cliente@example.test',
                senha: 'Exemplo ficticio 1042!',
              },
            }),
          ).catch((e: ApiError) => setError(e))
        }
      >
        Enviar
      </button>
      {error && <FalhaApi erro={error} onRetry={() => {}} envioArquivo />}
    </>
  );
}
it.each([
  ['NAO_ENCONTRADO', 404, 'S12'],
  ['VERSAO_DESATUALIZADA', 409, 'S05'],
  ['ESTADO_INVALIDO', 409, 'S12'],
  ['CAMPO_INVALIDO', 422, 'ID01'],
  ['LIMITE_TENTATIVAS', 429, 'ID01'],
  ['LIMITE_ENVIOS', 429, 'S12'],
  ['ERRO_INTERNO', 500, 'ID01'],
  ['SERVICO_INDISPONIVEL', 503, 'ID01'],
  ['REQUISICAO_INVALIDA', 400, 'ID01'],
  ['TIPO_NAO_ACEITO', 415, 'ID01'],
] as const)(
  '%s chega à tela por POST e aparece uma vez',
  async (codigo, status, op) => {
    server.use(
      http.get('*/api/v1/contexto', () =>
        HttpResponse.json(contextoExample('visitante')),
      ),
    );
    const example = apiExample(op, status, codigo);
    server.use(
      http.post('*/api/v1/sessao', () =>
        HttpResponse.json(example.body!, { status, headers: example.headers }),
      ),
    );
    const app = createApp({
      initialEntry: '/entrar',
      testPanel: <TestScreen />,
    });
    render(app.element);
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar' }));
    expect(await screen.findAllByRole('alert')).toHaveLength(1);
    if (status === 500 || status === 503)
      expect(
        screen.getByRole('button', { name: 'Tentar de novo' }),
      ).toBeTruthy();
    if ([400, 500, 503].includes(status))
      expect(screen.getByRole('alert').textContent).toContain(GENERIC_ERROR);
    if (status === 415)
      expect(screen.getByRole('alert').textContent).toMatch(/PDF.*JPG.*PNG/);
  },
);
