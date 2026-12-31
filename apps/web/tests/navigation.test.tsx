import { render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { createMockServer, mockContexto } from './msw/server';
import { contextoExample } from './msw/examples';

const server = createMockServer();
function open(
  path: string,
  profile: 'visitante' | 'cliente' | 'analistaPrimeiroAcesso',
) {
  server.use(mockContexto(profile));
  const app = createApp({ initialEntry: path });
  render(app.element);
  return app.router;
}

describe('navegação com AP1 na rede', () => {
  it('leva visitante de uma rota protegida para Entrar preservando o retorno e a busca', async () => {
    const router = open('/fila?pagina=2', 'visitante');
    await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
    expect(
      new URLSearchParams(router.state.location.search).get('retorno'),
    ).toBe('/fila?pagina=2');
  });

  it('leva analista sem pergunta ao primeiro acesso', async () => {
    const router = open('/fila', 'analistaPrimeiroAcesso');
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/primeiro-acesso'),
    );
    expect(
      await screen.findByRole('heading', { name: 'Primeiro acesso' }),
    ).toBeTruthy();
  });

  it('mostra indisponibilidade sem mudar endereço após AP1 503', async () => {
    server.use(
      http.get(
        '*/api/v1/contexto',
        () => new HttpResponse(null, { status: 503 }),
      ),
    );
    const { element, router } = createApp({ initialEntry: '/fila' });
    render(element);
    expect(
      await screen.findByRole('heading', { name: 'Serviço indisponível' }),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeTruthy();
    expect(router.state.location.pathname).toBe('/fila');
  });
});

describe('precedência das guardas', () => {
  it('mostra endereço desconhecido ao visitante sem desviá-lo para Entrar', async () => {
    const router = open('/inexistente', 'visitante');
    expect(
      await screen.findByRole('heading', { name: 'Página não encontrada' }),
    ).toBeTruthy();
    expect(router.state.location.pathname).toBe('/inexistente');
  });

  it('prioriza primeiro acesso mesmo para endereço desconhecido', async () => {
    const router = open('/inexistente', 'analistaPrimeiroAcesso');
    await waitFor(() =>
      expect(router.state.location.pathname).toBe('/primeiro-acesso'),
    );
  });

  it.each([
    '/solicitacoes/0',
    '/solicitacoes/01',
    '/solicitacoes/1234567890123456789',
    '/solicitacoes/abc',
  ])(
    'trata identificador inválido %s como endereço desconhecido',
    async (path) => {
      const router = open(path, 'cliente');
      expect(
        await screen.findByRole('heading', { name: 'Página não encontrada' }),
      ).toBeTruthy();
      expect(router.state.location.pathname).toBe(path);
    },
  );
});

it.each(['ilegível', 'rede'])(
  'AP1 %s na abertura mostra indisponibilidade sem mudar endereço',
  async (failure) => {
    server.use(
      http.get('*/api/v1/contexto', () =>
        failure === 'rede'
          ? HttpResponse.error()
          : new HttpResponse('<html>proxy</html>', {
              status: 200,
              headers: { 'Content-Type': 'text/html' },
            }),
      ),
    );
    const { element, router } = createApp({ initialEntry: '/fila' });
    render(element);
    expect(
      await screen.findByRole(
        'heading',
        { name: 'Serviço indisponível' },
        { timeout: 10000 },
      ),
    ).toBeTruthy();
    expect(router.state.location.pathname).toBe('/fila');
  },
);

it('repete uma vez AP1 quando ocorre falha de rede e recupera a página', async () => {
  let calls = 0;
  server.use(
    http.get('*/api/v1/contexto', () =>
      ++calls === 1
        ? HttpResponse.error()
        : HttpResponse.json(contextoExample('visitante')),
    ),
  );
  const { element } = createApp({ initialEntry: '/' });
  render(element);
  expect(
    await screen.findByRole(
      'heading',
      { name: /Simule, solicite e acompanhe/ },
      { timeout: 5000 },
    ),
  ).toBeTruthy();
  expect(calls).toBe(2);
});
