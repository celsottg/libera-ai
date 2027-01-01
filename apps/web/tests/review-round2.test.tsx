import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import { createApp } from '../src/app/App';
import { httpError } from '../src/shared/api/error';
import { queryKeys } from '../src/shared/api/keys';
import { useApiRequest } from '../src/shared/api/use-api';
import type { ApiIntent } from '../src/shared/api/request';
import { FalhaApi } from '../src/shared/ui/FalhaApi';
import { apiExample, contextoExample } from './msw/examples';
import { createMockServer, mockApi } from './msw/server';
const server = createMockServer();
function mockContext(profile: 'analista' | 'visitante' = 'analista') {
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample(profile)),
    ),
  );
}
function WritePanel({ reler }: { reler?: ApiIntent['reler'] }) {
  const request = useApiRequest();
  const [done, setDone] = useState(0);
  return (
    <>
      <button
        onClick={() =>
          void request(
            (client, options) =>
              client.POST('/sessao', {
                ...options,
                body: {
                  email: 'cliente@example.test',
                  senha: 'Exemplo ficticio 1042!',
                },
              }),
            reler ? { reler } : undefined,
          )
            .catch(() => {})
            .finally(() => setDone((x) => x + 1))
        }
      >
        Enviar
      </button>
      <span>Concluídas: {done}</span>
    </>
  );
}
it('1: mudança apenas da busca não rouba foco do filtro', async () => {
  mockContext();
  server.use(mockApi('S04', 200));
  function Filter() {
    const navigate = useNavigate();
    return (
      <input
        aria-label="Filtro de teste"
        onChange={(e) => void navigate(`?valorMinCentavos=${e.target.value}`)}
      />
    );
  }
  const app = createApp({ initialEntry: '/fila', testPanel: <Filter /> });
  render(app.element);
  const input = await screen.findByLabelText('Filtro de teste');
  input.focus();
  fireEvent.change(input, { target: { value: '1' } });
  await waitFor(() =>
    expect(app.router.state.location.search).toBe('?valorMinCentavos=1'),
  );
  expect(document.activeElement).toBe(input);
});
it.each(['CADASTRO_EM_CONFERENCIA', 'REDEFINICAO_INCERTA'])(
  '2: %s não oferece retry',
  (codigo) => {
    render(
      <FalhaApi
        erro={httpError(503, {
          codigo,
          mensagem: 'Resultado incerto fictício',
        })}
        onRetry={() => {}}
      />,
    );
    expect(screen.getByText('Resultado incerto fictício')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).toBeNull();
  },
);
it('3: erro desconhecido é genérico sem retry e cancelamento não é mostrado', () => {
  const { rerender } = render(
    <FalhaApi erro={new Error('segredo fictício')} onRetry={() => {}} />,
  );
  expect(screen.getByRole('alert').textContent).toContain(
    'Não foi possível concluir a operação.',
  );
  expect(screen.queryByRole('button')).toBeNull();
  rerender(
    <FalhaApi
      erro={new DOMException('Cancelado', 'AbortError')}
      onRetry={() => {}}
    />,
  );
  expect(screen.queryByRole('alert')).toBeNull();
});
it('4: lista relê pedido e todas as filas filtradas', async () => {
  mockContext();
  server.use(
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json(apiExample('ID04', 200).body!),
    ),
  );
  const keys = [queryKeys.solicitacao('1042'), queryKeys.fila({})];
  const filtered = queryKeys.fila({ status: 'APROVADA' });
  const app = createApp({
    initialEntry: '/fila',
    testPanel: <WritePanel reler={keys} />,
  });
  render(app.element);
  await screen.findByRole('button', { name: 'Enviar' });
  app.queryClient.setQueryData(keys[0]!, {});
  app.queryClient.setQueryData(filtered, {});
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  await screen.findByText('Concluídas: 1');
  expect(app.queryClient.getQueryState(keys[0]!)?.isInvalidated).toBe(true);
  expect(app.queryClient.getQueryState(filtered)?.isInvalidated).toBe(true);
});
it.each(['RESPONSAVEL_DEFINIDO', 'PROPOSTA_VENCIDA', 'INTERVALO_ALTERADO'])(
  '5: 409 %s invalida as chaves indicadas',
  async (codigo) => {
    mockContext();
    server.use(
      http.post('*/api/v1/sessao', () =>
        HttpResponse.json(
          { codigo, mensagem: 'Estado alterado' },
          { status: 409 },
        ),
      ),
    );
    const key = queryKeys.fila({});
    const app = createApp({
      initialEntry: '/fila',
      testPanel: <WritePanel reler={[key]} />,
    });
    render(app.element);
    await screen.findByRole('button', { name: 'Enviar' });
    app.queryClient.setQueryData(key, {});
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await screen.findByText('Concluídas: 1');
    expect(app.queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  },
);
it.each([false, true])(
  '6: escrita posterior com reler=%s limpa aviso CSRF',
  async (withReread) => {
    mockContext();
    let calls = 0;
    server.use(
      http.post('*/api/v1/sessao', () =>
        ++calls === 1
          ? HttpResponse.json(apiExample('ID01', 403, 'CSRF_INVALIDO').body!, {
              status: 403,
            })
          : HttpResponse.json(apiExample('ID04', 200).body!),
      ),
    );
    const app = createApp({
      initialEntry: '/fila',
      testPanel: (
        <WritePanel reler={withReread ? [queryKeys.fila({})] : undefined} />
      ),
    });
    render(app.element);
    fireEvent.click(await screen.findByRole('button', { name: 'Enviar' }));
    await screen.findByText(/refaça a ação/i);
    await screen.findByText('Concluídas: 1');
    fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
    await screen.findByText('Concluídas: 2');
    expect(screen.queryByText(/refaça a ação/i)).toBeNull();
  },
);
it('7: sessão ativa e AP1 anônimo mostram aviso genérico', async () => {
  mockContext('visitante');
  server.use(
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json(apiExample('ID01', 409, 'SESSAO_ATIVA').body!, {
        status: 409,
      }),
    ),
  );
  const app = createApp({ initialEntry: '/entrar', testPanel: <WritePanel /> });
  render(app.element);
  fireEvent.click(await screen.findByRole('button', { name: 'Enviar' }));
  expect(
    await screen.findByText('Não foi possível concluir a operação.'),
  ).toBeTruthy();
});

it('9: retorno permitido abre o destino conectado', async () => {
  mockContext();
  const app = createApp({ initialEntry: '/entrar?retorno=%2Findicadores' });
  render(app.element);
  await waitFor(() =>
    expect(app.router.state.location.pathname).toBe('/indicadores'),
  );
});

it('10: segunda expiração após login na mesma página volta a Entrar', async () => {
  let user = true;
  let expired = 0;
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample(user ? 'analista' : 'visitante')),
    ),
  );
  server.use(
    http.get('*/api/v1/solicitacoes/1042', () => {
      user = false;
      expired++;
      return HttpResponse.json(
        apiExample('ID05', 401, 'SESSAO_INVALIDA').body!,
        { status: 401 },
      );
    }),
  );
  server.use(
    http.post('*/api/v1/sessao', () => {
      user = true;
      return HttpResponse.json(apiExample('ID04', 200).body!);
    }),
  );
  function Panel() {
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
            ).catch(() => {})
          }
        >
          Consultar
        </button>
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
          Entrar de novo
        </button>
      </>
    );
  }
  const app = createApp({ initialEntry: '/fila', testPanel: <Panel /> });
  render(app.element);
  fireEvent.click(await screen.findByRole('button', { name: 'Consultar' }));
  await screen.findByText('Sua sessão expirou');
  fireEvent.click(
    await screen.findByRole('button', { name: 'Entrar de novo' }),
  );
  await waitFor(() => expect(app.router.state.location.pathname).toBe('/fila'));
  fireEvent.click(await screen.findByRole('button', { name: 'Consultar' }));
  await waitFor(() =>
    expect(app.router.state.location.pathname).toBe('/entrar'),
  );
  expect(expired).toBe(2);
});

it('11: Sem acesso desaparece quando muda a conta do mesmo perfil', async () => {
  const a = contextoExample('analista');
  const b = structuredClone(a);
  b.usuario!.id = '18';
  b.usuario!.nome = 'Outra Pessoa';
  let current = a;
  server.use(http.get('*/api/v1/contexto', () => HttpResponse.json(current)));
  server.use(
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json(apiExample('ID05', 403, 'ACESSO_NEGADO').body!, {
        status: 403,
      }),
    ),
  );
  function Deny() {
    const request = useApiRequest();
    return (
      <button
        onClick={() =>
          void request((client, options) =>
            client.GET('/solicitacoes/{id}', {
              ...options,
              params: { path: { id: '1042' } },
            }),
          ).catch(() => {})
        }
      >
        Abrir
      </button>
    );
  }
  const app = createApp({ initialEntry: '/fila', testPanel: <Deny /> });
  render(app.element);
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir' }));
  await screen.findByRole('heading', { name: 'Sem acesso' });
  current = b;
  await app.queryClient.refetchQueries({ queryKey: queryKeys.contexto() });
  expect(
    await screen.findByRole('heading', { name: 'Fila da equipe' }),
  ).toBeTruthy();
});

it('12: falha de AP1 ao resolver sessão ativa mostra aviso', async () => {
  let calls = 0;
  server.use(
    http.get('*/api/v1/contexto', () =>
      ++calls === 1
        ? HttpResponse.json(contextoExample('visitante'))
        : new HttpResponse(null, { status: 503 }),
    ),
  );
  server.use(
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json(apiExample('ID01', 409, 'SESSAO_ATIVA').body!, {
        status: 409,
      }),
    ),
  );
  const app = createApp({ initialEntry: '/entrar', testPanel: <WritePanel /> });
  render(app.element);
  fireEvent.click(await screen.findByRole('button', { name: 'Enviar' }));
  expect(
    await screen.findByText('Não foi possível concluir a operação.'),
  ).toBeTruthy();
});

it.each([
  [400, 'REQUISICAO_INVALIDA'],
  [415, 'TIPO_NAO_ACEITO'],
] as const)(
  '13: %s registra só status e código, sem dados do corpo',
  async (status, codigo) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      mockContext('visitante');
      server.use(
        http.post('*/api/v1/sessao', () =>
          HttpResponse.json(
            { codigo, mensagem: 'dado fictício privado' },
            { status },
          ),
        ),
      );
      const app = createApp({
        initialEntry: '/entrar',
        testPanel: <WritePanel />,
      });
      render(app.element);
      fireEvent.click(await screen.findByRole('button', { name: 'Enviar' }));
      await screen.findByText('Concluídas: 1');
      expect(warn).toHaveBeenCalled();
      expect(JSON.stringify(warn.mock.calls)).not.toContain(
        'dado fictício privado',
      );
      expect(JSON.stringify(warn.mock.calls)).toContain(codigo);
    } finally {
      warn.mockRestore();
    }
  },
);

it('5: sessão ativa não invalida chaves informadas em reler', async () => {
  mockContext('visitante');
  server.use(
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json(apiExample('ID01', 409, 'SESSAO_ATIVA').body!, {
        status: 409,
      }),
    ),
  );
  const key = queryKeys.fila({});
  const app = createApp({
    initialEntry: '/entrar',
    testPanel: <WritePanel reler={[key]} />,
  });
  render(app.element);
  await screen.findByRole('button', { name: 'Enviar' });
  app.queryClient.setQueryData(key, {});
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  await screen.findByText('Concluídas: 1');
  expect(app.queryClient.getQueryState(key)?.isInvalidated).toBe(false);
});

it('reler múltiplo também invalida pedido e filas filtradas após 404', async () => {
  mockContext();
  server.use(
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json(
        { codigo: 'NAO_ENCONTRADO', mensagem: 'Não encontrado' },
        { status: 404 },
      ),
    ),
  );
  const order = queryKeys.solicitacao('1042');
  const filtered = queryKeys.fila({ status: 'APROVADA' });
  const app = createApp({
    initialEntry: '/fila',
    testPanel: <WritePanel reler={[order, queryKeys.fila({})]} />,
  });
  render(app.element);
  await screen.findByRole('button', { name: 'Enviar' });
  app.queryClient.setQueryData(order, {});
  app.queryClient.setQueryData(filtered, {});
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  await screen.findByText('Concluídas: 1');
  expect(app.queryClient.getQueryState(order)?.isInvalidated).toBe(true);
  expect(app.queryClient.getQueryState(filtered)?.isInvalidated).toBe(true);
});
