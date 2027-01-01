import { render, screen, waitFor } from '@testing-library/react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../src/shared/api/keys';
import { useApiRequest } from '../src/shared/api/use-api';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { apiExample, contextoExample } from './msw/examples';
import { createMockServer } from './msw/server';

const server = createMockServer();

describe('T06 · Sair', () => {
  it('204 limpa sessão e abre Entrar sem retorno nem aviso de expiração', async () => {
    let autenticado = true;
    let leituras = 0;
    server.use(
      http.get('*/api/v1/contexto', () => {
        leituras++;
        return HttpResponse.json(
          contextoExample(autenticado ? 'cliente' : 'visitante'),
        );
      }),
      http.delete('*/api/v1/sessao', () => {
        autenticado = false;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    const app = createApp({ initialEntry: '/minhas-solicitacoes' });
    render(app.element);
    await user.click(await screen.findByRole('button', { name: 'Sair' }));
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/entrar'),
    );
    expect(app.router.state.location.search).toBe('');
    expect(screen.queryByText(/sessão expirou/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Luísa Exemplo')).not.toBeInTheDocument();
    expect(leituras).toBeGreaterThanOrEqual(2);
  });

  it.each([500, 503])(
    '%i mantém a conta e permite tentar sair de novo',
    async (status) => {
      const code = status === 500 ? 'ERRO_INTERNO' : 'SERVICO_INDISPONIVEL';
      let leituras = 0;
      server.use(
        http.get('*/api/v1/contexto', () => {
          leituras++;
          return HttpResponse.json(contextoExample('cliente'));
        }),
        http.delete('*/api/v1/sessao', () =>
          HttpResponse.json(apiExample('ID08', status, code).body, { status }),
        ),
      );
      const user = userEvent.setup();
      const app = createApp({ initialEntry: '/minhas-solicitacoes' });
      render(app.element);
      await user.click(await screen.findByRole('button', { name: 'Sair' }));
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(app.router.state.location.pathname).toBe('/minhas-solicitacoes');
      expect(screen.getByRole('button', { name: 'Sair' })).toBeEnabled();
      expect(screen.getByText('Luísa Exemplo')).toBeInTheDocument();
      expect(leituras).toBe(1);
    },
  );
});

describe('T06 · resultado incerto da saída', () => {
  it.each([
    ['403', 'visitante', true],
    ['403', 'cliente', false],
    ['rede', 'visitante', true],
    ['rede', 'cliente', false],
    ['rede', 'falha', false],
    ['ilegível', 'visitante', true],
    ['ilegível', 'cliente', false],
    ['502', 'visitante', true],
    ['502', 'cliente', false],
    ['504', 'visitante', true],
    ['504', 'cliente', false],
  ] as const)(
    '%s com AP1 %s decide saída por contexto',
    async (failure, after, saiu) => {
      let pediuSaida = false;
      let leiturasApos = 0;
      server.use(
        http.get('*/api/v1/contexto', () => {
          if (!pediuSaida) return HttpResponse.json(contextoExample('cliente'));
          leiturasApos++;
          return after === 'falha'
            ? HttpResponse.error()
            : HttpResponse.json(contextoExample(after));
        }),
        http.delete('*/api/v1/sessao', () => {
          pediuSaida = true;
          if (failure === 'rede') return HttpResponse.error();
          if (failure === 'ilegível')
            return new HttpResponse('<html>proxy</html>', { status: 200 });
          if (failure !== '403')
            return new HttpResponse('<html>proxy</html>', {
              status: Number(failure),
            });
          return HttpResponse.json(
            apiExample('ID08', 403, 'CSRF_INVALIDO').body,
            { status: 403 },
          );
        }),
      );
      const user = userEvent.setup();
      const app = createApp({ initialEntry: '/minhas-solicitacoes' });
      render(app.element);
      await user.click(await screen.findByRole('button', { name: 'Sair' }));
      await waitFor(() => expect(leiturasApos).toBeGreaterThan(0));
      if (saiu) {
        await waitFor(() =>
          expect(app.router.state.location.pathname).toBe('/entrar'),
        );
        expect(app.router.state.location.search).toBe('');
        expect(screen.queryByText(/sessão expirou/i)).not.toBeInTheDocument();
      } else {
        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(app.router.state.location.pathname).toBe('/minhas-solicitacoes');
        if (failure === '403')
          expect(screen.getByText(/refaça a ação/i)).toBeInTheDocument();
      }
    },
  );

  it('AP1 falha após 204: serviço indisponível sem dados da conta anterior', async () => {
    let saiu = false;
    server.use(
      http.get('*/api/v1/contexto', () =>
        saiu
          ? HttpResponse.error()
          : HttpResponse.json(contextoExample('cliente')),
      ),
      http.delete('*/api/v1/sessao', () => {
        saiu = true;
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    const app = createApp({ initialEntry: '/minhas-solicitacoes' });
    render(app.element);
    await user.click(await screen.findByRole('button', { name: 'Sair' }));
    expect(
      await screen.findByRole('heading', { name: 'Serviço indisponível' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Luísa Exemplo')).not.toBeInTheDocument();
  });
});

it('AP1 anônimo durante ID08 pendente conclui saída sem retorno nem expiração', async () => {
  let release!: () => void;
  const pendente = new Promise<void>((resolve) => {
    release = resolve;
  });
  let saiu = false;
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample(saiu ? 'visitante' : 'cliente')),
    ),
    http.delete('*/api/v1/sessao', async () => {
      saiu = true;
      await pendente;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  function Reler() {
    const client = useQueryClient();
    return (
      <button
        onClick={() =>
          void client.invalidateQueries({ queryKey: queryKeys.contexto() })
        }
      >
        Reler AP1
      </button>
    );
  }
  const user = userEvent.setup();
  const app = createApp({
    initialEntry: '/minhas-solicitacoes',
    testPanel: <Reler />,
  });
  render(app.element);
  try {
    await user.click(await screen.findByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(saiu).toBe(true));
    await user.click(screen.getByRole('button', { name: 'Reler AP1' }));
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/entrar'),
    );
    expect(app.router.state.location.search).toBe('');
    expect(screen.queryByText(/sessão expirou/i)).not.toBeInTheDocument();
  } finally {
    release();
  }
});

it('401 de outra chamada durante ID08 pendente não anuncia expiração nem acrescenta retorno', async () => {
  let liberar!: () => void;
  const pendente = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  let emSaida = false;
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample(emSaida ? 'visitante' : 'cliente')),
    ),
    http.delete('*/api/v1/sessao', async () => {
      emSaida = true;
      await pendente;
      return new HttpResponse(null, { status: 204 });
    }),
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json(apiExample('ID05', 401, 'SESSAO_INVALIDA').body, {
        status: 401,
      }),
    ),
  );
  function Consultar() {
    const request = useApiRequest();
    return (
      <button
        onClick={() =>
          void request((api, options) =>
            api.GET('/solicitacoes/{id}', {
              ...options,
              params: { path: { id: '1042' } },
            }),
          ).catch(() => undefined)
        }
      >
        Consultar
      </button>
    );
  }
  const user = userEvent.setup();
  const app = createApp({
    initialEntry: '/minhas-solicitacoes',
    testPanel: <Consultar />,
  });
  render(app.element);
  try {
    await user.click(await screen.findByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(emSaida).toBe(true));
    await user.click(screen.getByRole('button', { name: 'Consultar' }));
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/entrar'),
    );
    expect(app.router.state.location.search).toBe('');
    expect(screen.queryByText(/sessão expirou/i)).not.toBeInTheDocument();
  } finally {
    liberar();
  }
});
