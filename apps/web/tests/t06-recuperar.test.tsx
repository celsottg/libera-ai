import { act, render, screen, waitFor } from '@testing-library/react';
import { apiExample, contextoExample } from './msw/examples';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { http, HttpResponse } from 'msw';
import { createApp } from '../src/app/App';
import { createMockServer, mockApi, mockContexto } from './msw/server';

const server = createMockServer();

describe('T06 · Recuperação', () => {
  it('autorização inválida descarta o fluxo e volta ao e-mail', async () => {
    server.use(
      mockContexto('visitante'),
      mockApi('ID09', 200),
      mockApi('ID10', 200),
      mockApi('ID11', 422, 'AUTORIZACAO_INVALIDA'),
    );
    const user = userEvent.setup();
    const app = createApp({ initialEntry: '/recuperar-senha' });
    render(app.element);
    await user.type(
      await screen.findByLabelText('E-mail cadastrado'),
      'cliente@example.test',
    );
    await user.click(screen.getByRole('button', { name: 'Continuar' }));
    await user.type(
      await screen.findByLabelText(
        'Qual era o nome do seu primeiro animal de estimação?',
      ),
      'Pipoca',
    );
    await user.click(
      screen.getByRole('button', { name: 'Verificar resposta' }),
    );
    await user.type(
      await screen.findByLabelText('Nova senha'),
      'uma-senha-ficticia-longa',
    );
    await user.type(
      screen.getByLabelText('Confirme a nova senha'),
      'uma-senha-ficticia-longa',
    );
    await user.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
    expect(
      await screen.findByText(/Inicie uma nova recuperação/i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail cadastrado')).toBeInTheDocument();
    expect(app.router.state.location.pathname).toBe('/recuperar-senha');
  });
});

it('referências e resposta não entram em endereço, histórico, armazenamento, cache ou console', async () => {
  server.use(
    mockContexto('visitante'),
    mockApi('ID09', 200),
    mockApi('ID10', 200),
  );
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const user = userEvent.setup();
    const app = createApp({ initialEntry: '/recuperar-senha' });
    render(app.element);
    await user.type(
      await screen.findByLabelText('E-mail cadastrado'),
      'cliente@example.test',
    );
    await user.click(screen.getByRole('button', { name: 'Continuar' }));
    await user.type(
      await screen.findByLabelText(
        'Qual era o nome do seu primeiro animal de estimação?',
      ),
      'resposta-ficticia-unica',
    );
    await user.click(
      screen.getByRole('button', { name: 'Verificar resposta' }),
    );
    await screen.findByLabelText('Nova senha');
    const saidas = JSON.stringify({
      address: app.router.state.location,
      history: window.history.state,
      local: { ...localStorage },
      session: { ...sessionStorage },
      queries: app.queryClient
        .getQueryCache()
        .getAll()
        .map((q) => q.state),
      mutations: app.queryClient
        .getMutationCache()
        .getAll()
        .map((m) => m.state),
      console: [log.mock.calls, warn.mock.calls, error.mock.calls],
    });
    for (const valor of [
      'ficticio-tentativa',
      'ficticio-autorizacao',
      'resposta-ficticia-unica',
    ]) {
      expect(saidas).not.toContain(valor);
    }
  } finally {
    log.mockRestore();
    warn.mockRestore();
    error.mockRestore();
  }
});

it.each([502, 504])(
  '%i em ID10 descarta tentativa e pede novo início',
  async (status) => {
    server.use(
      mockContexto('visitante'),
      mockApi('ID09', 200),
      http.post(
        '*/api/v1/recuperacao/validacoes',
        () => new HttpResponse('<html>proxy</html>', { status }),
      ),
    );
    const user = userEvent.setup();
    render(createApp({ initialEntry: '/recuperar-senha' }).element);
    await user.type(
      await screen.findByLabelText('E-mail cadastrado'),
      'cliente@example.test',
    );
    await user.click(screen.getByRole('button', { name: 'Continuar' }));
    await user.type(
      await screen.findByLabelText(
        'Qual era o nome do seu primeiro animal de estimação?',
      ),
      'Pipoca',
    );
    await user.click(
      screen.getByRole('button', { name: 'Verificar resposta' }),
    );
    expect(
      await screen.findByText(/Não foi possível confirmar\. Comece de novo\./i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail cadastrado')).toBeInTheDocument();
    expect(
      screen.queryByLabelText(
        'Qual era o nome do seu primeiro animal de estimação?',
      ),
    ).not.toBeInTheDocument();
  },
);

it.each([502, 504])('%i em ID09 permite nova tentativa', async (status) => {
  server.use(
    mockContexto('visitante'),
    http.post(
      '*/api/v1/recuperacao/tentativas',
      () => new HttpResponse('<html>proxy</html>', { status }),
    ),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/recuperar-senha' }).element);
  await user.type(
    await screen.findByLabelText('E-mail cadastrado'),
    'cliente@example.test',
  );
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(screen.getByLabelText('E-mail cadastrado')).toHaveValue(
    'cliente@example.test',
  );
  expect(screen.getByRole('button', { name: 'Continuar' })).toBeEnabled();
});

it.each([
  [502, 'proxy'],
  [504, 'proxy'],
  [500, 'ERRO_INTERNO'],
  [503, 'SERVICO_INDISPONIVEL'],
  [503, 'REDEFINICAO_INCERTA'],
] as const)(
  '%i %s em ID11 descarta autorização e pede nova recuperação',
  async (status, codigo) => {
    server.use(
      mockContexto('visitante'),
      mockApi('ID09', 200),
      mockApi('ID10', 200),
      http.post('*/api/v1/recuperacao/redefinicoes', () =>
        codigo === 'proxy'
          ? new HttpResponse('<html>proxy</html>', { status })
          : HttpResponse.json(apiExample('ID11', status, codigo).body, {
              status,
            }),
      ),
    );
    const user = userEvent.setup();
    render(createApp({ initialEntry: '/recuperar-senha' }).element);
    await user.type(
      await screen.findByLabelText('E-mail cadastrado'),
      'cliente@example.test',
    );
    await user.click(screen.getByRole('button', { name: 'Continuar' }));
    await user.type(
      await screen.findByLabelText(
        'Qual era o nome do seu primeiro animal de estimação?',
      ),
      'Pipoca',
    );
    await user.click(
      screen.getByRole('button', { name: 'Verificar resposta' }),
    );
    await user.type(
      await screen.findByLabelText('Nova senha'),
      'uma-senha-ficticia-longa',
    );
    await user.type(
      screen.getByLabelText('Confirme a nova senha'),
      'uma-senha-ficticia-longa',
    );
    await user.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
    expect(await screen.findByText(/nova recuperação/i)).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail cadastrado')).toBeInTheDocument();
    expect(screen.queryByLabelText('Nova senha')).not.toBeInTheDocument();
  },
);

it('SENHAS_DIVERGENTES marca confirmação e permite tentar com a mesma autorização', async () => {
  let envios = 0;
  const autorizacoes: string[] = [];
  server.use(
    mockContexto('visitante'),
    mockApi('ID09', 200),
    mockApi('ID10', 200),
    http.post('*/api/v1/recuperacao/redefinicoes', async ({ request }) => {
      const body = (await request.json()) as { autorizacao: string };
      autorizacoes.push(body.autorizacao);
      return ++envios === 1
        ? HttpResponse.json(
            apiExample('ID11', 422, 'SENHAS_DIVERGENTES').body,
            { status: 422 },
          )
        : new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  const app = createApp({ initialEntry: '/recuperar-senha' });
  render(app.element);
  await user.type(
    await screen.findByLabelText('E-mail cadastrado'),
    'cliente@example.test',
  );
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  await user.type(
    await screen.findByLabelText(
      'Qual era o nome do seu primeiro animal de estimação?',
    ),
    'Pipoca',
  );
  await user.click(screen.getByRole('button', { name: 'Verificar resposta' }));
  await user.type(
    await screen.findByLabelText('Nova senha'),
    'uma-senha-ficticia-longa',
  );
  const confirmacao = screen.getByLabelText('Confirme a nova senha');
  await user.type(confirmacao, 'uma-senha-ficticia-longa');
  await user.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
  await waitFor(() =>
    expect(confirmacao).toHaveAttribute('aria-invalid', 'true'),
  );
  await waitFor(() => expect(confirmacao).toHaveFocus());
  await user.clear(confirmacao);
  await user.type(confirmacao, 'uma-senha-ficticia-longa');
  await user.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
  await waitFor(() =>
    expect(app.router.state.location.pathname).toBe('/entrar'),
  );
  expect(autorizacoes).toEqual([
    'ficticio-autorizacao',
    'ficticio-autorizacao',
  ]);
});

it('ID11 concluído não relê AP1, limpa cache privado e mostra aviso apenas uma vez', async () => {
  let leituras = 0;
  server.use(
    http.get('*/api/v1/contexto', () => {
      leituras++;
      return HttpResponse.json(contextoExample('visitante'));
    }),
    mockApi('ID09', 200),
    mockApi('ID10', 200),
    mockApi('ID11', 204),
  );
  const user = userEvent.setup();
  const app = createApp({ initialEntry: '/recuperar-senha' });
  render(app.element);
  await user.type(
    await screen.findByLabelText('E-mail cadastrado'),
    'cliente@example.test',
  );
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  await user.type(
    await screen.findByLabelText(
      'Qual era o nome do seu primeiro animal de estimação?',
    ),
    'Pipoca',
  );
  await user.click(screen.getByRole('button', { name: 'Verificar resposta' }));
  await user.type(
    await screen.findByLabelText('Nova senha'),
    'uma-senha-ficticia-longa',
  );
  await user.type(
    screen.getByLabelText('Confirme a nova senha'),
    'uma-senha-ficticia-longa',
  );
  const antes = leituras;
  app.queryClient.setQueryData(['dado-privado'], 'fictício');
  await user.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
  expect(await screen.findByText('Senha redefinida')).toBeInTheDocument();
  expect(app.router.state.location.pathname).toBe('/entrar');
  expect(app.router.state.location.state).toBeNull();
  expect(leituras).toBe(antes);
  expect(app.queryClient.getQueryData(['dado-privado'])).toBeUndefined();
  await act(async () => {
    await app.router.navigate('/cadastro');
  });
  await screen.findByRole('heading', { name: 'Criar conta' });
  await act(async () => {
    await app.router.navigate('/entrar');
  });
  await waitFor(() =>
    expect(screen.queryByText('Senha redefinida')).not.toBeInTheDocument(),
  );
});

it.each([false, true])(
  'TENTATIVA_INVALIDA com prazo vencido=%s limpa resposta e decide passo',
  async (vencida) => {
    const tentativa = {
      ...(apiExample('ID09', 200).body as Record<string, unknown>),
      expiraEm: new Date(Date.now() + (vencida ? -60000 : 60000)).toISOString(),
    };
    server.use(
      mockContexto('visitante'),
      http.post('*/api/v1/recuperacao/tentativas', () =>
        HttpResponse.json(tentativa),
      ),
      mockApi('ID10', 422, 'TENTATIVA_INVALIDA'),
    );
    const user = userEvent.setup();
    render(createApp({ initialEntry: '/recuperar-senha' }).element);
    await user.type(
      await screen.findByLabelText('E-mail cadastrado'),
      'cliente@example.test',
    );
    await user.click(screen.getByRole('button', { name: 'Continuar' }));
    const resposta = await screen.findByLabelText(
      'Qual era o nome do seu primeiro animal de estimação?',
    );
    await user.type(resposta, 'resposta-errada');
    await user.click(
      screen.getByRole('button', { name: 'Verificar resposta' }),
    );
    if (vencida)
      expect(
        await screen.findByLabelText('E-mail cadastrado'),
      ).toBeInTheDocument();
    else {
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(resposta).toHaveValue('');
      await waitFor(() => expect(resposta).toHaveFocus());
    }
  },
);

it('429 de ID10 termina após prazo da tentativa e volta ao e-mail', async () => {
  const tentativa = {
    ...(apiExample('ID09', 200).body as Record<string, unknown>),
    expiraEm: new Date(Date.now() - 60000).toISOString(),
  };
  server.use(
    mockContexto('visitante'),
    http.post('*/api/v1/recuperacao/tentativas', () =>
      HttpResponse.json(tentativa),
    ),
    http.post('*/api/v1/recuperacao/validacoes', () =>
      HttpResponse.json(apiExample('ID10', 429, 'LIMITE_TENTATIVAS').body, {
        status: 429,
        headers: { 'Retry-After': '1' },
      }),
    ),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/recuperar-senha' }).element);
  await user.type(
    await screen.findByLabelText('E-mail cadastrado'),
    'cliente@example.test',
  );
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  await user.type(
    await screen.findByLabelText(
      'Qual era o nome do seu primeiro animal de estimação?',
    ),
    'Pipoca',
  );
  await user.click(screen.getByRole('button', { name: 'Verificar resposta' }));
  expect(
    await screen.findByText(/O prazo terminou\. Comece de novo\./i),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('E-mail cadastrado')).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Verificar resposta' }),
  ).not.toBeInTheDocument();
});

it.each([
  [400, 'REQUISICAO_INVALIDA'],
  [403, 'CSRF_INVALIDO'],
  [409, 'SESSAO_ATIVA'],
  [415, 'TIPO_NAO_ACEITO'],
  [422, 'CAMPO_INVALIDO'],
] as const)(
  'ID11 %i %s mantém autorização para nova tentativa',
  async (status, codigo) => {
    const autorizacoes: string[] = [];
    server.use(
      mockContexto('visitante'),
      mockApi('ID09', 200),
      mockApi('ID10', 200),
      http.post('*/api/v1/recuperacao/redefinicoes', async ({ request }) => {
        const body = (await request.json()) as { autorizacao: string };
        autorizacoes.push(body.autorizacao);
        return autorizacoes.length === 1
          ? HttpResponse.json(apiExample('ID11', status, codigo).body, {
              status,
            })
          : new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    const app = createApp({ initialEntry: '/recuperar-senha' });
    render(app.element);
    await user.type(
      await screen.findByLabelText('E-mail cadastrado'),
      'cliente@example.test',
    );
    await user.click(screen.getByRole('button', { name: 'Continuar' }));
    await user.type(
      await screen.findByLabelText(
        'Qual era o nome do seu primeiro animal de estimação?',
      ),
      'Pipoca',
    );
    await user.click(
      screen.getByRole('button', { name: 'Verificar resposta' }),
    );
    await user.type(
      await screen.findByLabelText('Nova senha'),
      'uma-senha-ficticia-longa',
    );
    await user.type(
      screen.getByLabelText('Confirme a nova senha'),
      'uma-senha-ficticia-longa',
    );
    await user.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
    await waitFor(() => expect(autorizacoes).toHaveLength(1));
    const submit = screen.getByRole('button', { name: 'Salvar nova senha' });
    await waitFor(() => expect(submit).toBeEnabled());
    await user.click(submit);
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/entrar'),
    );
    expect(autorizacoes).toEqual([
      'ficticio-autorizacao',
      'ficticio-autorizacao',
    ]);
  },
);

it.each(['0', 'Wed, 01 Jan 2020 00:00:00 GMT'])(
  'ID10 429 com Retry-After %s e tentativa vencida volta imediatamente ao e-mail',
  async (retryAfter) => {
    const tentativa = {
      ...(apiExample('ID09', 200).body as Record<string, unknown>),
      expiraEm: new Date(Date.now() - 60000).toISOString(),
    };
    server.use(
      mockContexto('visitante'),
      http.post('*/api/v1/recuperacao/tentativas', () =>
        HttpResponse.json(tentativa),
      ),
      http.post('*/api/v1/recuperacao/validacoes', () =>
        HttpResponse.json(apiExample('ID10', 429, 'LIMITE_TENTATIVAS').body, {
          status: 429,
          headers: { 'Retry-After': retryAfter },
        }),
      ),
    );
    const user = userEvent.setup();
    render(createApp({ initialEntry: '/recuperar-senha' }).element);
    await user.type(
      await screen.findByLabelText('E-mail cadastrado'),
      'cliente@example.test',
    );
    await user.click(screen.getByRole('button', { name: 'Continuar' }));
    await user.type(
      await screen.findByLabelText(
        'Qual era o nome do seu primeiro animal de estimação?',
      ),
      'Pipoca',
    );
    await user.click(
      screen.getByRole('button', { name: 'Verificar resposta' }),
    );
    expect(
      await screen.findByText(/O prazo terminou\. Comece de novo\./i),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail cadastrado')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Verificar resposta' }),
    ).not.toBeInTheDocument();
  },
);

it('senha, resposta e referências ficam fora dos caches mesmo após falha com formulário aberto', async () => {
  server.use(
    mockContexto('visitante'),
    mockApi('ID09', 200),
    mockApi('ID10', 200),
    mockApi('ID11', 400, 'REQUISICAO_INVALIDA'),
  );
  const user = userEvent.setup();
  const app = createApp({ initialEntry: '/recuperar-senha' });
  render(app.element);
  await user.type(
    await screen.findByLabelText('E-mail cadastrado'),
    'cliente@example.test',
  );
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  await user.type(
    await screen.findByLabelText(
      'Qual era o nome do seu primeiro animal de estimação?',
    ),
    'resposta-ficticia-unica',
  );
  await user.click(screen.getByRole('button', { name: 'Verificar resposta' }));
  const senha = 'senha-ficticia-unica-longa';
  await user.type(await screen.findByLabelText('Nova senha'), senha);
  await user.type(screen.getByLabelText('Confirme a nova senha'), senha);
  await user.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(screen.getByLabelText('Nova senha')).toHaveValue(senha);
  const caches = JSON.stringify({
    queries: app.queryClient
      .getQueryCache()
      .getAll()
      .map((q) => q.state),
    mutations: app.queryClient
      .getMutationCache()
      .getAll()
      .map((m) => m.state),
  });
  for (const segredo of [
    senha,
    'resposta-ficticia-unica',
    'ficticio-tentativa',
    'ficticio-autorizacao',
  ])
    expect(caches).not.toContain(segredo);
});
