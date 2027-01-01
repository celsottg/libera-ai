import { useQueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { queryKeys } from '../src/shared/api/keys';
import { apiExample, contextoExample } from './msw/examples';
import { createMockServer } from './msw/server';

const server = createMockServer();
function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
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
async function preencherLogin(user: ReturnType<typeof userEvent.setup>) {
  await user.type(
    await screen.findByLabelText('E-mail'),
    'cliente@example.test',
  );
  await user.type(screen.getByLabelText('Senha'), 'senha-ficticia');
  await user.click(screen.getByRole('button', { name: 'Entrar' }));
}

it('login que termina fora de Entrar ainda atualiza sessão', async () => {
  const login = gate();
  let enviado = false;
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('visitante')),
    ),
    http.post('*/api/v1/sessao', async () => {
      enviado = true;
      await login.promise;
      return HttpResponse.json(apiExample('ID04', 200).body);
    }),
  );
  const user = userEvent.setup();
  const app = createApp({ initialEntry: '/entrar' });
  render(app.element);
  try {
    await preencherLogin(user);
    await waitFor(() => expect(enviado).toBe(true));
    await app.router.navigate('/cadastro');
    login.release();
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/minhas-solicitacoes'),
    );
    expect(await screen.findByText('Luísa Exemplo')).toBeInTheDocument();
  } finally {
    login.release();
  }
});

it('AP1 anônimo lento iniciado antes de ID04 não sobrescreve a conta nova', async () => {
  const leitura = gate();
  let leituras = 0;
  server.use(
    http.get('*/api/v1/contexto', async () => {
      if (++leituras === 2) await leitura.promise;
      return HttpResponse.json(contextoExample('visitante'));
    }),
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json(apiExample('ID04', 200).body),
    ),
  );
  const user = userEvent.setup();
  const app = createApp({ initialEntry: '/entrar', testPanel: <Reler /> });
  render(app.element);
  try {
    await screen.findByLabelText('E-mail');
    await user.click(screen.getByRole('button', { name: 'Reler AP1' }));
    await waitFor(() => expect(leituras).toBe(2));
    await preencherLogin(user);
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/minhas-solicitacoes'),
    );
    app.queryClient.setQueryData(['privado'], 'dado-novo');
    leitura.release();
    await waitFor(() =>
      expect(
        app.queryClient.isFetching({ queryKey: queryKeys.contexto() }),
      ).toBe(0),
    );
    expect(app.router.state.location.pathname).toBe('/minhas-solicitacoes');
    expect(app.queryClient.getQueryData(['privado'])).toBe('dado-novo');
    expect(await screen.findByText('Luísa Exemplo')).toBeInTheDocument();
  } finally {
    leitura.release();
  }
});

it('outra conta surge enquanto ID04 está pendente: reler AP1 e respeitar cookie vigente', async () => {
  const login = gate();
  let enviado = false;
  let trocou = false;
  let leituras = 0;
  server.use(
    http.get('*/api/v1/contexto', () => {
      leituras++;
      return HttpResponse.json(
        contextoExample(trocou ? 'analista' : 'visitante'),
      );
    }),
    http.post('*/api/v1/sessao', async () => {
      enviado = true;
      await login.promise;
      return HttpResponse.json(apiExample('ID04', 200).body);
    }),
  );
  const user = userEvent.setup();
  const app = createApp({ initialEntry: '/entrar', testPanel: <Reler /> });
  render(app.element);
  try {
    await preencherLogin(user);
    await waitFor(() => expect(enviado).toBe(true));
    trocou = true;
    await user.click(screen.getByRole('button', { name: 'Reler AP1' }));
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/fila'),
    );
    const antes = leituras;
    login.release();
    await waitFor(() => expect(leituras).toBeGreaterThan(antes));
    expect(app.router.state.location.pathname).toBe('/fila');
    expect(await screen.findByText('Ana Exemplo')).toBeInTheDocument();
    expect(screen.queryByText('Luísa Exemplo')).not.toBeInTheDocument();
  } finally {
    login.release();
  }
});

it('AP1 lento anterior a ID08 não substitui releitura após saída', async () => {
  const leitura = gate();
  let leituras = 0;
  let saiu = false;
  server.use(
    http.get('*/api/v1/contexto', async () => {
      const numero = ++leituras;
      if (numero === 2) {
        await leitura.promise;
        return HttpResponse.json(contextoExample('cliente'));
      }
      return HttpResponse.json(contextoExample(saiu ? 'visitante' : 'cliente'));
    }),
    http.delete('*/api/v1/sessao', () => {
      saiu = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  const app = createApp({
    initialEntry: '/minhas-solicitacoes',
    testPanel: <Reler />,
  });
  render(app.element);
  try {
    await screen.findByRole('button', { name: 'Sair' });
    await user.click(screen.getByRole('button', { name: 'Reler AP1' }));
    await waitFor(() => expect(leituras).toBe(2));
    await user.click(screen.getByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(leituras).toBeGreaterThanOrEqual(3));
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/entrar'),
    );
    leitura.release();
    await waitFor(() =>
      expect(
        app.queryClient.isFetching({ queryKey: queryKeys.contexto() }),
      ).toBe(0),
    );
    expect(app.router.state.location.pathname).toBe('/entrar');
    expect(screen.queryByText('Luísa Exemplo')).not.toBeInTheDocument();
  } finally {
    leitura.release();
  }
});

it('AP1 lento anterior a ID05 não substitui releitura após salvar pergunta', async () => {
  const leitura = gate();
  let leituras = 0;
  let salva = false;
  server.use(
    http.get('*/api/v1/contexto', async () => {
      const numero = ++leituras;
      if (numero === 2) {
        await leitura.promise;
        return HttpResponse.json(contextoExample('analistaPrimeiroAcesso'));
      }
      return HttpResponse.json(
        contextoExample(salva ? 'analista' : 'analistaPrimeiroAcesso'),
      );
    }),
    http.put('*/api/v1/conta/pergunta', () => {
      salva = true;
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const user = userEvent.setup();
  const app = createApp({
    initialEntry: '/primeiro-acesso',
    testPanel: <Reler />,
  });
  render(app.element);
  try {
    await user.selectOptions(
      await screen.findByLabelText('Pergunta'),
      'FILME_FAVORITO',
    );
    await user.type(screen.getByLabelText(/^Resposta/), 'Filme fictício');
    await user.click(screen.getByRole('button', { name: 'Reler AP1' }));
    await waitFor(() => expect(leituras).toBe(2));
    await user.click(
      screen.getByRole('button', { name: 'Salvar e continuar' }),
    );
    await waitFor(() => expect(leituras).toBeGreaterThanOrEqual(3));
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/fila'),
    );
    leitura.release();
    await waitFor(() =>
      expect(
        app.queryClient.isFetching({ queryKey: queryKeys.contexto() }),
      ).toBe(0),
    );
    expect(app.router.state.location.pathname).toBe('/fila');
  } finally {
    leitura.release();
  }
});

it('AP1 falha após troca de conta durante ID04: indisponibilidade sem dados anteriores', async () => {
  const login = gate();
  let enviado = false;
  let trocou = false;
  let falha = false;
  server.use(
    http.get('*/api/v1/contexto', () =>
      falha
        ? HttpResponse.error()
        : HttpResponse.json(contextoExample(trocou ? 'analista' : 'visitante')),
    ),
    http.post('*/api/v1/sessao', async () => {
      enviado = true;
      await login.promise;
      return HttpResponse.json(apiExample('ID04', 200).body);
    }),
  );
  const user = userEvent.setup();
  const app = createApp({ initialEntry: '/entrar', testPanel: <Reler /> });
  render(app.element);
  try {
    await preencherLogin(user);
    await waitFor(() => expect(enviado).toBe(true));
    trocou = true;
    await user.click(screen.getByRole('button', { name: 'Reler AP1' }));
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/fila'),
    );
    expect(await screen.findByText('Ana Exemplo')).toBeInTheDocument();
    app.queryClient.setQueryData(['privado'], 'dado-antigo');
    falha = true;
    login.release();
    expect(
      await screen.findByRole('heading', { name: 'Serviço indisponível' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Ana Exemplo')).not.toBeInTheDocument();
    expect(screen.queryByText('Luísa Exemplo')).not.toBeInTheDocument();
    expect(app.queryClient.getQueryData(['privado'])).toBeUndefined();
  } finally {
    login.release();
  }
});
