import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { apiExample, contextoExample } from './msw/examples';
import { createMockServer, mockContexto } from './msw/server';

const server = createMockServer();
const detalhe = apiExample('S03', 200, 'responsavel').body;
const equipe = apiExample('AP2', 200, 'equipe').body;
const negado = { codigo: 'ACESSO_NEGADO', mensagem: 'Acesso negado.' };

it('W1 transferir com sucesso navega à fila sem reler pedido depois do S06', async () => {
  let transferiu = false;
  let leiturasDepois = 0;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () => {
      if (transferiu) {
        leiturasDepois++;
        return HttpResponse.json(negado, { status: 403 });
      }
      return HttpResponse.json(detalhe);
    }),
    http.get('*/api/v1/analistas/ativos', () => HttpResponse.json(equipe)),
    http.get('*/api/v1/solicitacoes', () =>
      HttpResponse.json(apiExample('S04', 200).body),
    ),
    http.post('*/api/v1/solicitacoes/1042/transferencias', () => {
      transferiu = true;
      return HttpResponse.json({ id: '1042', versao: 8, transferida: true });
    }),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/solicitacoes/1042' });
  render(app.element);
  const botao = await screen.findByRole('button', { name: 'Transferir' });
  app.queryClient.setQueryData(['fila', { pagina: 2 }], { pagina: 2 });
  app.queryClient.setQueryData(['fila', { pagina: 3 }], { pagina: 3 });
  await usuario.click(botao);
  const painel = await screen.findByRole('dialog');
  await usuario.selectOptions(within(painel).getByRole('combobox'), '10');
  await usuario.click(
    within(painel).getByRole('button', { name: 'Transferir' }),
  );
  await waitFor(() => expect(app.router.state.location.pathname).toBe('/fila'));
  expect(
    await screen.findByText('Pedido #1042 transferido para Bruno Exemplo.'),
  ).toBeVisible();
  expect(
    screen.queryByText('Sem acesso a este pedido'),
  ).not.toBeInTheDocument();
  expect(leiturasDepois).toBe(0);
  expect(
    app.queryClient.getQueryState(['fila', { pagina: 2 }])?.isInvalidated,
  ).toBe(true);
  expect(
    app.queryClient.getQueryState(['fila', { pagina: 3 }])?.isInvalidated,
  ).toBe(true);
});

it('W2 acesso restaurado após voltar ao pedido dispara nova leitura', async () => {
  let acesso = false;
  let leituras = 0;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () => {
      leituras++;
      return acesso
        ? HttpResponse.json(detalhe)
        : HttpResponse.json(negado, { status: 403 });
    }),
    http.get('*/api/v1/solicitacoes', () =>
      HttpResponse.json(apiExample('S04', 200).body),
    ),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/solicitacoes/1042' });
  render(app.element);
  expect(await screen.findByText('Sem acesso a este pedido')).toBeVisible();
  await usuario.click(screen.getByRole('link', { name: /Fila/ }));
  await waitFor(() => expect(app.router.state.location.pathname).toBe('/fila'));
  acesso = true;
  const antes = leituras;
  await act(() => app.router.navigate(-1));
  expect(
    await screen.findByRole('heading', { name: 'Solicitação #1042' }),
  ).toBeVisible();
  expect(leituras).toBeGreaterThan(antes);
});

it('W4 CSRF é anunciado dentro do painel e preserva a escolha', async () => {
  let falhou = false;
  let liberar!: () => void;
  const atraso = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  server.use(
    http.get('*/api/v1/contexto', async () => {
      if (falhou) await atraso;
      return HttpResponse.json(contextoExample('analista'));
    }),
    http.get('*/api/v1/solicitacoes/1042', () => HttpResponse.json(detalhe)),
    http.get('*/api/v1/analistas/ativos', () => HttpResponse.json(equipe)),
    http.post('*/api/v1/solicitacoes/1042/transferencias', () => {
      falhou = true;
      return HttpResponse.json(
        { codigo: 'CSRF_INVALIDO', mensagem: 'Sessão atualizada.' },
        { status: 403 },
      );
    }),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.click(
    await screen.findByRole('button', { name: 'Transferir' }),
  );
  const painel = await screen.findByRole('dialog');
  const escolha = within(painel).getByRole('combobox');
  await usuario.selectOptions(escolha, '10');
  await usuario.click(
    within(painel).getByRole('button', { name: 'Transferir' }),
  );
  expect(
    await within(painel).findByText('Por segurança, refaça a ação.'),
  ).toBeVisible();
  expect(escolha).toHaveValue('10');
  expect(
    within(painel).getByRole('button', { name: 'Transferir' }),
  ).toBeDisabled();
  await act(async () => {
    liberar();
    await atraso;
  });
  await waitFor(() =>
    expect(
      within(painel).getByRole('button', { name: 'Transferir' }),
    ).toBeEnabled(),
  );
});

it('W7 sucesso atrasado depois de sair não navega para a fila', async () => {
  let liberar!: () => void;
  let recebeu = false;
  const atraso = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () => HttpResponse.json(detalhe)),
    http.get('*/api/v1/analistas/ativos', () => HttpResponse.json(equipe)),
    http.post('*/api/v1/solicitacoes/1042/transferencias', async () => {
      recebeu = true;
      await atraso;
      return HttpResponse.json({ id: '1042', versao: 8, transferida: true });
    }),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/solicitacoes/1042' });
  render(app.element);
  await usuario.click(
    await screen.findByRole('button', { name: 'Transferir' }),
  );
  const painel = await screen.findByRole('dialog');
  await usuario.selectOptions(within(painel).getByRole('combobox'), '10');
  await usuario.click(
    within(painel).getByRole('button', { name: 'Transferir' }),
  );
  await waitFor(() => expect(recebeu).toBe(true));
  expect(app.queryClient.getQueryData(['solicitacao', '1042'])).toBeDefined();
  await act(() => app.router.navigate('/indicadores'));
  await act(async () => {
    liberar();
    await atraso;
  });
  await waitFor(() =>
    expect(
      app.queryClient.getQueryData(['solicitacao', '1042']),
    ).toBeUndefined(),
  );
  expect(app.router.state.location.pathname).toBe('/indicadores');
});

it('W5 destino inativo esconde lista antiga enquanto AP2 é relida', async () => {
  let leituras = 0;
  let liberar!: () => void;
  const atraso = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () => HttpResponse.json(detalhe)),
    http.get('*/api/v1/analistas/ativos', async () => {
      leituras++;
      if (leituras > 1) {
        await atraso;
        return HttpResponse.json({ itens: [{ id: '9', nome: 'Ana Exemplo' }] });
      }
      return HttpResponse.json(equipe);
    }),
    http.post('*/api/v1/solicitacoes/1042/transferencias', () =>
      HttpResponse.json(
        { codigo: 'DESTINO_INATIVO', mensagem: 'Escolha outra pessoa.' },
        { status: 422 },
      ),
    ),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.click(
    await screen.findByRole('button', { name: 'Transferir' }),
  );
  const painel = await screen.findByRole('dialog');
  await usuario.selectOptions(within(painel).getByRole('combobox'), '10');
  await usuario.click(
    within(painel).getByRole('button', { name: 'Transferir' }),
  );
  await waitFor(() => expect(leituras).toBeGreaterThanOrEqual(2));
  expect(
    within(painel).queryByRole('option', { name: 'Bruno Exemplo' }),
  ).not.toBeInTheDocument();
  await act(async () => {
    liberar();
    await atraso;
  });
  expect(
    await within(painel).findByText(/nenhum outro analista ativo/i),
  ).toBeVisible();
});

it('W8 pedido ausente para analista oferece retorno à fila', async () => {
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json(
        { codigo: 'NAO_ENCONTRADO', mensagem: 'Pedido não encontrado.' },
        { status: 404 },
      ),
    ),
  );
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  expect(await screen.findByText('Pedido não encontrado')).toBeVisible();
  expect(screen.getByRole('link', { name: /Voltar à fila/i })).toHaveAttribute(
    'href',
    '/fila',
  );
});

it('W8 responsável vê renda não conferida, menu atual e as ações de Solicitada', async () => {
  const responsavel = detalhe as Record<string, unknown>;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json({
        ...responsavel,
        status: 'SOLICITADA',
        relogio: { tempoAtivoMs: 0, ultimoIntervalo: null },
        conferencia: null,
        rendaComprovadaMascarada: null,
      }),
    ),
  );
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  expect(await screen.findByText('Ainda não conferida')).toBeVisible();
  expect(screen.getByRole('link', { name: 'Fila' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  expect(screen.getByRole('button', { name: 'Iniciar análise' })).toBeVisible();
  for (const nome of [
    /Pausar/i,
    /Retomar/i,
    /Salvar risco/i,
    /Registrar conferência/i,
  ])
    expect(
      screen.queryByRole('button', { name: nome }),
    ).not.toBeInTheDocument();
});

it.each([404, 500] as const)('R2 Transferir trata %i', async (status) => {
  let envios = 0;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () => HttpResponse.json(detalhe)),
    http.get('*/api/v1/analistas/ativos', () => HttpResponse.json(equipe)),
    http.post('*/api/v1/solicitacoes/1042/transferencias', () => {
      envios++;
      return HttpResponse.json(
        {
          codigo: status === 404 ? 'NAO_ENCONTRADO' : 'ERRO_INTERNO',
          mensagem: 'Falha fictícia.',
        },
        { status },
      );
    }),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.click(
    await screen.findByRole('button', { name: 'Transferir' }),
  );
  const painel = await screen.findByRole('dialog');
  const escolha = within(painel).getByRole('combobox');
  await usuario.selectOptions(escolha, '10');
  await usuario.click(
    within(painel).getByRole('button', { name: 'Transferir' }),
  );
  if (status === 404) {
    expect(await screen.findByText('Pedido não encontrado')).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  } else {
    expect(await within(painel).findByRole('alert')).toBeVisible();
    expect(escolha).toHaveValue('10');
  }
  expect(envios).toBe(1);
});

it('403 de revelação remove dados e resposta antiga atrasada não os restaura', async () => {
  let leituras = 0;
  let liberar!: () => void;
  const atraso = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', async () => {
      leituras++;
      if (leituras > 1) await atraso;
      return HttpResponse.json(detalhe);
    }),
    http.post('*/api/v1/solicitacoes/1042/revelacoes', () =>
      HttpResponse.json(negado, { status: 403 }),
    ),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/solicitacoes/1042' });
  render(app.element);
  const mostrar = await screen.findByRole('button', { name: 'Mostrar CPF' });
  act(() => {
    void app.queryClient.invalidateQueries({
      queryKey: ['solicitacao', '1042'],
    });
  });
  await waitFor(() => expect(leituras).toBe(2));
  await usuario.click(mostrar);
  expect(await screen.findByText('Sem acesso a este pedido')).toBeVisible();
  await act(async () => {
    liberar();
    await atraso;
  });
  expect(
    screen.queryByRole('button', { name: 'Mostrar CPF' }),
  ).not.toBeInTheDocument();
  expect(app.queryClient.getQueryData(['solicitacao', '1042'])).toBeUndefined();
});

it('W8 responsável pode transferir Aprovada com proposta vencida', async () => {
  const responsavel = detalhe as Record<string, unknown>;
  const exemploVencido = apiExample('S03', 200, 'vencidaAntesDaRotina')
    .body as { proposta: unknown };
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json({
        ...responsavel,
        status: 'APROVADA',
        proposta: exemploVencido.proposta,
      }),
    ),
  );
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  expect(
    await screen.findByRole('button', { name: 'Transferir' }),
  ).toBeEnabled();
});

it.each(['conflito', 'sem confirmação'] as const)(
  'Transferir %s fecha o painel e relê o pedido',
  async (modo) => {
    let leituras = 0;
    let envios = 0;
    const responsavel = detalhe as Record<string, unknown>;
    server.use(
      mockContexto('analista'),
      http.get('*/api/v1/solicitacoes/1042', () => {
        leituras++;
        return HttpResponse.json({
          ...responsavel,
          versao: leituras > 1 ? 8 : 7,
        });
      }),
      http.get('*/api/v1/analistas/ativos', () => HttpResponse.json(equipe)),
      http.post('*/api/v1/solicitacoes/1042/transferencias', () => {
        envios++;
        return modo === 'conflito'
          ? HttpResponse.json(
              { codigo: 'VERSAO_DESATUALIZADA', mensagem: 'Pedido mudou.' },
              { status: 409 },
            )
          : HttpResponse.error();
      }),
    );
    const usuario = userEvent.setup();
    render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
    await usuario.click(
      await screen.findByRole('button', { name: 'Transferir' }),
    );
    const painel = await screen.findByRole('dialog');
    await usuario.selectOptions(within(painel).getByRole('combobox'), '10');
    await usuario.click(
      within(painel).getByRole('button', { name: 'Transferir' }),
    );
    await waitFor(() => expect(leituras).toBeGreaterThanOrEqual(2));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(
      await screen.findByText(
        modo === 'conflito'
          ? /O pedido mudou/
          : /Não foi possível confirmar a transferência/,
      ),
    ).toBeVisible();
    expect(envios).toBe(1);
  },
);

it('W8 valor revelado de um pedido não aparece ao navegar para outro', async () => {
  const responsavel = detalhe as Record<string, unknown>;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/:id', ({ params }) =>
      HttpResponse.json({ ...responsavel, id: params.id }),
    ),
    http.post('*/api/v1/solicitacoes/1042/revelacoes', () =>
      HttpResponse.json(apiExample('S26', 200, 'CPF').body),
    ),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/solicitacoes/1042' });
  render(app.element);
  await usuario.click(
    await screen.findByRole('button', { name: 'Mostrar CPF' }),
  );
  expect(await screen.findByText('123.456.789-09')).toBeVisible();
  app.queryClient.setQueryData(['solicitacao', '1043'], {
    ...responsavel,
    id: '1043',
  });
  await act(() => app.router.navigate('/solicitacoes/1043'));
  expect(
    await screen.findByRole('heading', { name: 'Solicitação #1043' }),
  ).toBeVisible();
  expect(screen.queryByText('123.456.789-09')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Mostrar CPF' })).toBeVisible();
});
