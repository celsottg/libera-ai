import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { apiExample } from './msw/examples';
import { createMockServer, mockContexto } from './msw/server';

const server = createMockServer();
type Corpo = Record<string, unknown>;
const detalhe = apiExample('S03', 200, 'responsavel').body as Corpo;
const fila = apiExample('S04', 200).body as { itens: Corpo[] };
const equipe = apiExample('AP2', 200, 'equipe').body as Corpo;
const ana = { id: '9', nome: 'Ana Exemplo' };
const bruno = { id: '10', nome: 'Bruno Exemplo' };
const item = (id: string, dados: Corpo = {}) => ({
  ...fila.itens[0],
  id,
  status: 'SOLICITADA',
  versao: 1,
  risco: null,
  alertaInicial: false,
  responsavel: null,
  ...dados,
});
const pagina = (itens: Corpo[], dados: Corpo = {}) => ({
  itens,
  pagina: 1,
  tamanho: 20,
  total: itens.length,
  ...dados,
});
const erro = (status: number, codigo: string) =>
  HttpResponse.json({ codigo, mensagem: 'Mensagem da API.' }, { status });

function abrirFila(lista: Corpo | ((url: URL) => Corpo), entrada = '/fila') {
  const buscas: string[] = [];
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/analistas/ativos', () => HttpResponse.json(equipe)),
    http.get('*/api/v1/solicitacoes', ({ request }) => {
      const url = new URL(request.url);
      buscas.push(url.search);
      return HttpResponse.json(
        typeof lista === 'function' ? lista(url) : lista,
      );
    }),
  );
  const app = createApp({ initialEntry: entrada });
  render(app.element);
  return { app, buscas, usuario: userEvent.setup() };
}
function abrirPedido(
  dados: Corpo | (() => Response),
  entrada = '/solicitacoes/1042',
) {
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/analistas/ativos', () => HttpResponse.json(equipe)),
    http.get('*/api/v1/solicitacoes', () =>
      HttpResponse.json(pagina([item('1')])),
    ),
    http.get('*/api/v1/solicitacoes/1042', () =>
      typeof dados === 'function'
        ? dados()
        : HttpResponse.json({ ...detalhe, ...dados }),
    ),
  );
  const app = createApp({ initialEntry: entrada });
  render(app.element);
  return { app, usuario: userEvent.setup() };
}
const gravar = (
  rota: 'atribuicoes' | 'transferencias',
  responder: (corpo: unknown) => Response | Promise<Response>,
) =>
  server.use(
    http.post(`*/api/v1/solicitacoes/1042/${rota}`, async ({ request }) =>
      responder(await request.json()),
    ),
  );
async function confirmar(
  usuario: ReturnType<typeof userEvent.setup>,
  acao: 'Atribuir' | 'Transferir',
) {
  await usuario.click(
    (await screen.findAllByRole('button', { name: acao }))[0]!,
  );
  const painel = await screen.findByRole('dialog');
  await usuario.selectOptions(
    await within(painel).findByRole('combobox'),
    '10',
  );
  await usuario.click(within(painel).getByRole('button', { name: acao }));
  return painel;
}
const enviar = () =>
  document.querySelector<HTMLButtonElement>('form button[type=submit]')!;

it('LW1 cada linha mostra risco, alerta, responsável e só as ações que cabem', async () => {
  abrirFila(
    pagina([
      item('1', { alertaInicial: true }),
      item('2', { status: 'CANCELADA' }),
      item('3', { status: 'EM_ANALISE', risco: 'ALTO', responsavel: ana }),
      item('4', { responsavel: bruno, risco: 'BAIXO' }),
    ]),
  );
  const tabela = await screen.findByRole('table');
  const linhas = within(tabela)
    .getAllByRole<HTMLTableRowElement>('row')
    .slice(1);
  const acoes = (linha: HTMLElement) =>
    [...linha.querySelectorAll('button, a')].map((e) => e.textContent);
  expect(linhas.map(acoes)).toEqual([
    ['Assumir', 'Atribuir'],
    [],
    ['Abrir'],
    [],
  ]);
  expect(
    linhas.map(
      (linha) => within(linha).queryByText('Alerta de renda') !== null,
    ),
  ).toEqual([true, false, false, false]);
  expect(linhas.map((linha) => linha.cells[6]!.textContent)).toEqual([
    'Sem classificação',
    'Sem classificação',
    'Risco alto',
    'Risco baixo',
  ]);
  expect(linhas[1]!.cells[7]).toHaveTextContent(/^Sem responsável$/);
  expect(linhas[3]!.cells[7]).toHaveTextContent(/^Bruno Exemplo$/);
  expect(
    within(linhas[2]!).getByRole('link', { name: 'Abrir' }),
  ).toHaveAttribute('href', '/solicitacoes/3');
});

it('LW2 paginação e volta à primeira página preservam os filtros', async () => {
  const { app, usuario, buscas } = abrirFila(
    (url) =>
      pagina(url.searchParams.get('pagina') === '9' ? [] : [item('1')], {
        pagina: Number(url.searchParams.get('pagina')),
        total: 50,
      }),
    '/fila?status=SOLICITADA&risco=ALTO&pagina=9',
  );
  expect(await screen.findByText('Página sem solicitações')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Filtrar (2)' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await usuario.click(screen.getByRole('button', { name: 'Filtrar (2)' }));
  expect(screen.getByRole('button', { name: 'Filtrar (2)' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await usuario.click(
    screen.getByRole('link', { name: 'Voltar à primeira página' }),
  );
  await usuario.click(await screen.findByRole('link', { name: 'Próxima' }));
  await waitFor(() =>
    expect(app.router.state.location.search).toBe(
      '?status=SOLICITADA&risco=ALTO&pagina=2',
    ),
  );
  await screen.findByText('Página 2 de 3');
  expect(
    buscas.every(
      (busca) =>
        busca.includes('status=SOLICITADA') && busca.includes('risco=ALTO'),
    ),
  ).toBe(true);
});

it('LW3 fila vazia e filtro sem resultado têm textos diferentes, e Limpar só aparece com filtro', async () => {
  const { app, usuario } = abrirFila(pagina([]));
  expect(await screen.findByText('A fila está vazia')).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'Limpar filtros' }),
  ).not.toBeInTheDocument();
  await usuario.selectOptions(
    screen.getByLabelText('Risco'),
    'SEM_CLASSIFICACAO',
  );
  await usuario.type(screen.getByLabelText('Valor mínimo'), '1000');
  await usuario.type(screen.getByLabelText('Valor máximo'), '2000,50');
  await usuario.click(enviar());
  expect(await screen.findByText('Nenhum pedido encontrado')).toBeVisible();
  expect(app.router.state.location.search).toBe(
    '?risco=SEM_CLASSIFICACAO&valorMinCentavos=100000&valorMaxCentavos=200050',
  );
  await usuario.click(screen.getByRole('button', { name: 'Limpar filtros' }));
  await waitFor(() => expect(app.router.state.location.search).toBe(''));
  expect(screen.getByLabelText('Valor mínimo')).toHaveValue('');
});

it('LW4 faixa invertida marca os dois campos, foca o primeiro, não navega e some ao corrigir', async () => {
  const { app, usuario } = abrirFila(pagina([item('1')]));
  const minimo = await screen.findByLabelText('Valor mínimo');
  const maximo = screen.getByLabelText('Valor máximo');
  await usuario.type(minimo, '20');
  await usuario.type(maximo, '10');
  await usuario.click(enviar());
  expect(minimo).toBeInvalid();
  expect(maximo).toBeInvalid();
  expect(minimo).toHaveFocus();
  expect(app.router.state.location.search).toBe('');
  await usuario.type(minimo, '{Backspace}');
  expect(minimo).not.toBeInvalid();
  expect(maximo).not.toBeInvalid();
});

it('LW5 422 da faixa aparece só nos campos', async () => {
  const { usuario } = abrirFila(pagina([item('1')]));
  server.use(
    http.get('*/api/v1/solicitacoes', () => erro(422, 'FAIXA_INVALIDA')),
  );
  expect(await screen.findByLabelText('Valor mínimo')).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByLabelText('Valor máximo')).toBeInvalid(),
  );
  expect(screen.getByLabelText('Valor mínimo')).toBeInvalid();
  expect(screen.queryByText('Mensagem da API.')).not.toBeInTheDocument();
  expect(usuario).toBeDefined();
});

it('LW6 Assumir envia o próprio id e a versão da linha, e o foco vai ao aviso', async () => {
  const { usuario } = abrirFila(pagina([item('1042', { versao: 3 })]));
  let corpo: unknown;
  gravar('atribuicoes', (recebido) => {
    corpo = recebido;
    return HttpResponse.json({
      id: '1042',
      versao: 4,
      status: 'SOLICITADA',
      responsavel: ana,
    });
  });
  await usuario.click(
    (await screen.findAllByRole('button', { name: 'Assumir' }))[0]!,
  );
  const aviso = await screen.findByText(/^Você assumiu o pedido #1042\./);
  expect(aviso.closest('[role=status]')).toHaveFocus();
  expect(corpo).toEqual({ versao: 3, analistaId: '9' });
});

it.each([
  ['ESTADO_INVALIDO', 'Esta ação não está mais disponível.'],
  ['VERSAO_DESATUALIZADA', 'O pedido mudou. Confira os dados atuais.'],
])('LW7 409 %s em Assumir', async (codigo, mensagem) => {
  const { usuario } = abrirFila(pagina([item('1042')]));
  gravar('atribuicoes', () => erro(409, codigo));
  await usuario.click(
    (await screen.findAllByRole('button', { name: 'Assumir' }))[0]!,
  );
  expect(await screen.findByText(mensagem)).toBeVisible();
});

it.each([
  [
    'versão errada',
    { id: '1042', versao: 9, status: 'SOLICITADA', responsavel: ana },
  ],
  [
    'outro responsável',
    { id: '1042', versao: 2, status: 'SOLICITADA', responsavel: bruno },
  ],
  [
    'outro status',
    { id: '1042', versao: 2, status: 'EM_ANALISE', responsavel: ana },
  ],
])('LW8 S05 com %s não é tratado como sucesso', async (_caso, corpo) => {
  const { usuario } = abrirFila(pagina([item('1042')]));
  gravar('atribuicoes', () => HttpResponse.json(corpo));
  await usuario.click(
    (await screen.findAllByRole('button', { name: 'Assumir' }))[0]!,
  );
  expect(
    await screen.findByText(/^Não foi possível confirmar a atribuição/),
  ).toBeVisible();
});

it.each([
  ['página trocada', pagina([item('1')], { pagina: 7 })],
  ['risco desconhecido', pagina([item('1', { risco: 'EXTREMO' })])],
])('LW9 S04 com %s é resposta inválida', async (_caso, corpo) => {
  abrirFila(corpo);
  expect(
    await screen.findByRole('button', { name: 'Tentar de novo' }),
  ).toBeVisible();
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
});

it('LW10 S06 com versão errada não é tratado como sucesso', async () => {
  const { app, usuario } = abrirPedido({});
  gravar('transferencias', () =>
    HttpResponse.json({ id: '1042', versao: 20, transferida: true }),
  );
  await confirmar(usuario, 'Transferir');
  const aviso = await screen.findByText(
    /^Não foi possível confirmar a transferência/,
  );
  expect(aviso.closest('[role=alert]')).toHaveFocus();
  expect(app.router.state.location.pathname).toBe('/solicitacoes/1042');
});

it('LW11 sucesso substitui a entrada do pedido, e o aviso não volta ao recarregar', async () => {
  const { app, usuario } = abrirPedido({}, '/indicadores');
  await screen.findByRole('heading', { level: 1 });
  await act(() => app.router.navigate('/solicitacoes/1042'));
  gravar('transferencias', () =>
    HttpResponse.json({ id: '1042', versao: 8, transferida: true }),
  );
  await confirmar(usuario, 'Transferir');
  await screen.findByText('Pedido #1042 transferido para Bruno Exemplo.');
  expect(app.router.state.location.state).toBeNull();
  expect(app.queryClient.getQueryData(['solicitacao', '1042'])).toBeUndefined();
  await act(() => app.router.navigate(-1));
  expect(app.router.state.location.pathname).toBe('/indicadores');
});

it.each([
  ['ESTADO_INVALIDO', 'Esta ação não está mais disponível.'],
  ['VERSAO_DESATUALIZADA', 'O pedido mudou. Confira os dados atuais.'],
])(
  'LW12 409 %s em Transferir fecha o painel, avisa e relê o pedido',
  async (codigo, mensagem) => {
    let leituras = 0;
    const { usuario } = abrirPedido(() => {
      leituras++;
      return HttpResponse.json({
        ...detalhe,
        status: leituras > 1 ? 'REPROVADA' : 'EM_ANALISE',
      });
    });
    gravar('transferencias', () => erro(409, codigo));
    await confirmar(usuario, 'Transferir');
    expect(
      (await screen.findByText(mensagem)).closest('[role=alert]'),
    ).toHaveFocus();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByText('Reprovada')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Transferir' }),
    ).not.toBeInTheDocument();
  },
);

it.each([403, 200])(
  'LW13 S06 sem confirmação relê o pedido: %i',
  async (status) => {
    let perdeu = false;
    const { usuario } = abrirPedido(() =>
      perdeu && status === 403
        ? erro(403, 'ACESSO_NEGADO')
        : HttpResponse.json({ ...detalhe, versao: perdeu ? 8 : 7 }),
    );
    const corpos: unknown[] = [];
    gravar('transferencias', (corpo) => {
      corpos.push(corpo);
      perdeu = true;
      return HttpResponse.error();
    });
    await confirmar(usuario, 'Transferir');
    if (status === 403) {
      expect(
        await screen.findByRole('heading', {
          name: 'Sem acesso a este pedido',
        }),
      ).toBeVisible();
      expect(
        screen.getByRole('link', { name: 'Voltar à fila' }),
      ).toHaveAttribute('href', '/fila');
      expect(screen.queryByText(/Luísa Exemplo/)).not.toBeInTheDocument();
    } else {
      await screen.findByText(/^Não foi possível confirmar a transferência/);
      await confirmar(usuario, 'Transferir');
      await waitFor(() =>
        expect(corpos).toEqual([
          { versao: 7, analistaId: '10' },
          { versao: 8, analistaId: '10' },
        ]),
      );
    }
  },
);

it('LW14 Transferir envia a versão vista ao abrir, mesmo após releitura por trás', async () => {
  let versao = 7;
  let corpo: unknown;
  const { app, usuario } = abrirPedido(() =>
    HttpResponse.json({ ...detalhe, versao }),
  );
  gravar('transferencias', (recebido) => {
    corpo = recebido;
    return erro(409, 'VERSAO_DESATUALIZADA');
  });
  await usuario.click(
    await screen.findByRole('button', { name: 'Transferir' }),
  );
  const painel = await screen.findByRole('dialog');
  versao = 8;
  await act(() =>
    app.queryClient.invalidateQueries({ queryKey: ['solicitacao', '1042'] }),
  );
  await usuario.selectOptions(
    await within(painel).findByRole('combobox'),
    '10',
  );
  await usuario.click(
    within(painel).getByRole('button', { name: 'Transferir' }),
  );
  await waitFor(() => expect(corpo).toEqual({ versao: 7, analistaId: '10' }));
});

it('LW17 DESTINO_INATIVO limpa a escolha e relê AP2 mesmo que o nome continue na lista', async () => {
  const { usuario } = abrirPedido({});
  let listas = 0;
  server.use(
    http.get('*/api/v1/analistas/ativos', () => {
      listas++;
      return HttpResponse.json(equipe);
    }),
  );
  gravar('transferencias', () => erro(422, 'DESTINO_INATIVO'));
  const painel = await confirmar(usuario, 'Transferir');
  const aviso = await within(painel).findByText(
    'Selecione outro analista ativo.',
  );
  await waitFor(() => expect(aviso.closest('[role=alert]')).toHaveFocus());
  await waitFor(() => expect(listas).toBe(2));
  expect(await within(painel).findByRole('combobox')).toHaveValue('');
});

it('LW18 analista que sai da lista por trás deixa de estar escolhido, mesmo que volte', async () => {
  const { app, usuario } = abrirPedido({});
  let itens = [ana, bruno];
  server.use(
    http.get('*/api/v1/analistas/ativos', () => HttpResponse.json({ itens })),
  );
  await usuario.click(
    await screen.findByRole('button', { name: 'Transferir' }),
  );
  const painel = await screen.findByRole('dialog');
  await usuario.selectOptions(
    await within(painel).findByRole('combobox'),
    '10',
  );
  for (const proximos of [
    [ana, { id: '11', nome: 'Carla Exemplo' }],
    [ana, bruno],
  ]) {
    itens = proximos;
    await act(() =>
      app.queryClient.invalidateQueries({ queryKey: ['analistas-ativos'] }),
    );
  }
  expect(await within(painel).findByRole('combobox')).toHaveValue('');
});

it('LW20 painel ocupado não fecha com Esc, e o foco fica no título', async () => {
  const { usuario } = abrirPedido({});
  let liberar!: () => void;
  const espera = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  gravar('transferencias', async () => {
    await espera;
    return erro(503, 'SERVICO_INDISPONIVEL');
  });
  const painel = await confirmar(usuario, 'Transferir');
  await waitFor(() =>
    expect(within(painel).getByRole('heading')).toHaveFocus(),
  );
  expect(within(painel).getByRole('combobox')).toBeDisabled();
  await usuario.keyboard('{Escape}');
  expect(screen.getByRole('dialog')).toBeVisible();
  await act(async () => {
    liberar();
    await espera;
  });
  expect(await within(painel).findByRole('alert')).toHaveFocus();
  expect(within(painel).getByRole('combobox')).toHaveValue('10');
});

const intervalo = (encerradoEm: string | null) => ({
  intervaloId: '1',
  iniciadoEm: '2026-12-17T12:42:00.000Z',
  encerradoEm,
});
it.each([
  ['sem intervalo', null, 0, '00:00:00', 'A análise ainda não começou.'],
  [
    'aberto',
    intervalo(null),
    90061000,
    '25:01:01',
    'Em contagem desde 17/12/2026 · 09h42.',
  ],
  [
    'pausado',
    intervalo('2026-12-17T13:00:00.000Z'),
    7384999,
    '02:03:04',
    'Pausada desde 17/12/2026 · 10h00.',
  ],
])(
  'LW21 tempo de análise: %s',
  async (_caso, ultimoIntervalo, tempoAtivoMs, total, texto) => {
    abrirPedido({ relogio: { ultimoIntervalo, tempoAtivoMs } });
    expect(await screen.findByText(total)).toBeVisible();
    expect(screen.getByText(texto)).toBeVisible();
  },
);

it.each([
  [
    'acima do limite',
    {
      conferencia: {
        versaoDocumentoId: '82',
        conferidaEm: '2026-12-17T12:30:00.000Z',
        excedeLimite: true,
      },
    },
    'alert',
    'Renda conferida · pedido acima do limite',
  ],
  [
    'dentro do limite',
    {
      conferencia: {
        versaoDocumentoId: '82',
        conferidaEm: '2026-12-17T12:30:00.000Z',
        excedeLimite: false,
      },
    },
    'status',
    'Renda conferida · pedido dentro do limite',
  ],
  [
    'só alerta inicial',
    { conferencia: null, rendaComprovadaMascarada: null },
    'alert',
    'Alerta inicial de renda',
  ],
])('LW22 aviso de renda: %s', async (_caso, dados, papel, titulo) => {
  abrirPedido(dados);
  expect(
    (await screen.findByText(titulo)).closest(`[role=${papel}]`),
  ).toBeVisible();
  expect(
    screen.queryAllByText(/^(Renda conferida|Alerta inicial)/),
  ).toHaveLength(1);
});

it('LW23 cabeçalho, abas e termos na visão do responsável', async () => {
  abrirPedido({});
  expect(
    await screen.findByText(
      /^Luísa Exemplo · Crédito pessoal · enviada em 17\/12\/2026 · 09h05$/,
    ),
  ).toBeVisible();
  expect(
    screen.getByRole('heading', { name: 'Dados do cliente' }),
  ).toBeVisible();
  const abas = screen.getByRole('navigation', { name: 'Seções do pedido' });
  expect(
    within(abas)
      .getAllByRole('link')
      .map((aba) => aba.textContent),
  ).toEqual(['Análise', 'Documentos']);
  expect(screen.getByText('1,00% a.m.')).toBeVisible();
});

it('LW24 documentação pendente não usa o texto do titular', async () => {
  abrirPedido(
    {
      status: 'PENDENTE_DOCUMENTACAO',
      pendencia: {
        pendenciaId: '5',
        itens: [
          {
            itemId: '6',
            documentoId: '32',
            categoria: 'RENDA',
            descricao: 'Renda',
            instrucao: 'Envie outro.',
            entregue: false,
          },
        ],
      },
    },
    '/solicitacoes/1042/documentos',
  );
  expect(
    await screen.findByRole('heading', { name: 'Documentação pendente' }),
  ).toBeVisible();
  expect(
    screen.queryByText('Itens pedidos pelo analista'),
  ).not.toBeInTheDocument();
});

it('LW27 releitura com falha mantém o pedido e bloqueia Transferir', async () => {
  let falhar = false;
  const { app } = abrirPedido(() =>
    falhar ? erro(503, 'SERVICO_INDISPONIVEL') : HttpResponse.json(detalhe),
  );
  await screen.findByRole('button', { name: 'Transferir' });
  falhar = true;
  await act(() =>
    app.queryClient.invalidateQueries({ queryKey: ['solicitacao', '1042'] }),
  );
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Transferir' })).toBeDisabled(),
  );
});

it('LW28 pedido não encontrado recebe o foco no título, e Esc devolve o foco a Transferir', async () => {
  const { usuario } = abrirPedido({});
  gravar('transferencias', () => erro(404, 'NAO_ENCONTRADO'));
  const transferir = await screen.findByRole('button', { name: 'Transferir' });
  await usuario.click(transferir);
  await screen.findByRole('dialog');
  await usuario.keyboard('{Escape}');
  await waitFor(() => expect(transferir).toHaveFocus());
  await confirmar(usuario, 'Transferir');
  await waitFor(() =>
    expect(
      screen.getByRole('heading', { name: 'Pedido não encontrado' }),
    ).toHaveFocus(),
  );
  expect(screen.getByRole('link', { name: 'Voltar à fila' })).toHaveAttribute(
    'href',
    '/fila',
  );
});

it.each([
  ['/fila', 'Fila da equipe', null],
  ['/solicitacoes/1043', 'Solicitação #1043', null],
  ['/solicitacoes/1042/documentos', null, 'Sem acesso a este pedido'],
])(
  'LW30 403 tardio de S06 em %s só tira da tela o pedido negado',
  async (destino, continua, negado) => {
    const { app, usuario } = abrirPedido({});
    server.use(
      http.get('*/api/v1/solicitacoes/1043', () =>
        HttpResponse.json({ ...detalhe, id: '1043' }),
      ),
    );
    let liberar!: () => void;
    const espera = new Promise<void>((resolve) => {
      liberar = resolve;
    });
    let respondeu = false;
    gravar('transferencias', async () => {
      await espera;
      respondeu = true;
      return erro(403, 'ACESSO_NEGADO');
    });
    await confirmar(usuario, 'Transferir');
    await act(() => app.router.navigate(destino));
    if (continua)
      await screen.findByRole('heading', { name: continua, level: 1 });
    await act(async () => {
      liberar();
      await espera;
    });
    await waitFor(() => expect(respondeu).toBe(true));
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(
      screen.getByRole('heading', { name: continua ?? negado!, level: 1 }),
    ).toBeVisible();
    if (continua)
      expect(screen.queryByText(/Sem acesso/)).not.toBeInTheDocument();
  },
);

it.each(['S03', 'S06', 'S26', 'S27'])(
  'LW31 403 sem código em %s também tira os dados do pedido da tela',
  async (operacao) => {
    const negar = () => new HttpResponse('<html>', { status: 403 });
    const { usuario } = abrirPedido(
      operacao === 'S03' ? negar : {},
      operacao === 'S27'
        ? '/solicitacoes/1042/documentos'
        : '/solicitacoes/1042',
    );
    server.use(
      http.post('*/api/v1/solicitacoes/1042/transferencias', negar),
      http.post('*/api/v1/solicitacoes/1042/revelacoes', negar),
      http.get('*/api/v1/solicitacoes/1042/arquivos/:arquivo', negar),
    );
    if (operacao === 'S06') await confirmar(usuario, 'Transferir');
    if (operacao === 'S26')
      await usuario.click(
        (await screen.findAllByRole('button', { name: /^Mostrar/ }))[0]!,
      );
    if (operacao === 'S27')
      await usuario.click(
        (await screen.findAllByRole('button', { name: /^Abrir/ }))[0]!,
      );
    expect(
      await screen.findByRole('heading', { name: 'Sem acesso a este pedido' }),
    ).toBeVisible();
    expect(screen.queryByText(/Luísa Exemplo/)).not.toBeInTheDocument();
  },
);

it('LW32 403 da própria fila mostra a página de acesso, sem falar em pedido', async () => {
  server.use(mockContexto('analista'));
  server.use(
    http.get('*/api/v1/solicitacoes', () => erro(403, 'ACESSO_NEGADO')),
  );
  render(createApp({ initialEntry: '/fila' }).element);
  expect(
    await screen.findByRole('heading', { name: 'Sem acesso' }),
  ).toBeVisible();
});
