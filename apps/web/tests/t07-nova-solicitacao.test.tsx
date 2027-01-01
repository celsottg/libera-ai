import { StrictMode } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { it, expect } from 'vitest';
import { createApp } from '../src/app/App';
import { createMockServer, mockContexto } from './msw/server';

const server = createMockServer();
const simular = '/simular';
const nova = '/solicitacoes/nova';
const termos = {
  nomeModalidade: 'Crédito pessoal',
  finalidade: 'Reforma fictícia',
  simulacao: {
    modalidade: 'PESSOAL',
    versaoModalidade: 2,
    valorCentavos: 3_000_000,
    taxaMensal: '0.01',
    parcelas: 24,
    parcelaRegularCentavos: 141220,
    ultimaParcelaCentavos: 141231,
    maiorParcelaCentavos: 141231,
    jurosCentavos: 389291,
    totalCentavos: 3389291,
  },
};

function iniciar(initialEntry: string) {
  server.use(
    mockContexto('cliente'),
    http.get('*/api/v1/modalidades', () =>
      HttpResponse.json({ itens: [], simulacaoDisponivel: false }),
    ),
  );
  const app = createApp({ initialEntry });
  render(<StrictMode>{app.element}</StrictMode>);
  return app.router;
}

it('volta a Simular quando a Nova solicitação é aberta diretamente', async () => {
  const router = iniciar(nova);
  expect(
    await screen.findByRole('heading', { name: 'Simular crédito' }),
  ).toBeInTheDocument();
  expect(router.state.location.pathname).toBe(simular);
});

it('valida a forma dos termos recebidos antes de mostrar o cartão', async () => {
  const router = iniciar(simular);
  await screen.findByRole('heading', { name: 'Simular crédito' });
  await act(() =>
    router.navigate(nova, {
      state: {
        ...termos,
        simulacao: { ...termos.simulacao, versaoModalidade: '2' },
      },
    }),
  );
  await waitFor(() => expect(router.state.location.pathname).toBe(simular));
  expect(
    screen.queryByRole('heading', { name: 'Crédito simulado' }),
  ).not.toBeInTheDocument();
});

it('mantém termos na tela em StrictMode e limpa a entrada do histórico', async () => {
  const router = iniciar(simular);
  await screen.findByRole('heading', { name: 'Simular crédito' });
  await act(() => router.navigate(nova, { state: termos }));
  expect(
    await screen.findByRole('heading', { name: 'Crédito simulado' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('link', { name: 'Alterar a simulação' }),
  ).toHaveAttribute('href', simular);
  expect(router.state.location.state).toBeNull();
  expect(router.state.location.search).toBe('');

  await act(() => router.navigate(-1));
  expect(router.state.location.pathname).toBe(simular);
  await act(() => router.navigate(1));
  await waitFor(() => expect(router.state.location.pathname).toBe(simular));
});
