import { useState } from 'react';
import {
  onlineManager,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { httpError } from '../src/shared/api/error';
import { queryKeys } from '../src/shared/api/keys';
import { useApiRequest } from '../src/shared/api/use-api';
import { apiExample, contextoExample } from './msw/examples';
import { createMockServer, mockApi } from './msw/server';

const server = createMockServer();
function AccountPanel() {
  const [value, setValue] = useState('segredo anterior');
  const cache = useQueryClient();
  return (
    <>
      <p>{value}</p>
      <button onClick={() => setValue('valor revelado')}>Revelar</button>
      <button
        onClick={() =>
          void cache.invalidateQueries({ queryKey: queryKeys.contexto() })
        }
      >
        Reler
      </button>
    </>
  );
}
it('1: troca para outra conta do mesmo perfil limpa estado local na mesma rota', async () => {
  const first = contextoExample('cliente');
  const second = structuredClone(first);
  second.usuario!.id = '18';
  second.usuario!.nome = 'Outra Pessoa';
  let current = first;
  server.use(http.get('*/api/v1/contexto', () => HttpResponse.json(current)));
  const app = createApp({
    initialEntry: '/minhas-solicitacoes',
    testPanel: <AccountPanel />,
  });
  render(app.element);
  fireEvent.click(await screen.findByRole('button', { name: 'Revelar' }));
  current = second;
  fireEvent.click(screen.getByRole('button', { name: 'Reler' }));
  await screen.findByText('Outra Pessoa');
  expect(screen.queryByText('valor revelado')).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('main'));
});

function RequestPanel({ code, status }: { code: string; status: number }) {
  const request = useApiRequest();
  const [message, setMessage] = useState('');
  return (
    <>
      <button
        onClick={() =>
          void request((client, options) =>
            client.GET('/solicitacoes/{id}', {
              ...options,
              params: { path: { id: '1042' } },
            }),
          ).catch(() => setMessage('erro da tela'))
        }
      >
        Consultar
      </button>
      {message && <p role="alert">{message}</p>}
      <span>
        {code} {status}
      </span>
    </>
  );
}
it('2: falha tratada pela tela não cria alerta global nem repetição global', async () => {
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('analista')),
    ),
  );
  server.use(
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json(apiExample('ID01', 503, 'SERVICO_INDISPONIVEL').body!, {
        status: 503,
      }),
    ),
  );
  const app = createApp({
    initialEntry: '/fila',
    testPanel: <RequestPanel code="SERVICO_INDISPONIVEL" status={503} />,
  });
  render(app.element);
  fireEvent.click(await screen.findByRole('button', { name: 'Consultar' }));
  await screen.findByText('erro da tela');
  expect(screen.getAllByRole('alert')).toHaveLength(1);
  expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull();
});

it('4: AP1 posterior ao 401 reconhece novamente a mesma conta', async () => {
  const ctx = contextoExample('analista');
  let reads = 0;
  server.use(
    http.get('*/api/v1/contexto', () => {
      reads++;
      return HttpResponse.json(ctx);
    }),
  );
  server.use(
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json(apiExample('ID05', 401, 'SESSAO_INVALIDA').body!, {
        status: 401,
      }),
    ),
  );
  server.use(
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json(apiExample('ID04', 200).body!),
    ),
  );
  function LoginAgain() {
    const request = useApiRequest();
    const cache = useQueryClient();
    return (
      <>
        <RequestPanel code="SESSAO_INVALIDA" status={401} />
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
            ).then(() =>
              cache.refetchQueries({ queryKey: queryKeys.contexto() }),
            )
          }
        >
          Entrar novamente
        </button>
      </>
    );
  }
  const app = createApp({ initialEntry: '/fila', testPanel: <LoginAgain /> });
  render(app.element);
  fireEvent.click(await screen.findByRole('button', { name: 'Consultar' }));
  await waitFor(() =>
    expect(app.router.state.location.pathname).toBe('/entrar'),
  );
  await screen.findByText('Sua sessão expirou');
  fireEvent.click(
    await screen.findByRole('button', { name: 'Entrar novamente' }),
  );
  await waitFor(() => expect(app.router.state.location.pathname).toBe('/fila'));
  expect(reads).toBeGreaterThanOrEqual(3);
});

it('5: consultas e escritas executam mesmo offline', () => {
  const app = createApp({ initialEntry: '/' });
  expect(app.queryClient.getDefaultOptions().queries?.networkMode).toBe(
    'always',
  );
  expect(app.queryClient.getDefaultOptions().mutations?.networkMode).toBe(
    'always',
  );
  onlineManager.setOnline(true);
});

it.each([502, 504, 599])(
  '6: HTTP %i sem código conhecido é indisponibilidade',
  (status) => {
    expect(
      httpError(status, { codigo: 'PROXY', mensagem: 'Erro de proxy' })
        .reaction,
    ).toBe('unavailable');
  },
);

it('8: barra final abre Entrar sem tratar como endereço desconhecido', async () => {
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('visitante')),
    ),
  );
  const app = createApp({ initialEntry: '/entrar/' });
  render(app.element);
  expect(await screen.findByRole('heading', { name: 'Entrar' })).toBeTruthy();
});

it('7: foco vai ao conteúdo quando 403 troca a tela sem mudar a rota', async () => {
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('analista')),
    ),
  );
  server.use(
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json(apiExample('ID05', 403, 'ACESSO_NEGADO').body!, {
        status: 403,
      }),
    ),
  );
  const app = createApp({
    initialEntry: '/fila',
    testPanel: <RequestPanel code="ACESSO_NEGADO" status={403} />,
  });
  render(app.element);
  const button = await screen.findByRole('button', { name: 'Consultar' });
  button.focus();
  fireEvent.click(button);
  await screen.findByRole('heading', { name: 'Sem acesso' });
  expect(document.activeElement).toBe(screen.getByRole('main'));
});

it('PUT e DELETE enviam CSRF atual', async () => {
  const tokens: string[] = [];
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('analista')),
    ),
  );
  server.use(
    http.put('*/api/v1/conta/pergunta', ({ request }) => {
      tokens.push(`PUT:${request.headers.get('X-CSRF-Token')}`);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  server.use(
    http.delete('*/api/v1/sessao', ({ request }) => {
      tokens.push(`DELETE:${request.headers.get('X-CSRF-Token')}`);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  function Writes() {
    const request = useApiRequest();
    return (
      <button
        onClick={() => {
          void request((client, options) =>
            client.PUT('/conta/pergunta', {
              ...options,
              body: { pergunta: 'PRIMEIRO_ANIMAL', resposta: 'Exemplo' },
            }),
          ).then(() =>
            request((client, options) => client.DELETE('/sessao', options)),
          );
        }}
      >
        Escrever
      </button>
    );
  }
  const app = createApp({ initialEntry: '/fila', testPanel: <Writes /> });
  render(app.element);
  fireEvent.click(await screen.findByRole('button', { name: 'Escrever' }));
  await waitFor(() =>
    expect(tokens).toEqual([
      'PUT:ficticio-csrf-analista',
      'DELETE:ficticio-csrf-analista',
    ]),
  );
});

it('sem conexão a escrita falha imediatamente e não é reenviada ao reconectar', async () => {
  let calls = 0;
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('analista')),
    ),
  );
  server.use(
    http.post('*/api/v1/sessao', () => {
      calls++;
      return HttpResponse.error();
    }),
  );
  function OfflineWrite() {
    const request = useApiRequest();
    const mutation = useMutation({
      mutationFn: () =>
        request((client, options) =>
          client.POST('/sessao', {
            ...options,
            body: {
              email: 'cliente@example.test',
              senha: 'Exemplo ficticio 1042!',
            },
          }),
        ),
    });
    return (
      <>
        <button onClick={() => mutation.mutate()}>Gravar</button>
        {mutation.isError && <span>Falhou</span>}
      </>
    );
  }
  const app = createApp({ initialEntry: '/fila', testPanel: <OfflineWrite /> });
  render(app.element);
  await screen.findByRole('button', { name: 'Gravar' });
  onlineManager.setOnline(false);
  try {
    fireEvent.click(screen.getByRole('button', { name: 'Gravar' }));
    await screen.findByText('Falhou');
    expect(calls).toBe(1);
    onlineManager.setOnline(true);
    await waitFor(() => expect(app.queryClient.isMutating()).toBe(0));
    expect(calls).toBe(1);
  } finally {
    onlineManager.setOnline(true);
  }
});

it('escrita bem-sucedida invalida a consulta indicada por reler', async () => {
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('analista')),
    ),
  );
  server.use(
    http.post('*/api/v1/solicitacoes/1042/atribuicoes', () =>
      HttpResponse.json(apiExample('S05', 200).body!),
    ),
  );
  function Write() {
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
            { reler: [queryKeys.fila({})] },
          )
        }
      >
        Atribuir
      </button>
    );
  }
  const app = createApp({ initialEntry: '/fila', testPanel: <Write /> });
  render(app.element);
  await screen.findByRole('button', { name: 'Atribuir' });
  app.queryClient.setQueryData(queryKeys.fila({}), { itens: [] });
  fireEvent.click(screen.getByRole('button', { name: 'Atribuir' }));
  await waitFor(() =>
    expect(
      app.queryClient.getQueryState(queryKeys.fila({}))?.isInvalidated,
    ).toBe(true),
  );
});

it('403 em pedido descarta cache do pedido e mostra Sem acesso', async () => {
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('analista')),
    ),
  );
  server.use(
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json(apiExample('ID05', 403, 'ACESSO_NEGADO').body!, {
        status: 403,
      }),
    ),
  );
  const app = createApp({
    initialEntry: '/fila',
    testPanel: <RequestPanel code="ACESSO_NEGADO" status={403} />,
  });
  render(app.element);
  await screen.findByRole('button', { name: 'Consultar' });
  app.queryClient.setQueryData(queryKeys.solicitacao('1042'), {
    segredo: 'fictício',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Consultar' }));
  await screen.findByRole('heading', { name: 'Sem acesso' });
  expect(
    app.queryClient.getQueryData(queryKeys.solicitacao('1042')),
  ).toBeUndefined();
});

it('resposta pendente da conta anterior é descartada após troca de conta', async () => {
  const a = contextoExample('cliente');
  const b = structuredClone(a);
  b.usuario!.id = '18';
  b.usuario!.nome = 'Outra Pessoa';
  let current = a;
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let started!: () => void;
  const received = new Promise<void>((resolve) => {
    started = resolve;
  });
  server.use(http.get('*/api/v1/contexto', () => HttpResponse.json(current)));
  server.use(
    http.get('*/api/v1/solicitacoes/1042', async () => {
      started();
      await gate;
      return HttpResponse.json({ ficticio: 'conta anterior' });
    }),
  );
  let output: unknown;
  let settled = false;
  function Pending() {
    const request = useApiRequest();
    const cache = useQueryClient();
    return (
      <>
        <button
          onClick={() =>
            void request((client, options) =>
              client.GET('/solicitacoes/{id}', {
                ...options,
                params: { path: { id: '1042' } },
              }),
            )
              .then((data) => {
                output = data;
              })
              .catch(() => {})
              .finally(() => {
                settled = true;
              })
          }
        >
          Abrir pedido
        </button>
        <button
          onClick={() =>
            void cache.invalidateQueries({ queryKey: queryKeys.contexto() })
          }
        >
          Trocar
        </button>
      </>
    );
  }
  const app = createApp({
    initialEntry: '/minhas-solicitacoes',
    testPanel: <Pending />,
  });
  render(app.element);
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir pedido' }));
  await received;
  current = b;
  fireEvent.click(screen.getByRole('button', { name: 'Trocar' }));
  await screen.findByText('Outra Pessoa');
  release();
  await waitFor(() => expect(settled).toBe(true));
  expect(output).toBeUndefined();
});

it('403 em escrita mostra Sem acesso e descarta pedido', async () => {
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('analista')),
    ),
  );
  server.use(
    http.post('*/api/v1/solicitacoes/1042/atribuicoes', () =>
      HttpResponse.json(apiExample('ID05', 403, 'ACESSO_NEGADO').body!, {
        status: 403,
      }),
    ),
  );
  function Write() {
    const request = useApiRequest();
    return (
      <button
        onClick={() =>
          void request((client, options) =>
            client.POST('/solicitacoes/{id}/atribuicoes', {
              ...options,
              params: { path: { id: '1042' } },
              body: { versao: 1, analistaId: '9' },
            }),
          ).catch(() => {})
        }
      >
        Atribuir
      </button>
    );
  }
  const app = createApp({ initialEntry: '/fila', testPanel: <Write /> });
  render(app.element);
  await screen.findByRole('button', { name: 'Atribuir' });
  app.queryClient.setQueryData(queryKeys.solicitacao('1042'), {
    exemplo: true,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Atribuir' }));
  await screen.findByRole('heading', { name: 'Sem acesso' });
  expect(
    app.queryClient.getQueryData(queryKeys.solicitacao('1042')),
  ).toBeUndefined();
});

it('falha de rede recuperada pela consulta não deixa aviso global', async () => {
  let calls = 0;
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('analista')),
    ),
  );
  server.use(
    mockApi('S04', 200),
    http.get('*/api/v1/solicitacoes/1042', () =>
      ++calls === 1
        ? HttpResponse.error()
        : HttpResponse.json({ exemplo: true }),
    ),
  );
  function QueryPanel() {
    const request = useApiRequest();
    const result = useQuery({
      queryKey: ['consulta-teste'],
      queryFn: () =>
        request((client, options) =>
          client.GET('/solicitacoes/{id}', {
            ...options,
            params: { path: { id: '1042' } },
          }),
        ),
    });
    return <p>{result.isSuccess ? 'Consulta recuperada' : 'Consultando'}</p>;
  }
  const app = createApp({ initialEntry: '/fila', testPanel: <QueryPanel /> });
  render(app.element);
  await screen.findByText('Consulta recuperada');
  expect(calls).toBe(2);
  expect(screen.queryByRole('alert')).toBeNull();
});
