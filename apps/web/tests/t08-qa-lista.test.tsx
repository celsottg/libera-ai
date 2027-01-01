import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import type { components } from '@libera-ai/api-client';
import { createApp } from '../src/app/App';
import { apiExample } from './msw/examples';
import { createMockServer, mockContexto } from './msw/server';

type PaginaSolicitacoes =
  components['schemas']['ListarMinhasSolicitacoesSaida'];
const exemplo = apiExample('S02', 200).body as PaginaSolicitacoes;
const server = createMockServer();

function iniciarLista(
  entrada: string,
  resposta: (pagina: number) => Partial<PaginaSolicitacoes>,
) {
  server.use(
    mockContexto('cliente'),
    http.get('*/api/v1/minhas-solicitacoes', ({ request }) => {
      const pagina = Number(
        new URL(request.url).searchParams.get('pagina') ?? 1,
      );
      return HttpResponse.json({ ...exemplo, pagina, ...resposta(pagina) });
    }),
  );
  const app = createApp({ initialEntry: entrada });
  render(app.element);
  return app.router;
}

it('normaliza uma página inválida e exibe a quantidade de páginas calculada pelo total', async () => {
  const router = iniciarLista('/minhas-solicitacoes?pagina=abc', () => ({
    tamanho: 20,
    total: 41,
  }));
  expect(await screen.findByText('Página 1 de 3')).toBeVisible();
  expect(router.state.location.search).toBe('?pagina=1');
});

it('uma página além do fim mantém o total e oferece retorno à primeira página', async () => {
  iniciarLista('/minhas-solicitacoes?pagina=9', () => ({
    total: 41,
    itens: [],
  }));
  expect(
    await screen.findByRole('heading', { name: 'Página sem solicitações' }),
  ).toBeVisible();
  expect(
    screen.getByRole('link', { name: 'Voltar à primeira página' }),
  ).toHaveAttribute('href', '/minhas-solicitacoes');
});

it('recusa a resposta de outra página e permite tentar a consulta novamente', async () => {
  let tentativas = 0;
  iniciarLista('/minhas-solicitacoes?pagina=5', (pagina) => ({
    pagina: ++tentativas === 1 ? 2 : pagina,
    tamanho: 20,
    total: 100,
  }));
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole('button', { name: 'Tentar de novo' }),
  );
  expect(await screen.findByText('Página 5 de 5')).toBeVisible();
  expect(tentativas).toBe(2);
});

it('consome do histórico o aviso da chave já utilizada', async () => {
  const router = iniciarLista('/simular', () => ({}));
  await screen.findByRole('heading', { name: 'Simular crédito' });
  await act(() =>
    router.navigate('/minhas-solicitacoes', {
      state: { chaveReutilizada: true },
    }),
  );
  expect(await screen.findByText(/Esta chave já identifica/)).toBeVisible();
  await waitFor(() => expect(router.state.location.state).toBeNull());
  await act(() => router.navigate(-1));
  await act(() => router.navigate(1));
  expect(
    await screen.findByRole('heading', { name: 'Minhas solicitações' }),
  ).toBeVisible();
  expect(
    screen.queryByText(/Esta chave já identifica/),
  ).not.toBeInTheDocument();
});
