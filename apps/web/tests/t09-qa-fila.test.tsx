import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { apiExample } from './msw/examples';
import { createMockServer, mockContexto } from './msw/server';

const server = createMockServer();
const exemplo = apiExample('S04', 200).body as {
  itens: Array<Record<string, unknown>>;
  pagina: number;
  tamanho: number;
  total: number;
};

function iniciar() {
  const base = exemplo.itens[0]!;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', () =>
      HttpResponse.json({
        ...exemplo,
        itens: [
          { ...base, id: '1042', status: 'SOLICITADA', responsavel: null },
          {
            ...base,
            id: '1043',
            status: 'SOLICITADA',
            responsavel: { id: '999', nome: 'Outro analista' },
          },
        ],
        total: 2,
      }),
    ),
    http.get('*/api/v1/analistas/ativos', () =>
      HttpResponse.json(apiExample('AP2', 200).body),
    ),
  );
  return render(createApp({ initialEntry: '/fila' }).element);
}

it('oferece Assumir e Atribuir ao livre, sem abrir o pedido de outro analista', async () => {
  iniciar();
  expect(
    await screen.findAllByRole('button', { name: 'Assumir' }),
  ).not.toHaveLength(0);
  expect(screen.getAllByRole('button', { name: 'Atribuir' })).not.toHaveLength(
    0,
  );
  expect(screen.queryByRole('link', { name: /1043/ })).not.toBeInTheDocument();
  expect(
    screen.queryByRole('link', { name: 'Abrir', hidden: true }),
  ).not.toBeInTheDocument();
});

it('painel de atribuição prende o foco e Esc devolve ao controle de origem', async () => {
  iniciar();
  const usuario = userEvent.setup();
  const origem = (
    await screen.findAllByRole('button', { name: 'Atribuir' })
  )[0]!;
  await usuario.click(origem);
  const dialogo = await screen.findByRole('dialog');
  expect(within(dialogo).getByRole('heading')).toBeVisible();
  expect(dialogo).toContainElement(document.activeElement as HTMLElement);
  await usuario.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(origem).toHaveFocus();
});

it('R1 atualizar conserva filtros e página, mantém lista e bloqueia durante a releitura', async () => {
  const usuario = userEvent.setup();
  const consultas: string[] = [];
  let liberar!: () => void;
  const aguardando = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  const base = exemplo.itens[0]!;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', async ({ request }) => {
      consultas.push(new URL(request.url).search);
      if (consultas.length > 1) await aguardando;
      return HttpResponse.json({
        ...exemplo,
        itens: [{ ...base, status: 'SOLICITADA', responsavel: null }],
        pagina: 2,
        tamanho: 20,
        total: 21,
      });
    }),
  );
  render(
    createApp({ initialEntry: '/fila?status=SOLICITADA&pagina=2' }).element,
  );
  const atualizar = await screen.findByRole('button', { name: 'Atualizar' });
  await usuario.click(atualizar);
  expect(
    await screen.findByRole('button', { name: 'Atualizando…' }),
  ).toBeDisabled();
  expect(
    screen.getAllByRole('button', { name: 'Assumir' }).length,
  ).toBeGreaterThan(0);
  await waitFor(() => expect(consultas).toHaveLength(2));
  expect(consultas[1]).toEqual(consultas[0]);
  liberar();
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Atualizar' })).toBeEnabled(),
  );
});

it('R3 remove filtro inválido com replace e voltar sai da fila', async () => {
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', () => HttpResponse.json(exemplo)),
  );
  const app = createApp({ initialEntry: '/indicadores' });
  render(app.element);
  await act(() => app.router.navigate('/fila?status=XPTO&risco=MEDIO'));
  await waitFor(() =>
    expect(app.router.state.location.search).toBe('?risco=MEDIO'),
  );
  await act(() => app.router.navigate(-1));
  expect(app.router.state.location.pathname).toBe('/indicadores');
});

it.each([
  [500, 'ERRO_INTERNO'],
  [503, 'SERVICO_INDISPONIVEL'],
  [422, 'DESTINO_INATIVO'],
] as const)(
  'R2 Assumir %i %s relê a fila sem repetir a escrita',
  async (status, codigo) => {
    let leituras = 0;
    let escritas = 0;
    const mensagem = 'Mensagem fictícia da API.';
    const base = exemplo.itens[0]!;
    server.use(
      mockContexto('analista'),
      http.get('*/api/v1/solicitacoes', () => {
        leituras++;
        return HttpResponse.json({
          ...exemplo,
          itens: [{ ...base, status: 'SOLICITADA', responsavel: null }],
          total: 1,
        });
      }),
      http.post('*/api/v1/solicitacoes/:id/atribuicoes', () => {
        escritas++;
        return HttpResponse.json({ codigo, mensagem }, { status });
      }),
    );
    const usuario = userEvent.setup();
    render(createApp({ initialEntry: '/fila' }).element);
    await usuario.click(
      (await screen.findAllByRole('button', { name: 'Assumir' }))[0]!,
    );
    await waitFor(() => expect(leituras).toBeGreaterThanOrEqual(2));
    expect(escritas).toBe(1);
    if (codigo === 'DESTINO_INATIVO')
      expect(await screen.findByText(mensagem)).toBeVisible();
    else expect(await screen.findByRole('alert')).toBeVisible();
  },
);

it('W6 volta de Consignado a Todas e retira modalidade do endereço', async () => {
  const usuario = userEvent.setup();
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', () => HttpResponse.json(exemplo)),
  );
  const app = createApp({ initialEntry: '/fila' });
  render(app.element);
  const modalidade = await screen.findByLabelText('Modalidade');
  await usuario.selectOptions(modalidade, 'CONSIGNADO');
  await usuario.selectOptions(
    modalidade,
    within(modalidade).getByRole('option', { name: 'Todas' }),
  );
  await usuario.click(
    within(modalidade.closest('form')!).getByRole('button', {
      name: /^Filtrar$/,
    }),
  );
  await waitFor(() =>
    expect(
      new URLSearchParams(app.router.state.location.search).has('modalidade'),
    ).toBe(false),
  );
});

it.each(['404', 'rede', '500'] as const)(
  'R2 Atribuir trata %s sem reenviar',
  async (falha) => {
    let leituras = 0;
    let envios = 0;
    const base = exemplo.itens[0]!;
    server.use(
      mockContexto('analista'),
      http.get('*/api/v1/solicitacoes', () => {
        leituras++;
        return HttpResponse.json({
          ...exemplo,
          itens: [{ ...base, status: 'SOLICITADA', responsavel: null }],
          total: 1,
        });
      }),
      http.get('*/api/v1/analistas/ativos', () =>
        HttpResponse.json(apiExample('AP2', 200, 'equipe').body),
      ),
      http.post('*/api/v1/solicitacoes/:id/atribuicoes', () => {
        envios++;
        if (falha === 'rede') return HttpResponse.error();
        const status = Number(falha);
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
    render(createApp({ initialEntry: '/fila' }).element);
    await usuario.click(
      (await screen.findAllByRole('button', { name: 'Atribuir' }))[0]!,
    );
    const painel = await screen.findByRole('dialog');
    const escolha = within(painel).getByRole('combobox');
    await usuario.selectOptions(escolha, '10');
    await usuario.click(
      within(painel).getByRole('button', { name: 'Atribuir' }),
    );
    if (falha === '500') {
      expect(await within(painel).findByRole('alert')).toBeVisible();
      expect(escolha).toHaveValue('10');
    } else {
      await waitFor(() =>
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
      );
      await waitFor(() => expect(leituras).toBeGreaterThanOrEqual(2));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        falha === 'rede'
          ? 'Não foi possível confirmar a atribuição.'
          : 'Pedido não encontrado.',
      );
    }
    expect(envios).toBe(1);
  },
);

it('Atribuir envia a versão vista ao abrir mesmo após releitura da fila', async () => {
  let versao = 1;
  let corpo: unknown;
  const base = exemplo.itens[0]!;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', () =>
      HttpResponse.json({
        ...exemplo,
        itens: [{ ...base, versao, status: 'SOLICITADA', responsavel: null }],
        total: 1,
      }),
    ),
    http.get('*/api/v1/analistas/ativos', () =>
      HttpResponse.json(apiExample('AP2', 200, 'equipe').body),
    ),
    http.post('*/api/v1/solicitacoes/:id/atribuicoes', async ({ request }) => {
      corpo = await request.json();
      return HttpResponse.json(
        { codigo: 'VERSAO_DESATUALIZADA', mensagem: 'Pedido mudou.' },
        { status: 409 },
      );
    }),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/fila' });
  render(app.element);
  await usuario.click(
    (await screen.findAllByRole('button', { name: 'Atribuir' }))[0]!,
  );
  const painel = await screen.findByRole('dialog');
  await usuario.selectOptions(within(painel).getByRole('combobox'), '10');
  versao = 2;
  await act(() => app.queryClient.invalidateQueries({ queryKey: ['fila'] }));
  await usuario.click(within(painel).getByRole('button', { name: 'Atribuir' }));
  await waitFor(() => expect(corpo).toEqual({ versao: 1, analistaId: '10' }));
});

it('Assumir mantém a linha sem alterações e bloqueia escritas até resposta', async () => {
  let liberar!: () => void;
  let chamadas = 0;
  const aguardando = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  const base = exemplo.itens[0]!;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', () =>
      HttpResponse.json({
        ...exemplo,
        itens: [{ ...base, status: 'SOLICITADA', responsavel: null }],
        total: 1,
      }),
    ),
    http.post('*/api/v1/solicitacoes/:id/atribuicoes', async () => {
      chamadas++;
      await aguardando;
      return HttpResponse.json(
        { codigo: 'RESPONSAVEL_DEFINIDO', mensagem: 'Já atribuído.' },
        { status: 409 },
      );
    }),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/fila' }).element);
  await usuario.click(
    (await screen.findAllByRole('button', { name: 'Assumir' }))[0]!,
  );
  await waitFor(() => expect(chamadas).toBe(1));
  expect(
    screen
      .getAllByRole('button', { name: 'Assumindo…' })
      .every((b) => b.hasAttribute('disabled')),
  ).toBe(true);
  expect(
    screen
      .getAllByRole('button', { name: 'Atribuir' })
      .every((b) => b.hasAttribute('disabled')),
  ).toBe(true);
  expect(screen.queryByRole('link', { name: 'Abrir' })).not.toBeInTheDocument();
  await act(async () => {
    liberar();
    await aguardando;
  });
  expect(
    await screen.findByText('Este pedido já foi atribuído.'),
  ).toBeVisible();
});

it('W7 S05 termina depois de sair, invalida fila e não navega', async () => {
  let liberar!: () => void;
  let recebeu = false;
  const atrasada = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  const base = exemplo.itens[0]!;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', () =>
      HttpResponse.json({
        ...exemplo,
        itens: [
          { ...base, status: 'SOLICITADA', versao: 1, responsavel: null },
        ],
        total: 1,
      }),
    ),
    http.post('*/api/v1/solicitacoes/:id/atribuicoes', async () => {
      recebeu = true;
      await atrasada;
      return HttpResponse.json({
        id: base.id,
        versao: 2,
        status: 'SOLICITADA',
        responsavel: { id: '9', nome: 'Ana Exemplo' },
      });
    }),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/fila' });
  render(app.element);
  await usuario.click(
    (await screen.findAllByRole('button', { name: 'Assumir' }))[0]!,
  );
  await waitFor(() => expect(recebeu).toBe(true));
  await act(() => app.router.navigate('/indicadores'));
  await act(async () => {
    liberar();
    await atrasada;
  });
  await waitFor(() =>
    expect(
      app.queryClient
        .getQueryCache()
        .findAll({ queryKey: ['fila'] })
        .some((q) => q.state.isInvalidated),
    ).toBe(true),
  );
  expect(app.router.state.location.pathname).toBe('/indicadores');
});

it('identifica responsável pelo id mesmo quando nomes são iguais', async () => {
  const base = exemplo.itens[0]!;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', () =>
      HttpResponse.json({
        ...exemplo,
        itens: [
          {
            ...base,
            id: '1001',
            status: 'SOLICITADA',
            responsavel: { id: '9', nome: 'Ana Exemplo' },
          },
          {
            ...base,
            id: '1002',
            status: 'SOLICITADA',
            responsavel: { id: '10', nome: 'Ana Exemplo' },
          },
        ],
        total: 2,
      }),
    ),
  );
  render(createApp({ initialEntry: '/fila' }).element);
  const linhas = await screen.findAllByRole('row');
  const minha = linhas.find((linha) => linha.textContent?.includes('1001'))!;
  const outra = linhas.find((linha) => linha.textContent?.includes('1002'))!;
  expect(within(minha).getByRole('link', { name: 'Abrir' })).toHaveAttribute(
    'href',
    '/solicitacoes/1001',
  );
  expect(within(minha).getByText('Você')).toBeVisible();
  expect(within(outra).getByText('Ana Exemplo')).toBeVisible();
  expect(within(outra).queryByRole('link')).not.toBeInTheDocument();
  expect(within(outra).queryByRole('button')).not.toBeInTheDocument();
});

it('FAIXA_INVALIDA da API marca os dois valores no formulário', async () => {
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', () =>
      HttpResponse.json(
        {
          codigo: 'FAIXA_INVALIDA',
          mensagem: 'O valor mínimo não pode superar o máximo.',
        },
        { status: 422 },
      ),
    ),
  );
  render(
    createApp({
      initialEntry: '/fila?valorMinCentavos=100&valorMaxCentavos=200',
    }).element,
  );
  const minimo = await screen.findByLabelText('Valor mínimo');
  const maximo = screen.getByLabelText('Valor máximo');
  await waitFor(() => {
    expect(minimo).toHaveAttribute('aria-invalid', 'true');
    expect(maximo).toHaveAttribute('aria-invalid', 'true');
  });
});

it('W6 link Fila limpa filtros ativos e o formulário', async () => {
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes', () => HttpResponse.json(exemplo)),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/fila?modalidade=CONSIGNADO' });
  render(app.element);
  expect(await screen.findByLabelText('Modalidade')).toHaveValue('CONSIGNADO');
  await usuario.click(screen.getByRole('link', { name: 'Fila' }));
  await waitFor(() => expect(app.router.state.location.search).toBe(''));
  expect(screen.getByLabelText('Modalidade')).toHaveValue('todos');
});

it('painel permite repetir AP2 após falha sem perder a ação', async () => {
  let tentativas = 0;
  iniciar();
  server.use(
    http.get('*/api/v1/analistas/ativos', () =>
      ++tentativas === 1
        ? HttpResponse.json(
            {
              codigo: 'SERVICO_INDISPONIVEL',
              mensagem: 'Serviço indisponível.',
            },
            { status: 503 },
          )
        : HttpResponse.json(apiExample('AP2', 200, 'equipe').body),
    ),
  );
  const usuario = userEvent.setup();
  await usuario.click(
    (await screen.findAllByRole('button', { name: 'Atribuir' }))[0]!,
  );
  const painel = await screen.findByRole('dialog');
  await usuario.click(
    await within(painel).findByRole('button', { name: 'Tentar de novo' }),
  );
  expect(await within(painel).findByRole('combobox')).toBeVisible();
  expect(tentativas).toBe(2);
});

it('painel distingue analistas homônimos e identifica a própria conta', async () => {
  iniciar();
  server.use(
    http.get('*/api/v1/analistas/ativos', () =>
      HttpResponse.json({
        itens: [
          { id: '9', nome: 'Ana Exemplo' },
          { id: '10', nome: 'Bruno Exemplo' },
          { id: '11', nome: 'Bruno Exemplo' },
        ],
      }),
    ),
  );
  const usuario = userEvent.setup();
  await usuario.click(
    (await screen.findAllByRole('button', { name: 'Atribuir' }))[0]!,
  );
  const painel = await screen.findByRole('dialog');
  const selecao = await within(painel).findByRole('combobox');
  expect(
    within(selecao).getByRole('option', { name: 'Ana Exemplo (você)' }),
  ).toBeInTheDocument();
  expect(
    within(selecao).getByRole('option', { name: 'Bruno Exemplo (10)' }),
  ).toBeInTheDocument();
  expect(
    within(selecao).getByRole('option', { name: 'Bruno Exemplo (11)' }),
  ).toBeInTheDocument();
});
