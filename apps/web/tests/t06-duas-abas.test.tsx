import { render, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { apiExample, contextoExample } from './msw/examples';
import { createMockServer } from './msw/server';

const server = createMockServer();

it('segunda aba resolve SESSAO_ATIVA após login na primeira', async () => {
  let autenticado = false;
  let tentativas = 0;
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample(autenticado ? 'cliente' : 'visitante')),
    ),
    http.post('*/api/v1/sessao', () => {
      tentativas++;
      if (autenticado)
        return HttpResponse.json(apiExample('ID04', 409, 'SESSAO_ATIVA').body, {
          status: 409,
        });
      autenticado = true;
      return HttpResponse.json(apiExample('ID04', 200).body);
    }),
  );
  const user = userEvent.setup();
  const primeira = createApp({ initialEntry: '/entrar' });
  const segunda = createApp({ initialEntry: '/entrar' });
  const tela1 = within(render(primeira.element).container);
  const tela2 = within(render(segunda.element).container);
  const email1 = await tela1.findByLabelText('E-mail');
  const email2 = await tela2.findByLabelText('E-mail');
  for (const [tela, email] of [
    [tela1, email1],
    [tela2, email2],
  ] as const) {
    await user.type(email, 'cliente@example.test');
    await user.type(tela.getByLabelText('Senha'), 'senha-ficticia');
  }
  await user.click(tela1.getByRole('button', { name: 'Entrar' }));
  await waitFor(() =>
    expect(primeira.router.state.location.pathname).toBe(
      '/minhas-solicitacoes',
    ),
  );
  await user.click(tela2.getByRole('button', { name: 'Entrar' }));
  await waitFor(() =>
    expect(segunda.router.state.location.pathname).toBe('/minhas-solicitacoes'),
  );
  expect(tentativas).toBe(2);
});
