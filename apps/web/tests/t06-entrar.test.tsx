import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { apiExample, contextoExample } from './msw/examples';
import { createApp } from '../src/app/App';
import { createMockServer, mockApi, mockContexto } from './msw/server';

const server = createMockServer();

describe('T06 · Entrar', () => {
  it('credenciais inválidas preservam e-mail, limpam senha e focam senha', async () => {
    server.use(
      mockContexto('visitante'),
      mockApi('ID04', 401, 'CREDENCIAIS_INVALIDAS'),
    );
    const user = userEvent.setup();
    render(createApp({ initialEntry: '/entrar' }).element);
    const email = await screen.findByLabelText('E-mail');
    const senha = screen.getByLabelText('Senha');
    await user.type(email, 'cliente@example.test');
    await user.type(senha, 'senha-ficticia');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(
      await screen.findByText('E-mail ou senha inválidos', { exact: false }),
    ).toBeInTheDocument();
    expect(email).toHaveValue('cliente@example.test');
    expect(senha).toHaveValue('');
    await waitFor(() => expect(senha).toHaveFocus());
  });
});

it('envio atrasado bloqueia campos e impede pedidos duplicados', async () => {
  let requests = 0;
  let release: (() => void) | undefined;
  const waiting = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    mockContexto('visitante'),
    http.post('*/api/v1/sessao', async () => {
      requests++;
      await waiting;
      return HttpResponse.json(
        apiExample('ID04', 401, 'CREDENCIAIS_INVALIDAS').body,
        { status: 401 },
      );
    }),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/entrar' }).element);
  const email = await screen.findByLabelText('E-mail');
  const senha = screen.getByLabelText('Senha');
  await user.type(email, 'cliente@example.test');
  await user.type(senha, 'senha-ficticia');
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
  await waitFor(() => expect(requests).toBe(1));
  expect(email).toBeDisabled();
  expect(senha).toBeDisabled();
  const enviar = screen.getByRole('button', { name: /entrando/i });
  expect(enviar).toBeDisabled();
  await user.click(enviar);
  await user.keyboard('{Enter}');
  expect(requests).toBe(1);
  release?.();
  await screen.findByText(/E-mail ou senha inválidos/i);
});

it('429 com Retry-After bloqueia e libera novo envio após a espera', async () => {
  server.use(
    mockContexto('visitante'),
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json(apiExample('ID04', 429, 'LIMITE_TENTATIVAS').body, {
        status: 429,
        headers: { 'Retry-After': '2' },
      }),
    ),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/entrar' }).element);
  await user.type(
    await screen.findByLabelText('E-mail'),
    'cliente@example.test',
  );
  await user.type(screen.getByLabelText('Senha'), 'senha-ficticia');
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
  expect(await screen.findByText(/aguarde/i)).toBeInTheDocument();
  const botao = screen.getByRole('button', { name: /entrar/i });
  expect(botao).toBeDisabled();
  await waitFor(() => expect(botao).toBeEnabled());
});

it.each([502, 504])(
  '%i no login consulta AP1 e segue se a sessão existe',
  async (status) => {
    let pedido = false;
    let leituras = 0;
    server.use(
      http.get('*/api/v1/contexto', () => {
        leituras++;
        return HttpResponse.json(
          contextoExample(pedido ? 'cliente' : 'visitante'),
        );
      }),
      http.post('*/api/v1/sessao', () => {
        pedido = true;
        return new HttpResponse('<html>proxy</html>', { status });
      }),
    );
    const user = userEvent.setup();
    const app = createApp({ initialEntry: '/entrar' });
    render(app.element);
    await user.type(
      await screen.findByLabelText('E-mail'),
      'cliente@example.test',
    );
    await user.type(screen.getByLabelText('Senha'), 'senha-ficticia');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/minhas-solicitacoes'),
    );
    expect(leituras).toBeGreaterThanOrEqual(2);
  },
);

it('422 por campo marca senha e corrigi-la remove erro do campo', async () => {
  server.use(
    mockContexto('visitante'),
    mockApi('ID04', 422, 'SENHA_EXCEDE_BYTES'),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/entrar' }).element);
  await user.type(
    await screen.findByLabelText('E-mail'),
    'cliente@example.test',
  );
  const senha = screen.getByLabelText('Senha');
  await user.type(senha, 'senha-ficticia');
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
  await waitFor(() => expect(senha).toHaveAttribute('aria-invalid', 'true'));
  await waitFor(() => expect(senha).toHaveFocus());
  await user.type(senha, 'a');
  await waitFor(() =>
    expect(senha).not.toHaveAttribute('aria-invalid', 'true'),
  );
});

it('429 sem Retry-After legível permite nova tentativa', async () => {
  server.use(
    mockContexto('visitante'),
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json(apiExample('ID04', 429, 'LIMITE_TENTATIVAS').body, {
        status: 429,
        headers: { 'Retry-After': 'inválido' },
      }),
    ),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/entrar' }).element);
  await user.type(
    await screen.findByLabelText('E-mail'),
    'cliente@example.test',
  );
  await user.type(screen.getByLabelText('Senha'), 'senha-ficticia');
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
  expect(await screen.findByText(/aguarde/i)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled();
});

it.each([
  ['cliente', '/simular', 'CLIENTE', false, '/simular'],
  ['analista', '/indicadores', 'ANALISTA', false, '/indicadores'],
  [
    'analistaPrimeiroAcesso',
    '/indicadores',
    'ANALISTA',
    true,
    '/primeiro-acesso',
  ],
] as const)(
  'login de %s respeita retorno e pendência de primeiro acesso',
  async (profile, retorno, perfil, configurarPergunta, destino) => {
    const login = {
      ...(apiExample('ID04', 200).body as Record<string, unknown>),
      perfil,
      configurarPergunta,
      ...(perfil === 'ANALISTA' ? { id: '9', nome: 'Ana Exemplo' } : {}),
    };
    server.use(
      mockContexto('visitante'),
      http.post('*/api/v1/sessao', () => HttpResponse.json(login)),
    );
    const user = userEvent.setup();
    const app = createApp({
      initialEntry: `/entrar?retorno=${encodeURIComponent(retorno)}`,
    });
    render(app.element);
    await user.type(
      await screen.findByLabelText('E-mail'),
      'cliente@example.test',
    );
    await user.type(screen.getByLabelText('Senha'), 'senha-ficticia');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe(destino),
    );
  },
);

it('cabeçalho usa nome de ID04 e após recarga usa nome atualizado de AP1', async () => {
  let autenticado = false;
  server.use(
    http.get('*/api/v1/contexto', () => {
      const ctx = contextoExample(autenticado ? 'cliente' : 'visitante');
      if (ctx.usuario) ctx.usuario.nome = 'Nome Atualizado';
      return HttpResponse.json(ctx);
    }),
    http.post('*/api/v1/sessao', () => {
      autenticado = true;
      return HttpResponse.json(apiExample('ID04', 200).body);
    }),
  );
  const user = userEvent.setup();
  const primeira = createApp({ initialEntry: '/entrar' });
  const tela = render(primeira.element);
  await user.type(
    await screen.findByLabelText('E-mail'),
    'cliente@example.test',
  );
  await user.type(screen.getByLabelText('Senha'), 'senha-ficticia');
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
  expect(await screen.findByText('Luísa Exemplo')).toBeInTheDocument();
  tela.unmount();
  render(createApp({ initialEntry: '/minhas-solicitacoes' }).element);
  expect(await screen.findByText('Nome Atualizado')).toBeInTheDocument();
  expect(screen.queryByText('Luísa Exemplo')).not.toBeInTheDocument();
});

it('erro de credenciais substitui o aviso de CSRF anterior', async () => {
  let envios = 0;
  server.use(
    mockContexto('visitante'),
    http.post('*/api/v1/sessao', () =>
      ++envios === 1
        ? HttpResponse.json(apiExample('ID04', 403, 'CSRF_INVALIDO').body, {
            status: 403,
          })
        : HttpResponse.json(
            apiExample('ID04', 401, 'CREDENCIAIS_INVALIDAS').body,
            { status: 401 },
          ),
    ),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/entrar' }).element);
  await user.type(
    await screen.findByLabelText('E-mail'),
    'cliente@example.test',
  );
  await user.type(screen.getByLabelText('Senha'), 'senha-ficticia');
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
  expect(await screen.findByText(/refaça a ação/i)).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled(),
  );
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
  expect(
    await screen.findByText(/E-mail ou senha inválidos/i),
  ).toBeInTheDocument();
  expect(screen.queryByText(/refaça a ação/i)).not.toBeInTheDocument();
});

it.each([502, 504])(
  '%i no login consulta AP1 anônimo e permite tentar de novo',
  async (status) => {
    let enviada = false;
    let leiturasApos = 0;
    server.use(
      http.get('*/api/v1/contexto', () => {
        if (enviada) leiturasApos++;
        return HttpResponse.json(contextoExample('visitante'));
      }),
      http.post('*/api/v1/sessao', () => {
        enviada = true;
        return new HttpResponse('<html>proxy</html>', { status });
      }),
    );
    const user = userEvent.setup();
    const app = createApp({ initialEntry: '/entrar' });
    render(app.element);
    await user.type(
      await screen.findByLabelText('E-mail'),
      'cliente@example.test',
    );
    await user.type(screen.getByLabelText('Senha'), 'senha-ficticia');
    await user.click(screen.getByRole('button', { name: 'Entrar' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(leiturasApos).toBeGreaterThan(0);
    expect(app.router.state.location.pathname).toBe('/entrar');
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeEnabled();
  },
);
