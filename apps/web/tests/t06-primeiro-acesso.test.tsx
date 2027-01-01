import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { apiExample, contextoExample } from './msw/examples';
import { createMockServer } from './msw/server';

const server = createMockServer();

describe('T06 · Primeiro acesso', () => {
  it('409 pergunta configurada relê AP1 e segue para a fila', async () => {
    let configurada = false;
    let leituras = 0;
    server.use(
      http.get('*/api/v1/contexto', () => {
        leituras++;
        return HttpResponse.json(
          contextoExample(configurada ? 'analista' : 'analistaPrimeiroAcesso'),
        );
      }),
      http.put('*/api/v1/conta/pergunta', () => {
        configurada = true;
        return HttpResponse.json(
          apiExample('ID05', 409, 'PERGUNTA_CONFIGURADA').body,
          { status: 409 },
        );
      }),
    );
    const user = userEvent.setup();
    const app = createApp({ initialEntry: '/primeiro-acesso' });
    render(app.element);
    await user.selectOptions(
      await screen.findByLabelText('Pergunta'),
      'FILME_FAVORITO',
    );
    await user.type(screen.getByLabelText(/^Resposta/), 'Filme fictício');
    await user.click(
      screen.getByRole('button', { name: 'Salvar e continuar' }),
    );
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/fila'),
    );
    expect(leituras).toBeGreaterThanOrEqual(2);
  });
});

it.each([
  [204, 'Sua pergunta foi salva, mas não foi possível continuar.'],
  [409, 'Sua pergunta já está configurada, mas não foi possível continuar.'],
] as const)(
  '%i com AP1 indisponível permite apenas reler contexto',
  async (status, aviso) => {
    let salva = false;
    let disponivel = false;
    let escritas = 0;
    server.use(
      http.get('*/api/v1/contexto', () => {
        if (!salva)
          return HttpResponse.json(contextoExample('analistaPrimeiroAcesso'));
        return disponivel
          ? HttpResponse.json(contextoExample('analista'))
          : HttpResponse.error();
      }),
      http.put('*/api/v1/conta/pergunta', () => {
        salva = true;
        escritas++;
        return status === 204
          ? new HttpResponse(null, { status })
          : HttpResponse.json(
              apiExample('ID05', 409, 'PERGUNTA_CONFIGURADA').body,
              { status },
            );
      }),
    );
    const user = userEvent.setup();
    const app = createApp({ initialEntry: '/primeiro-acesso' });
    render(app.element);
    await user.selectOptions(
      await screen.findByLabelText('Pergunta'),
      'FILME_FAVORITO',
    );
    await user.type(screen.getByLabelText(/^Resposta/), 'Filme fictício');
    await user.click(
      screen.getByRole('button', { name: 'Salvar e continuar' }),
    );
    expect(await screen.findByText(aviso)).toBeInTheDocument();
    expect(screen.queryByLabelText('Pergunta')).not.toBeInTheDocument();
    disponivel = true;
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/fila'),
    );
    expect(escritas).toBe(1);
  },
);

it.each([502, 504])(
  '%i de ID05 relê AP1 e segue quando pergunta já foi salva',
  async (status) => {
    let salva = false;
    let leituras = 0;
    server.use(
      http.get('*/api/v1/contexto', () => {
        leituras++;
        return HttpResponse.json(
          contextoExample(salva ? 'analista' : 'analistaPrimeiroAcesso'),
        );
      }),
      http.put('*/api/v1/conta/pergunta', () => {
        salva = true;
        return new HttpResponse('<html>proxy</html>', { status });
      }),
    );
    const user = userEvent.setup();
    const app = createApp({ initialEntry: '/primeiro-acesso' });
    render(app.element);
    await user.selectOptions(
      await screen.findByLabelText('Pergunta'),
      'FILME_FAVORITO',
    );
    await user.type(screen.getByLabelText(/^Resposta/), 'Filme fictício');
    await user.click(
      screen.getByRole('button', { name: 'Salvar e continuar' }),
    );
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/fila'),
    );
    expect(leituras).toBeGreaterThanOrEqual(2);
  },
);
