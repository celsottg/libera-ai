import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import { createApp } from '../src/app/App';
import { createMockServer, mockContexto } from './msw/server';

const server = createMockServer();
const pessoal = {
  modalidade: 'PESSOAL',
  nome: 'Crédito pessoal',
  versaoModalidade: 1,
  taxaMensal: '0.01',
  valorMinCentavos: 100_000,
  valorMaxCentavos: 5_000_000,
  parcelasMin: 6,
  parcelasMax: 48,
};
const consignado = {
  ...pessoal,
  modalidade: 'CONSIGNADO',
  nome: 'Consignado',
  taxaMensal: '0.008',
};
const simulacao = {
  modalidade: 'PESSOAL',
  versaoModalidade: 1,
  valorCentavos: 3_000_000,
  taxaMensal: '0.01',
  parcelas: 24,
  parcelaRegularCentavos: 141220,
  ultimaParcelaCentavos: 141231,
  maiorParcelaCentavos: 141231,
  jurosCentavos: 389291,
  totalCentavos: 3389291,
};

async function montar(prazo: string) {
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/simular' }).element);
  await user.type(await screen.findByLabelText('Valor'), '30000');
  await user.type(screen.getByLabelText('Prazo em meses'), prazo);
  await user.type(screen.getByLabelText('Finalidade'), 'Reforma fictícia');
  return user;
}

it('recusa notação científica no prazo e pede um inteiro em campo de texto numérico', async () => {
  const enviar = vi.fn(() => HttpResponse.json(simulacao));
  server.use(
    mockContexto('cliente'),
    http.get('*/api/v1/modalidades', () =>
      HttpResponse.json({ itens: [pessoal], simulacaoDisponivel: true }),
    ),
    http.post('*/api/v1/simulacoes', enviar),
  );
  const user = await montar('2e1');
  await user.click(screen.getByRole('button', { name: 'Simular' }));
  expect(
    await screen.findByText('Informe o prazo em meses inteiros.'),
  ).toBeVisible();
  expect(screen.getByLabelText('Prazo em meses')).toHaveAttribute(
    'type',
    'text',
  );
  expect(screen.getByLabelText('Prazo em meses')).toHaveAttribute(
    'inputmode',
    'numeric',
  );
  expect(enviar).not.toHaveBeenCalled();
});

it('preserva o foco que o cliente levou ao cabeçalho enquanto a API respondia', async () => {
  let responder!: () => void;
  const pendente = new Promise<void>((resolve) => {
    responder = resolve;
  });
  server.use(
    mockContexto('cliente'),
    http.get('*/api/v1/modalidades', () =>
      HttpResponse.json({ itens: [pessoal], simulacaoDisponivel: true }),
    ),
    http.post('*/api/v1/simulacoes', async () => {
      await pendente;
      return HttpResponse.json(simulacao);
    }),
  );
  const user = await montar('24');
  await user.click(screen.getByRole('button', { name: 'Simular' }));
  await screen.findByRole('button', { name: 'Simulando…' });
  const sair = screen.getAllByRole('button', { name: 'Sair' })[0]!;
  act(() => sair.focus());
  responder();
  await screen.findByText(/33\.892,91/);
  expect(sair).toHaveFocus();
});

it('foca a seleção no erro de modalidade indisponível quando outra opção está disponível', async () => {
  let leituras = 0;
  server.use(
    mockContexto('cliente'),
    http.get('*/api/v1/modalidades', () =>
      HttpResponse.json({
        itens: ++leituras === 1 ? [pessoal, consignado] : [consignado],
        simulacaoDisponivel: true,
      }),
    ),
    http.post('*/api/v1/simulacoes', () =>
      HttpResponse.json(
        {
          codigo: 'MODALIDADE_INDISPONIVEL',
          mensagem: 'Selecione uma modalidade disponível.',
        },
        { status: 422 },
      ),
    ),
  );
  const user = await montar('24');
  await user.click(screen.getByRole('button', { name: 'Simular' }));
  await screen.findByText('Selecione uma modalidade disponível.');
  await waitFor(() =>
    expect(screen.getByLabelText('Modalidade')).toHaveFocus(),
  );
});
