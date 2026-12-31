import { useState } from 'react';
import { focusManager, useQuery, useQueryClient } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import { createApp } from '../src/app/App';
import { queryKeys } from '../src/shared/api/keys';
import { useApiRequest } from '../src/shared/api/use-api';
import { contextoExample, apiExample } from './msw/examples';
import { createMockServer, mockApi, mockContexto } from './msw/server';

const server = createMockServer();
function Panel() {
  const request = useApiRequest();
  const cache = useQueryClient();
  function send() {
    return request((client, options) =>
      client.GET('/solicitacoes/{id}', {
        ...options,
        params: { path: { id: '1042' } },
      }),
    ).catch(() => undefined);
  }
  return (
    <>
      <button
        onClick={() => {
          cache.setQueryData(['dado-privado'], 'fictício');
          void Promise.all([send(), send(), send()]);
        }}
      >
        Consultar três vezes
      </button>
      <button
        onClick={() =>
          void cache.invalidateQueries({ queryKey: queryKeys.contexto() })
        }
      >
        Reler contexto
      </button>
    </>
  );
}

it('401 simultâneos limpam cache, consultam AP1 e preservam retorno mesmo se AP1 ainda retornar usuário', async () => {
  let reads = 0;
  server.use(
    http.get('*/api/v1/contexto', () => {
      reads++;
      return HttpResponse.json(contextoExample('analista'));
    }),
  );
  const example = apiExample('ID05', 401, 'SESSAO_INVALIDA');
  const tokens: (string | null)[] = [];
  server.use(
    http.get('*/api/v1/solicitacoes/1042', ({ request }) => {
      tokens.push(request.headers.get('X-CSRF-Token'));
      return HttpResponse.json(example.body!, { status: 401 });
    }),
  );
  const app = createApp({
    initialEntry: '/fila?pagina=2',
    testPanel: <Panel />,
  });
  const loginEntries = new Set<string>();
  const unsubscribe = app.router.subscribe((state) => {
    if (state.location.pathname === '/entrar')
      loginEntries.add(state.location.key);
  });
  render(app.element);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Consultar três vezes' }),
  );
  await waitFor(() =>
    expect(app.router.state.location.pathname).toBe('/entrar'),
  );
  expect(
    new URLSearchParams(app.router.state.location.search).get('retorno'),
  ).toBe('/fila?pagina=2');
  expect(await screen.findByText('Sua sessão expirou')).toBeTruthy();
  expect(app.queryClient.getQueryData(['dado-privado'])).toBeUndefined();
  expect(reads).toBeGreaterThanOrEqual(2);
  expect(tokens).toEqual([null, null, null]);
  expect(loginEntries.size).toBe(1);
  unsubscribe();
});

it('mudança de usuário em AP1 descarta cache da conta anterior', async () => {
  let account = contextoExample('analista');
  server.use(http.get('*/api/v1/contexto', () => HttpResponse.json(account)));
  const app = createApp({ initialEntry: '/fila', testPanel: <Panel /> });
  render(app.element);
  await screen.findByRole('button', { name: 'Reler contexto' });
  app.queryClient.setQueryData(['dado-privado'], 'fictício');
  account = contextoExample('cliente');
  fireEvent.click(screen.getByRole('button', { name: 'Reler contexto' }));
  await screen.findByRole('heading', { name: 'Sem acesso' });
  expect(app.queryClient.getQueryData(['dado-privado'])).toBeUndefined();
});

it('falha na releitura de AP1 preserva a tela e o usuário existentes', async () => {
  let fail = false;
  server.use(
    http.get('*/api/v1/contexto', () =>
      fail
        ? new HttpResponse(null, { status: 503 })
        : HttpResponse.json(contextoExample('analista')),
    ),
  );
  const app = createApp({ initialEntry: '/fila', testPanel: <Panel /> });
  render(app.element);
  await screen.findByRole('heading', { name: 'Fila da equipe' });
  fail = true;
  fireEvent.click(screen.getByRole('button', { name: 'Reler contexto' }));
  await waitFor(() =>
    expect(app.queryClient.getQueryState(queryKeys.contexto())?.status).toBe(
      'error',
    ),
  );
  expect(screen.getByRole('heading', { name: 'Fila da equipe' })).toBeTruthy();
  expect(app.router.state.location.pathname).toBe('/fila');
});

function LoginPanel({ onSettled }: { onSettled?: () => void }) {
  const request = useApiRequest();
  const [done, setDone] = useState(false);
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
          )
            .catch(() => undefined)
            .finally(() => {
              setDone(true);
              onSettled?.();
            })
        }
      >
        Enviar login
      </button>
      {done && <span>Resposta recebida</span>}
    </>
  );
}

it('CSRF inválido relê AP1, avisa e não repete a escrita; a próxima usa o token novo', async () => {
  let reads = 0;
  const tokens: (string | null)[] = [];
  server.use(
    http.get('*/api/v1/contexto', () => {
      const c = contextoExample('visitante');
      c.csrfToken = ++reads === 1 ? 'primeiro' : 'segundo';
      return HttpResponse.json(c);
    }),
  );
  const example = apiExample('ID01', 403, 'CSRF_INVALIDO');
  server.use(
    http.post('*/api/v1/sessao', ({ request }) => {
      tokens.push(request.headers.get('X-CSRF-Token'));
      return HttpResponse.json(example.body!, { status: 403 });
    }),
  );
  const app = createApp({ initialEntry: '/entrar', testPanel: <LoginPanel /> });
  render(app.element);
  fireEvent.click(await screen.findByRole('button', { name: 'Enviar login' }));
  await screen.findByText(/refaça a ação/i);
  await waitFor(() => expect(reads).toBeGreaterThanOrEqual(2));
  expect(tokens).toEqual(['primeiro']);
  fireEvent.click(screen.getByRole('button', { name: 'Enviar login' }));
  await waitFor(() => expect(tokens).toEqual(['primeiro', 'segundo']));
});

it('uma escrita que já estava em curso preserva o aviso de CSRF', async () => {
  let finishFirst!: () => void;
  const pendingFirst = new Promise<void>((resolve) => {
    finishFirst = resolve;
  });
  let calls = 0;
  const completed = vi.fn();
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('visitante')),
    ),
    http.post('*/api/v1/sessao', async () => {
      const call = ++calls;
      if (call === 1) await pendingFirst;
      if (call === 2) {
        return HttpResponse.json(
          apiExample('ID01', 403, 'CSRF_INVALIDO').body!,
          { status: 403 },
        );
      }
      return HttpResponse.json(apiExample('ID04', 200).body!);
    }),
  );
  const app = createApp({
    initialEntry: '/entrar',
    testPanel: <LoginPanel onSettled={completed} />,
  });
  render(app.element);
  const send = await screen.findByRole('button', { name: 'Enviar login' });

  try {
    fireEvent.click(send);
    await waitFor(() => expect(calls).toBe(1));
    fireEvent.click(send);
    await screen.findByText(/refaça a ação/i);
    await waitFor(() => expect(completed).toHaveBeenCalledTimes(1));
  } finally {
    finishFirst();
  }

  await waitFor(() => expect(completed).toHaveBeenCalledTimes(2));
  expect(screen.getByText(/refaça a ação/i)).toBeInTheDocument();

  fireEvent.click(send);
  await waitFor(() => expect(completed).toHaveBeenCalledTimes(3));
  expect(screen.queryByText(/refaça a ação/i)).toBeNull();
});

it('sessão ativa relê AP1 e abre a tela inicial ignorando retorno', async () => {
  let reads = 0;
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(
        contextoExample(++reads === 1 ? 'visitante' : 'analista'),
      ),
    ),
  );
  const example = apiExample('ID01', 409, 'SESSAO_ATIVA');
  server.use(
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json(example.body!, { status: 409 }),
    ),
  );
  const app = createApp({
    initialEntry: '/entrar?retorno=%2Findicadores',
    testPanel: <LoginPanel />,
  });
  render(app.element);
  fireEvent.click(await screen.findByRole('button', { name: 'Enviar login' }));
  await waitFor(() => expect(app.router.state.location.pathname).toBe('/fila'));
});

it('credenciais inválidas não encerram sessão nem limpam cache', async () => {
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('analista')),
    ),
  );
  const example = apiExample('ID04', 401, 'CREDENCIAIS_INVALIDAS');
  server.use(
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json(example.body!, { status: 401 }),
    ),
  );
  const app = createApp({ initialEntry: '/fila', testPanel: <LoginPanel /> });
  render(app.element);
  await screen.findByRole('button', { name: 'Enviar login' });
  app.queryClient.setQueryData(['dado-privado'], 'fictício');
  fireEvent.click(screen.getByRole('button', { name: 'Enviar login' }));
  await screen.findByText('Resposta recebida');
  expect(app.router.state.location.pathname).toBe('/fila');
  expect(app.queryClient.getQueryData(['dado-privado'])).toBe('fictício');
});

it.each(['VERSAO_DESATUALIZADA', 'ESTADO_INVALIDO', 'NAO_ENCONTRADO'])(
  '%s invalida a consulta associada à escrita',
  async (codigo) => {
    const status = codigo === 'NAO_ENCONTRADO' ? 404 : 409;
    server.use(mockContexto('analista'), mockApi('S05', status, codigo));
    const key = queryKeys.solicitacao('1042');
    function InvalidationPanel() {
      const request = useApiRequest();
      return (
        <button
          onClick={() =>
            void request(
              (client, options) =>
                client.POST('/solicitacoes/{id}/atribuicoes', {
                  ...options,
                  params: { path: { id: '1042' } },
                  body: { versao: 1, analistaId: '9' },
                }),
              { reler: [key] },
            ).catch(() => undefined)
          }
        >
          Atualizar pedido
        </button>
      );
    }
    const app = createApp({
      initialEntry: '/fila',
      testPanel: <InvalidationPanel />,
    });
    render(app.element);
    const update = await screen.findByRole('button', {
      name: 'Atualizar pedido',
    });
    app.queryClient.setQueryData(key, { versao: 1 });
    fireEvent.click(update);
    await waitFor(() =>
      expect(app.queryClient.getQueryState(key)?.isInvalidated).toBe(true),
    );
  },
);

it('GET 404 com dados em cache não provoca outra releitura da própria chave', async () => {
  const key = queryKeys.solicitacao('1042');
  let reads = 0;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () => {
      // O sucesso de reserva mantém o teste finito se o GET invalidar a própria chave.
      const status = ++reads === 1 ? 404 : 200;
      return HttpResponse.json(apiExample('S03', status).body!, { status });
    }),
  );
  function QueryPanel() {
    const request = useApiRequest();
    const query = useQuery({
      queryKey: key,
      initialData: true,
      staleTime: Infinity,
      queryFn: async ({ signal }) => {
        await request(
          (client, options) =>
            client.GET('/solicitacoes/{id}', {
              ...options,
              signal,
              params: { path: { id: '1042' } },
            }),
          { reler: [key] },
        );
        return true;
      },
    });
    const [done, setDone] = useState(false);
    return (
      <>
        <button onClick={() => void query.refetch().then(() => setDone(true))}>
          Reler pedido
        </button>
        {done && <span>Releitura concluída</span>}
      </>
    );
  }

  const app = createApp({ initialEntry: '/fila', testPanel: <QueryPanel /> });
  render(app.element);
  const refresh = await screen.findByRole('button', { name: 'Reler pedido' });
  expect(app.queryClient.getQueryData(key)).toBe(true);
  fireEvent.click(refresh);
  await screen.findByText('Releitura concluída');
  await waitFor(() =>
    expect(app.queryClient.isFetching({ queryKey: key })).toBe(0),
  );
  expect(reads).toBe(1);
  expect(app.queryClient.getQueryState(key)?.error).toMatchObject({
    status: 404,
  });
});

it('cancelamento não apresenta aviso de erro', async () => {
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('analista')),
    ),
  );
  function AbortPanel() {
    const request = useApiRequest();
    const [done, setDone] = useState(false);
    return (
      <>
        <button
          onClick={() => {
            const controller = new AbortController();
            controller.abort();
            void request((client, options) =>
              client.GET('/solicitacoes/{id}', {
                ...options,
                signal: controller.signal,
                params: { path: { id: '1042' } },
              }),
            ).catch(() => setDone(true));
          }}
        >
          Cancelar consulta
        </button>
        {done && <span>Consulta cancelada</span>}
      </>
    );
  }
  const app = createApp({ initialEntry: '/fila', testPanel: <AbortPanel /> });
  render(app.element);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Cancelar consulta' }),
  );
  await screen.findByText('Consulta cancelada');
  expect(screen.queryByRole('alert')).toBeNull();
  expect(app.router.state.location.pathname).toBe('/fila');
});

it('ao voltar à aba relê AP1', async () => {
  let reads = 0;
  server.use(
    http.get('*/api/v1/contexto', () => {
      reads++;
      return HttpResponse.json(contextoExample('analista'));
    }),
  );
  const app = createApp({ initialEntry: '/fila' });
  render(app.element);
  await screen.findByRole('heading', { name: 'Fila da equipe' });
  focusManager.setFocused(false);
  focusManager.setFocused(true);
  await waitFor(() => expect(reads).toBe(2));
  focusManager.setFocused(undefined);
});
