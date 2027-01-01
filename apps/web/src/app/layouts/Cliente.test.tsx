import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { createMockServer, mockContexto } from '../../../tests/msw/server';
import { createApp } from '../App';

const server = createMockServer();

it('o menu Simular crédito limpa uma edição aberta no mesmo endereço', async () => {
  server.use(
    mockContexto('cliente'),
    http.get('*/api/v1/modalidades', () =>
      HttpResponse.json({
        itens: [
          {
            modalidade: 'PESSOAL',
            nome: 'Crédito pessoal',
            versaoModalidade: 1,
            taxaMensal: '0.01',
            valorMinCentavos: 100_000,
            valorMaxCentavos: 5_000_000,
            parcelasMin: 6,
            parcelasMax: 48,
          },
        ],
        simulacaoDisponivel: true,
      }),
    ),
  );
  const app = createApp({ initialEntry: '/minhas-solicitacoes' });
  render(app.element);
  await screen.findByRole('heading', { name: 'Minhas solicitações' });
  await act(() =>
    app.router.navigate('/simular', {
      state: {
        chaveEnvio: 'b7c0caef-2b47-4ced-82db-42b2be4c8080',
        modalidade: 'PESSOAL',
        valorCentavos: 3_000_000,
        parcelas: 24,
        finalidade: 'Reforma fictícia',
      },
    }),
  );
  expect(await screen.findByLabelText('Finalidade')).toHaveValue(
    'Reforma fictícia',
  );
  const menu = screen.getByRole('navigation', { name: 'Principal' });
  await userEvent.click(
    within(menu).getByRole('link', { name: 'Simular crédito' }),
  );
  expect(await screen.findByLabelText('Finalidade')).toHaveValue('');
  expect(screen.getByLabelText('Valor')).toHaveValue('');
});
