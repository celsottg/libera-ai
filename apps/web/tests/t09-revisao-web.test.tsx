import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { queryKeys } from '../src/shared/api/keys';
import { apiExample, contextoExample } from './msw/examples';
import { createMockServer, mockContexto } from './msw/server';

const server = createMockServer();
const detalhe = apiExample('S03', 200, 'responsavel').body as object;
const equipe = apiExample('AP2', 200, 'equipe').body;
const fila = apiExample('S04', 200).body as {
  itens: Record<string, unknown>[];
};
const livre = {
  ...fila,
  itens: [
    {
      ...fila.itens[0],
      id: '1042',
      status: 'SOLICITADA',
      versao: 1,
      responsavel: null,
    },
  ],
  total: 1,
};
const negado = { codigo: 'ACESSO_NEGADO', mensagem: 'Acesso negado.' };
const csrf = { codigo: 'CSRF_INVALIDO', mensagem: 'Sessão atualizada.' };

function trava() {
  let liberar!: () => void;
  const espera = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  return { liberar, espera };
}
async function escolherETransferir(
  usuario: ReturnType<typeof userEvent.setup>,
) {
  await usuario.click(
    await screen.findByRole('button', { name: 'Transferir' }),
  );
  const painel = await screen.findByRole('dialog');
  await usuario.selectOptions(
    await within(painel).findByRole('combobox'),
    '10',
  );
  await usuario.click(
    within(painel).getByRole('button', { name: 'Transferir' }),
  );
}

it('DW1 403 de S26 mostra Sem acesso mesmo depois de clicar na aba atual', async () => {
  const { liberar, espera } = trava();
  let chegou = false;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () => HttpResponse.json(detalhe)),
    http.post('*/api/v1/solicitacoes/1042/revelacoes', async () => {
      chegou = true;
      await espera;
      return HttpResponse.json(negado, { status: 403 });
    }),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.click(
    await screen.findByRole('button', { name: 'Mostrar CPF' }),
  );
  await waitFor(() => expect(chegou).toBe(true));
  await usuario.click(screen.getByRole('link', { name: 'Análise' }));
  await act(async () => {
    liberar();
    await espera;
  });
  expect(
    await screen.findByRole('heading', { name: 'Sem acesso a este pedido' }),
  ).toBeVisible();
});

it('DW2 403 da releitura de S03 tira os dados mesmo depois de clicar na aba atual', async () => {
  const { liberar, espera } = trava();
  let leituras = 0;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', async () => {
      if (++leituras === 1) return HttpResponse.json(detalhe);
      await espera;
      return HttpResponse.json(negado, { status: 403 });
    }),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/solicitacoes/1042' });
  render(app.element);
  await screen.findByRole('heading', { name: 'Solicitação #1042' });
  act(
    () =>
      void app.queryClient.invalidateQueries({
        queryKey: ['solicitacao', '1042'],
      }),
  );
  await waitFor(() => expect(leituras).toBe(2));
  await usuario.click(screen.getByRole('link', { name: 'Análise' }));
  await act(async () => {
    liberar();
    await espera;
  });
  expect(
    await screen.findByRole('heading', { name: 'Sem acesso a este pedido' }),
  ).toBeVisible();
  expect(screen.queryByText(/Luísa Exemplo/)).not.toBeInTheDocument();
});

it('DW3 CSRF de Assumir renova a sessão mesmo depois de filtrar a fila', async () => {
  const { liberar, espera } = trava();
  let contextos = 0,
    chegou = false;
  server.use(
    http.get('*/api/v1/contexto', () => {
      contextos++;
      return HttpResponse.json(contextoExample('analista'));
    }),
    http.get('*/api/v1/solicitacoes', () => HttpResponse.json(livre)),
    http.post('*/api/v1/solicitacoes/1042/atribuicoes', async () => {
      chegou = true;
      await espera;
      return HttpResponse.json(csrf, { status: 403 });
    }),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/fila' }).element);
  await usuario.click(
    (await screen.findAllByRole('button', { name: 'Assumir' }))[0]!,
  );
  await waitFor(() => expect(chegou).toBe(true));
  await usuario.selectOptions(screen.getByLabelText('Status'), 'SOLICITADA');
  await usuario.click(
    document.querySelector<HTMLButtonElement>('form button[type=submit]')!,
  );
  const antes = contextos;
  await act(async () => {
    liberar();
    await espera;
  });
  await waitFor(() => expect(contextos).toBeGreaterThan(antes));
});

it('DW4 Sair com CSRF depois de mudar de tela avisa que não saiu', async () => {
  const { liberar, espera } = trava();
  let chegou = false;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', () => HttpResponse.json(livre)),
    http.delete('*/api/v1/sessao', async () => {
      chegou = true;
      await espera;
      return HttpResponse.json(csrf, { status: 403 });
    }),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/indicadores' });
  render(app.element);
  await usuario.click(
    (await screen.findAllByRole('button', { name: 'Sair' }))[0]!,
  );
  await waitFor(() => expect(chegou).toBe(true));
  await act(() => app.router.navigate('/fila'));
  await act(async () => {
    liberar();
    await espera;
  });
  expect(await screen.findByRole('alert')).toBeVisible();
});

it.each(['rede', '502'])(
  'DW5 S06 sem confirmação (%s) depois de sair descarta o pedido e relê a fila',
  async (tipo) => {
    const { liberar, espera } = trava();
    let chegou = false;
    server.use(
      mockContexto('analista'),
      http.get('*/api/v1/solicitacoes/1042', () => HttpResponse.json(detalhe)),
      http.get('*/api/v1/analistas/ativos', () => HttpResponse.json(equipe)),
      http.get('*/api/v1/solicitacoes', () => HttpResponse.json(livre)),
      http.post('*/api/v1/solicitacoes/1042/transferencias', async () => {
        chegou = true;
        await espera;
        return tipo === 'rede'
          ? HttpResponse.error()
          : new HttpResponse('x', { status: 502 });
      }),
    );
    const usuario = userEvent.setup();
    const app = createApp({ initialEntry: '/solicitacoes/1042' });
    render(app.element);
    await escolherETransferir(usuario);
    await waitFor(() => expect(chegou).toBe(true));
    const filaCache = queryKeys.fila({ pagina: 1 });
    app.queryClient.setQueryData(filaCache, livre);
    await act(() => app.router.navigate('/indicadores'));
    await act(async () => {
      liberar();
      await espera;
    });
    await waitFor(() =>
      expect(
        app.queryClient.getQueryData(['solicitacao', '1042']),
      ).toBeUndefined(),
    );
    expect(app.queryClient.getQueryState(filaCache)?.isInvalidated).toBe(true);
  },
);

it('DW6 aviso de uma ação não acompanha a pessoa para outra página da fila', async () => {
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', ({ request }) =>
      HttpResponse.json({
        ...livre,
        total: 30,
        pagina: Number(new URL(request.url).searchParams.get('pagina')),
      }),
    ),
    http.post('*/api/v1/solicitacoes/1042/atribuicoes', () =>
      HttpResponse.json(
        { codigo: 'RESPONSAVEL_DEFINIDO', mensagem: 'x' },
        { status: 409 },
      ),
    ),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/fila' }).element);
  await usuario.click(
    (await screen.findAllByRole('button', { name: 'Assumir' }))[0]!,
  );
  await screen.findByText('Este pedido já foi atribuído.');
  await usuario.click(await screen.findByRole('link', { name: /Próxima/ }));
  await screen.findByText(/Página 2/);
  expect(
    screen.queryByText('Este pedido já foi atribuído.'),
  ).not.toBeInTheDocument();
});

it('DW7 Filtrar move o foco para o título persistente da fila', async () => {
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', () => HttpResponse.json(livre)),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/fila' });
  render(app.element);
  await usuario.selectOptions(
    await screen.findByLabelText('Status'),
    'SOLICITADA',
  );
  await usuario.click(
    document.querySelector<HTMLButtonElement>('form button[type=submit]')!,
  );
  await waitFor(() =>
    expect(app.router.state.location.search).toBe('?status=SOLICITADA'),
  );
  expect(screen.getByRole('heading', { name: 'Fila da equipe' })).toHaveFocus();
});

it.each([200, 502])(
  'DW8 S06 com %i que chega depois de voltar ao pedido refaz a leitura',
  async (status) => {
    const { espera, liberar } = trava();
    let chegou = false;
    let transferiu = false;
    server.use(
      mockContexto('analista'),
      http.get('*/api/v1/solicitacoes/1042', () =>
        transferiu
          ? HttpResponse.json(negado, { status: 403 })
          : HttpResponse.json(detalhe),
      ),
      http.get('*/api/v1/solicitacoes', () => HttpResponse.json(fila)),
      http.get('*/api/v1/analistas/ativos', () => HttpResponse.json(equipe)),
      http.post('*/api/v1/solicitacoes/1042/transferencias', async () => {
        chegou = true;
        await espera;
        transferiu = true;
        return status === 200
          ? HttpResponse.json({ id: '1042', versao: 8, transferida: true })
          : new HttpResponse('x', { status });
      }),
    );
    const usuario = userEvent.setup();
    const app = createApp({ initialEntry: '/solicitacoes/1042' });
    render(app.element);
    await escolherETransferir(usuario);
    await waitFor(() => expect(chegou).toBe(true));
    await act(() => app.router.navigate('/fila'));
    await act(() => app.router.navigate('/solicitacoes/1042'));
    await screen.findByRole('heading', { name: 'Solicitação #1042' });
    await act(async () => {
      liberar();
      await espera;
    });
    expect(
      await screen.findByRole(
        'heading',
        { name: 'Sem acesso a este pedido' },
        { timeout: 2500 },
      ),
    ).toBeVisible();
    expect(screen.queryByText(/Luísa Exemplo/)).not.toBeInTheDocument();
  },
);

it('CSRF em Assumir move o foco ao título da fila', async () => {
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', () => HttpResponse.json(livre)),
    http.post('*/api/v1/solicitacoes/1042/atribuicoes', () =>
      HttpResponse.json(csrf, { status: 403 }),
    ),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/fila' }).element);
  const [assumir] = await screen.findAllByRole('button', { name: 'Assumir' });
  await usuario.click(assumir!);
  await screen.findByText('Por segurança, refaça a ação.');
  expect(screen.getByRole('heading', { name: 'Fila da equipe' })).toHaveFocus();
});

const titulo = () =>
  screen.getByRole('heading', { name: 'Fila da equipe', level: 1 });

function abrir(falhar: () => boolean = () => false) {
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', ({ request }) =>
      falhar()
        ? HttpResponse.json(
            { codigo: 'ERRO_INTERNO', mensagem: 'x' },
            { status: 500 },
          )
        : HttpResponse.json({
            ...fila,
            pagina: Number(
              new URL(request.url).searchParams.get('pagina') ?? 1,
            ),
            total: 30,
          }),
    ),
  );
  const app = createApp({ initialEntry: '/fila' });
  render(app.element);
  return { app, usuario: userEvent.setup() };
}

it('DW9 Atualizar mantém o foco na tela', async () => {
  const { usuario } = abrir();
  await screen.findByRole('table');
  await usuario.click(screen.getByRole('button', { name: 'Atualizar' }));
  await waitFor(() => expect(titulo()).toHaveFocus());
});

it('DW9 mudar de página e voltar pelo navegador levam o foco ao título', async () => {
  const { app, usuario } = abrir();
  await usuario.click(await screen.findByRole('link', { name: 'Próxima' }));
  await screen.findByText('Página 2 de 2');
  expect(titulo()).toHaveFocus();
  screen.getByRole('button', { name: 'Atualizar' }).focus();
  await act(() => app.router.navigate(-1));
  await screen.findByText('Página 1 de 2');
  expect(titulo()).toHaveFocus();
});

it('DW9 Tentar de novo mantém o foco na tela', async () => {
  let falha = true;
  const { usuario } = abrir(() => falha);
  const tentar = await screen.findByRole(
    'button',
    { name: 'Tentar de novo' },
    { timeout: 9000 },
  );
  falha = false;
  await usuario.click(tentar);
  await screen.findByRole('table');
  expect(titulo()).toHaveFocus();
}, 15000);

it('usa Abrir primário nos pedidos em aberto e secundário nos encerrados', async () => {
  const pedidos = [
    { id: '1047', status: 'SOLICITADA', variante: 'primary' },
    { id: '1046', status: 'EM_ANALISE', variante: 'primary' },
    { id: '1045', status: 'PENDENTE_DOCUMENTACAO', variante: 'primary' },
    { id: '1044', status: 'APROVADA', variante: 'primary' },
    { id: '1043', status: 'REPROVADA', variante: 'secondary' },
    { id: '1042', status: 'CONTRATADA', variante: 'secondary' },
    { id: '1041', status: 'CANCELADA', variante: 'secondary' },
  ];
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', () =>
      HttpResponse.json({
        ...fila,
        itens: pedidos.map(({ id, status }) => ({
          ...fila.itens[0],
          id,
          status,
          responsavel: { id: '9', nome: 'Ana Exemplo' },
        })),
        total: pedidos.length,
      }),
    ),
  );
  render(createApp({ initialEntry: '/fila' }).element);

  const links = await screen.findAllByText('Abrir', { selector: 'a' });
  for (const { id, variante } of pedidos) {
    const abrir = links.filter(
      (link) => link.getAttribute('href') === `/solicitacoes/${id}`,
    );
    expect(abrir.map((link) => link.closest('tr, article')?.tagName)).toEqual([
      'TR',
      'ARTICLE',
    ]);
    for (const link of abrir) expect(link).toHaveClass(`botao-${variante}`);
  }
});
