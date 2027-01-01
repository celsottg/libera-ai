import { StrictMode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse, type HttpResponseResolver } from 'msw';
import { expect, it, vi } from 'vitest';
import type { components } from '@libera-ai/api-client';
import { createApp } from '../src/app/App';
import { queryKeys } from '../src/shared/api/keys';
import { apiExample } from './msw/examples';
import { createMockServer, mockApi, mockContexto } from './msw/server';
import { adiar } from './t08-suporte';

const server = createMockServer();
const termos = {
  nomeModalidade: 'Crédito pessoal',
  finalidade: 'Reforma fictícia',
  simulacao: {
    modalidade: 'PESSOAL',
    versaoModalidade: 1,
    valorCentavos: 3000000,
    taxaMensal: '0.01',
    parcelas: 24,
    parcelaRegularCentavos: 141220,
    ultimaParcelaCentavos: 141231,
    maiorParcelaCentavos: 141231,
    jurosCentavos: 389291,
    totalCentavos: 3389291,
  },
};
async function abrirRenda() {
  server.use(
    mockContexto('cliente'),
    http.get('*/api/v1/modalidades', () =>
      HttpResponse.json({
        itens: [
          {
            modalidade: 'PESSOAL',
            nome: 'Crédito pessoal',
            versaoModalidade: 1,
            taxaMensal: '0.01',
            valorMinCentavos: 100000,
            valorMaxCentavos: 5000000,
            parcelasMin: 6,
            parcelasMax: 48,
          },
        ],
        simulacaoDisponivel: true,
      }),
    ),
  );
  const user = userEvent.setup();
  const app = createApp({ initialEntry: '/simular' });
  const tela = render(<StrictMode>{app.element}</StrictMode>);
  await screen.findByRole('heading', { name: 'Simular crédito' });
  await act(() => app.router.navigate('/solicitacoes/nova', { state: termos }));
  const renda = await screen.findByLabelText('Renda mensal líquida');
  return {
    user,
    renda,
    tela,
    router: app.router,
    queryClient: app.queryClient,
  };
}

async function preencherRenda(fluxo: Awaited<ReturnType<typeof abrirRenda>>) {
  await fluxo.user.type(
    await screen.findByLabelText('Renda mensal líquida'),
    '4000',
  );
  await fluxo.user.click(screen.getByRole('button', { name: 'Continuar' }));
  const inputs =
    fluxo.tela.container.querySelectorAll<HTMLInputElement>(
      'input[type="file"]',
    );
  expect(inputs).toHaveLength(2);
  return { ...fluxo, inputs };
}

async function abrirDocumentos() {
  return preencherRenda(await abrirRenda());
}

it('recusa arquivo acima de 5 MB e o quarto arquivo antes de chamar S12', async () => {
  const envios: string[] = [];
  server.use(
    http.post('*/api/v1/arquivos-temporarios', ({ request }) => {
      envios.push(request.headers.get('content-type') ?? '');
      return HttpResponse.json(
        {
          referencia: `referencia-${envios.length}`,
          expiraEm: '2026-12-17T12:30:00.000Z',
          tipoMime: 'application/pdf',
          tamanhoBytes: 8,
        },
        { status: 201 },
      );
    }),
  );
  const { user, inputs } = await abrirDocumentos();
  const grande = new File([new Uint8Array(5_000_001)], 'grande.pdf', {
    type: 'application/pdf',
  });
  await user.upload(inputs[0]!, grande);
  expect(await screen.findByText(/acima de 5 MB/i)).toBeInTheDocument();
  expect(envios).toHaveLength(0);
  for (let n = 1; n <= 3; n++) {
    await user.upload(
      inputs[0]!,
      new File(['%PDF-1.7'], `rg-${n}.pdf`, { type: 'application/pdf' }),
    );
    await waitFor(() => expect(envios).toHaveLength(n));
    await waitFor(() =>
      expect(screen.getAllByText(/enviado/i).length).toBeGreaterThanOrEqual(n),
    );
  }
  await user.upload(
    inputs[0]!,
    new File(['%PDF-1.7'], 'quarto.pdf', { type: 'application/pdf' }),
  );
  expect(envios).toHaveLength(3);
  expect(envios[0]).toMatch(/^multipart\/form-data; boundary=/i);
});

it('413 sem JSON do proxy mostra que o arquivo excede 5 MB', async () => {
  server.use(
    http.post(
      '*/api/v1/arquivos-temporarios',
      () => new HttpResponse(null, { status: 413 }),
    ),
  );
  const { user, inputs } = await abrirDocumentos();
  await user.upload(
    inputs[0]!,
    new File(['%PDF-1.7'], 'arquivo.pdf', { type: 'application/pdf' }),
  );
  expect(await screen.findByText(/acima de 5 MB/i)).toBeInTheDocument();
});

it('resposta de S01 perdida e simulação alterada preservam a chave da intenção', async () => {
  let enviosArquivo = 0;
  const corpos: Array<Record<string, unknown>> = [];
  server.use(
    http.post('*/api/v1/arquivos-temporarios', () =>
      HttpResponse.json(
        {
          referencia: `referencia-${++enviosArquivo}`,
          expiraEm: '2026-12-17T12:30:00.000Z',
          tipoMime: 'application/pdf',
          tamanhoBytes: 8,
        },
        { status: 201 },
      ),
    ),
    http.post('*/api/v1/solicitacoes', async ({ request }) => {
      corpos.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.error();
    }),
    http.get('*/api/v1/modalidades', () =>
      HttpResponse.json({
        itens: [
          {
            modalidade: 'PESSOAL',
            nome: 'Crédito pessoal',
            versaoModalidade: 1,
            taxaMensal: '0.01',
            valorMinCentavos: 100000,
            valorMaxCentavos: 5000000,
            parcelasMin: 6,
            parcelasMax: 48,
          },
        ],
        simulacaoDisponivel: true,
      }),
    ),
    http.post('*/api/v1/simulacoes', () =>
      HttpResponse.json({ ...termos.simulacao, valorCentavos: 3100000 }),
    ),
  );
  const { user, inputs } = await abrirDocumentos();
  async function enviarDocumentos(campos: NodeListOf<HTMLInputElement>) {
    const tipos = screen.getAllByLabelText('Tipo de documento');
    await user.selectOptions(tipos[0]!, 'RG');
    await user.selectOptions(tipos[1]!, 'HOLERITE');
    for (let i = 0; i < 2; i++) {
      const antes = enviosArquivo;
      await user.upload(
        campos[i]!,
        new File(['%PDF-1.7'], `${i}.pdf`, { type: 'application/pdf' }),
      );
      await waitFor(() => expect(enviosArquivo).toBe(antes + 1));
      await waitFor(() =>
        expect(screen.getAllByText(/enviado/i).length).toBeGreaterThanOrEqual(
          i + 1,
        ),
      );
    }
    await user.click(screen.getByRole('button', { name: 'Continuar' }));
    await user.click(
      screen.getByRole('button', { name: 'Enviar solicitação' }),
    );
  }
  await enviarDocumentos(inputs);
  expect(
    await screen.findByText(/não foi possível confirmar/i),
  ).toBeInTheDocument();
  await user.click(screen.getByRole('link', { name: 'Alterar a simulação' }));
  const valor = await screen.findByLabelText('Valor');
  await user.clear(valor);
  await user.type(valor, '31000');
  await user.click(screen.getByRole('button', { name: /^Simular$/ }));
  await user.click(
    await screen.findByRole('button', { name: 'Solicitar este crédito' }),
  );
  await user.type(await screen.findByLabelText('Renda mensal líquida'), '4000');
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  await enviarDocumentos(
    document.querySelectorAll<HTMLInputElement>('input[type="file"]'),
  );
  await waitFor(() => expect(corpos).toHaveLength(2));
  expect(corpos[0]!.chaveEnvio).toEqual(expect.any(String));
  expect(corpos[1]!.chaveEnvio).toBe(corpos[0]!.chaveEnvio);
  expect(corpos[1]!.valorCentavos).not.toBe(corpos[0]!.valorCentavos);
});

it('dois cliques rápidos em Enviar iniciam uma única chamada S01', async () => {
  let enviosArquivo = 0;
  let confirmacoes = 0;
  let liberar!: () => void;
  const espera = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  server.use(
    http.post('*/api/v1/arquivos-temporarios', () =>
      HttpResponse.json(
        {
          referencia: `ref-${++enviosArquivo}`,
          expiraEm: '2026-12-17T12:30:00.000Z',
          tipoMime: 'application/pdf',
          tamanhoBytes: 8,
        },
        { status: 201 },
      ),
    ),
    http.post('*/api/v1/solicitacoes', async () => {
      confirmacoes++;
      await espera;
      return HttpResponse.error();
    }),
  );
  const { user, inputs } = await abrirDocumentos();
  const tipos = screen.getAllByLabelText('Tipo de documento');
  await user.selectOptions(tipos[0]!, 'RG');
  await user.selectOptions(tipos[1]!, 'HOLERITE');
  for (let i = 0; i < 2; i++) {
    await user.upload(
      inputs[i]!,
      new File(['%PDF-1.7'], `${i}.pdf`, { type: 'application/pdf' }),
    );
    await waitFor(() =>
      expect(screen.getAllByText(/enviado/i)).toHaveLength(i + 1),
    );
  }
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  await user.dblClick(
    screen.getByRole('button', { name: 'Enviar solicitação' }),
  );
  await waitFor(() => expect(confirmacoes).toBe(1));
  liberar();
  expect(
    await screen.findByText(/não foi possível confirmar/i),
  ).toBeInTheDocument();
});

it('erro no índice zero marca o primeiro arquivo enviado, mesmo com linha recusada anterior', async () => {
  let arquivos = 0;
  server.use(
    http.post('*/api/v1/arquivos-temporarios', () =>
      HttpResponse.json(
        {
          referencia: `ref-${++arquivos}`,
          expiraEm: '2026-12-17T12:30:00.000Z',
          tipoMime: 'application/pdf',
          tamanhoBytes: 8,
        },
        { status: 201 },
      ),
    ),
    http.post('*/api/v1/solicitacoes', () =>
      HttpResponse.json(
        {
          codigo: 'REFERENCIA_EXPIRADA',
          mensagem: 'Reenvie os arquivos indicados.',
          erros: [
            {
              campo: 'identidade.referencias[0]',
              codigo: 'CAMPO_INVALIDO',
              mensagem: 'Arquivo vencido.',
            },
          ],
        },
        { status: 409 },
      ),
    ),
  );
  const { user, inputs } = await abrirDocumentos();
  const tipos = screen.getAllByLabelText('Tipo de documento');
  await user.selectOptions(tipos[0]!, 'RG');
  await user.selectOptions(tipos[1]!, 'HOLERITE');
  await user.upload(
    inputs[0]!,
    new File([new Uint8Array(5_000_001)], 'recusado.pdf', {
      type: 'application/pdf',
    }),
  );
  for (const [indice, nome, numero] of [
    [0, 'primeiro.pdf', 1],
    [0, 'segundo.pdf', 2],
    [1, 'renda.pdf', 3],
  ] as const) {
    await user.upload(
      inputs[indice]!,
      new File(['%PDF-1.7'], nome, { type: 'application/pdf' }),
    );
    await waitFor(() =>
      expect(screen.getAllByText(/enviado/i)).toHaveLength(numero),
    );
  }
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  await user.click(screen.getByRole('button', { name: 'Enviar solicitação' }));
  const primeira = (await screen.findByText('primeiro.pdf')).closest(
    '.linha-arquivo',
  );
  const segunda = screen.getByText('segundo.pdf').closest('.linha-arquivo');
  const recusada = screen.getByText('recusado.pdf').closest('.linha-arquivo');
  expect(primeira).toHaveTextContent(/vencido/i);
  expect(primeira).toHaveTextContent('Reenviar');
  expect(segunda).not.toHaveTextContent(/vencido|Reenviar/i);
  expect(recusada).toHaveTextContent('Trocar arquivo');
});

it('sessão expirada durante S12 encerra o fluxo e não reenvia automaticamente', async () => {
  let tentativas = 0;
  server.use(
    http.post('*/api/v1/arquivos-temporarios', () => {
      tentativas++;
      return HttpResponse.json(
        { codigo: 'SESSAO_INVALIDA', mensagem: 'Sua sessão expirou.' },
        { status: 401 },
      );
    }),
  );
  const { user, inputs, router } = await abrirDocumentos();
  server.use(mockContexto('visitante'));
  await user.upload(
    inputs[0]!,
    new File(['%PDF-1.7'], 'identidade.pdf', { type: 'application/pdf' }),
  );
  await waitFor(() => expect(router.state.location.pathname).toBe('/entrar'));
  expect(await screen.findByText('Sua sessão expirou')).toBeInTheDocument();
  expect(tentativas).toBe(1);
});

it('duas abas conservam renda independente ao voltar e avançar entre passos', async () => {
  server.use(
    mockContexto('cliente'),
    http.get('*/api/v1/modalidades', () =>
      HttpResponse.json({ itens: [], simulacaoDisponivel: false }),
    ),
  );
  const user = userEvent.setup();
  const primeira = createApp({ initialEntry: '/simular' });
  const segunda = createApp({ initialEntry: '/simular' });
  const telaA = within(render(primeira.element).container);
  const telaB = within(render(segunda.element).container);
  await telaA.findByRole('heading', { name: 'Simular crédito' });
  await telaB.findByRole('heading', { name: 'Simular crédito' });
  await act(() =>
    primeira.router.navigate('/solicitacoes/nova', { state: termos }),
  );
  await act(() =>
    segunda.router.navigate('/solicitacoes/nova', { state: termos }),
  );
  const rendaA = await telaA.findByLabelText('Renda mensal líquida');
  const rendaB = await telaB.findByLabelText('Renda mensal líquida');
  await user.type(rendaA, '4000');
  expect(rendaB).toHaveValue('');
  await user.type(rendaB, '7500');
  await user.click(telaA.getByRole('button', { name: 'Continuar' }));
  await user.click(await telaA.findByRole('button', { name: 'Voltar' }));
  expect(await telaA.findByLabelText('Renda mensal líquida')).toHaveValue(
    'R$\u00a04.000,00',
  );
  expect(telaB.getByLabelText('Renda mensal líquida')).toHaveValue(
    'R$\u00a07.500,00',
  );
});

function falhaDeEnvio(status: number, codigo: string, erros?: object[]) {
  return HttpResponse.json(
    { codigo, mensagem: 'Falha fictícia.', erros },
    { status },
  );
}

function respostaTemporaria(referencia: string) {
  return HttpResponse.json(
    {
      referencia,
      expiraEm: '2026-12-17T12:30:00.000Z',
      tipoMime: 'application/pdf',
      tamanhoBytes: 8,
    },
    { status: 201 },
  );
}

function prepararEnvios(
  resposta?: HttpResponseResolver,
  upload?: HttpResponseResolver,
) {
  let sequencia = 0;
  server.use(
    http.post(
      '*/api/v1/arquivos-temporarios',
      upload ?? (() => respostaTemporaria(`ref-${++sequencia}`)),
    ),
  );
  if (resposta) server.use(http.post('*/api/v1/solicitacoes', resposta));
}

async function escolherTipos(
  user: Awaited<ReturnType<typeof abrirRenda>>['user'],
) {
  const tipos = screen.getAllByLabelText('Tipo de documento');
  await user.selectOptions(tipos[0]!, 'RG');
  await user.selectOptions(tipos[1]!, 'HOLERITE');
}

async function carregarArquivo(
  fluxo: Awaited<ReturnType<typeof abrirDocumentos>>,
  grupo: 0 | 1,
  nome: string,
) {
  await fluxo.user.upload(
    fluxo.inputs[grupo]!,
    new File(['%PDF-1.7'], nome, { type: 'application/pdf' }),
  );
  return (await screen.findByText(nome)).closest('.linha-arquivo')!;
}

async function completarDocumentos(
  fluxo: Awaited<ReturnType<typeof abrirDocumentos>>,
) {
  await escolherTipos(fluxo.user);
  for (const [grupo, nome] of [
    [0, 'identidade-📄.pdf'],
    [1, 'renda.pdf'],
  ] as const) {
    await carregarArquivo(fluxo, grupo, nome);
    await waitFor(() =>
      expect(screen.getAllByText(/· enviado$/)).toHaveLength(grupo + 1),
    );
  }
  await fluxo.user.click(screen.getByRole('button', { name: 'Continuar' }));
  return fluxo;
}

async function abrirRevisao(resposta: HttpResponseResolver) {
  prepararEnvios(resposta);
  const fluxo = await completarDocumentos(await abrirDocumentos());
  await fluxo.user.click(
    await screen.findByRole('button', { name: 'Enviar solicitação' }),
  );
  return fluxo;
}

it('reconfirma as condições novas antes de reenviar a mesma intenção e abrir o pedido', async () => {
  const envios: Array<Record<string, unknown>> = [];
  const recibo = apiExample('S01', 201);
  server.use(mockApi('S03', 200, 'titular'));
  const { user, router } = await abrirRevisao(async ({ request }) => {
    envios.push((await request.json()) as Record<string, unknown>);
    if (envios.length === 1)
      return HttpResponse.json(
        {
          codigo: 'CATALOGO_ALTERADO',
          mensagem: 'As condições mudaram.',
          novaSimulacao: {
            ...termos.simulacao,
            versaoModalidade: 2,
            taxaMensal: '0.02',
            parcelaRegularCentavos: 158613,
            ultimaParcelaCentavos: 158622,
            maiorParcelaCentavos: 158622,
            jurosCentavos: 806721,
            totalCentavos: 3806721,
          },
        },
        { status: 409 },
      );
    return HttpResponse.json(recibo.body, {
      status: recibo.status,
      headers: recibo.headers,
    });
  });

  expect(await screen.findByText('As condições mudaram')).toBeVisible();
  const revisao = within(
    screen.getByRole('region', { name: 'Confira antes de enviar' }),
  );
  for (const [rotulo, valor] of [
    ['Taxa', '2,00% a.m.'],
    ['Parcelas', '23 × R$ 1.586,13'],
    ['Última parcela', 'R$ 1.586,22'],
    ['Juros', 'R$ 8.067,21'],
    ['Total a pagar', 'R$ 38.067,21'],
  ] as const)
    expect(revisao.getByText(rotulo).nextElementSibling).toHaveTextContent(
      valor,
    );

  expect(envios).toHaveLength(1);
  expect(envios[0]).toMatchObject({
    versaoModalidade: 1,
    chaveEnvio: expect.any(String),
    identidade: { referencias: ['ref-1'] },
    renda: { referencias: ['ref-2'] },
  });
  await user.click(screen.getByRole('button', { name: 'Confirmar e enviar' }));
  expect(
    await screen.findByRole('heading', { name: 'Solicitação #1042' }),
  ).toBeVisible();
  expect(router.state.location.pathname).toBe('/solicitacoes/1042');
  expect(envios).toHaveLength(2);
  expect(envios[1]).toEqual({ ...envios[0], versaoModalidade: 2 });
});

it('S01 com CHAVE_REUTILIZADA leva à lista com aviso', async () => {
  server.use(
    http.get('*/api/v1/minhas-solicitacoes', () =>
      HttpResponse.json({ itens: [], pagina: 1, tamanho: 20, total: 0 }),
    ),
  );
  await abrirRevisao(() => falhaDeEnvio(409, 'CHAVE_REUTILIZADA'));
  expect(
    await screen.findByText(/Esta chave já identifica uma solicitação/),
  ).toBeVisible();
  expect(
    screen.queryByRole('button', { name: 'Enviar solicitação' }),
  ).toBeNull();
});

it('S01 com modalidade indisponível retorna à simulação com os termos e o aviso', async () => {
  await abrirRevisao(() => falhaDeEnvio(422, 'MODALIDADE_INDISPONIVEL'));
  expect(
    await screen.findByText(/modalidade ficou indisponível/),
  ).toBeVisible();
  expect(await screen.findByLabelText('Finalidade')).toHaveValue(
    termos.finalidade,
  );
});

it('S01 com evidência inválida volta aos documentos e marca o arquivo indicado', async () => {
  await abrirRevisao(() =>
    falhaDeEnvio(422, 'EVIDENCIA_INVALIDA', [
      {
        campo: 'renda.referencias[0]',
        codigo: 'CAMPO_INVALIDO',
        mensagem: 'Reenvie este arquivo.',
      },
    ]),
  );
  expect(await screen.findByRole('button', { name: 'Reenviar' })).toBeVisible();
  expect(
    screen.getByText('renda.pdf').closest('.linha-arquivo'),
  ).toHaveTextContent('Reenviar');
  expect(
    screen.getByText('identidade-📄.pdf').closest('.linha-arquivo'),
  ).toHaveTextContent('enviado');
});

it('S01 com 503 avisa na revisão e Voltar limpa o aviso ao sair do passo', async () => {
  const { user } = await abrirRevisao(() =>
    falhaDeEnvio(503, 'SERVICO_INDISPONIVEL'),
  );
  const aviso = 'Não foi possível concluir a operação.';
  expect(await screen.findByText(aviso)).toBeVisible();
  expect(
    screen.getByRole('heading', { name: 'Confira antes de enviar' }),
  ).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Voltar' }));
  expect(
    await screen.findByRole('heading', { name: 'Documentos' }),
  ).toBeVisible();
  expect(screen.queryByText(aviso)).not.toBeInTheDocument();
});

it('mantém a falha de termos no passo para o qual CAMPO_INVALIDO encaminhou', async () => {
  await abrirRevisao(() =>
    falhaDeEnvio(422, 'CAMPO_INVALIDO', [
      {
        campo: 'finalidade',
        codigo: 'CAMPO_INVALIDO',
        mensagem: 'Revise os termos.',
      },
    ]),
  );
  expect(await screen.findByLabelText('Renda mensal líquida')).toBeVisible();
  expect(await screen.findByText('Falha fictícia.')).toBeVisible();
});

it('S12 com 429 bloqueia novo envio durante Retry-After e permite tentar manualmente', async () => {
  let chamadas = 0;
  server.use(
    http.post('*/api/v1/arquivos-temporarios', () => {
      chamadas++;
      return HttpResponse.json(
        { codigo: 'LIMITE_ENVIOS', mensagem: 'Aguarde.' },
        {
          status: 429,
          headers: { 'Retry-After': '2' },
        },
      );
    }),
  );
  const { user, inputs } = await abrirDocumentos();
  await user.upload(
    inputs[0]!,
    new File(['%PDF-1.7'], 'identidade.pdf', { type: 'application/pdf' }),
  );
  const tentar = await screen.findByRole('button', { name: 'Tentar de novo' });
  expect(tentar).toBeDisabled();
  expect(
    await screen.findByText(/Aguarde [12] s antes de enviar/),
  ).toBeVisible();
  await waitFor(() => expect(tentar).toBeEnabled(), { timeout: 3000 });
  expect(chamadas).toBe(1);
  await user.click(tentar);
  await waitFor(() => expect(chamadas).toBe(2));
});

async function tentarUpload(resposta: () => Response) {
  server.use(http.post('*/api/v1/arquivos-temporarios', resposta));
  const { user, inputs } = await abrirDocumentos();
  await user.upload(
    inputs[0]!,
    new File(['%PDF-1.7'], 'identidade.pdf', { type: 'application/pdf' }),
  );
}

it('S12 com 503 oferece nova tentativa no próprio arquivo', async () => {
  await tentarUpload(() => falhaDeEnvio(503, 'SERVICO_INDISPONIVEL'));
  expect(
    await screen.findByText('Não foi possível enviar o arquivo.'),
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeEnabled();
});

it.each(['S01', 'S12'])(
  '%s com ACESSO_NEGADO mostra a tela de acesso',
  async (operacao) => {
    const resposta = () => falhaDeEnvio(403, 'ACESSO_NEGADO');
    if (operacao === 'S01') await abrirRevisao(resposta);
    else await tentarUpload(resposta);
    expect(
      await screen.findByRole('heading', { name: 'Sem acesso' }),
    ).toBeVisible();
  },
);

it.each(['S01', 'S12'])(
  '%s com CSRF_INVALIDO informa a pessoa e conserva o passo sem repetir a escrita',
  async (operacao) => {
    let chamadas = 0;
    const resposta = () => {
      chamadas++;
      return falhaDeEnvio(403, 'CSRF_INVALIDO');
    };
    if (operacao === 'S01') await abrirRevisao(resposta);
    else await tentarUpload(resposta);
    expect(
      await screen.findByText('Por segurança, refaça a ação.'),
    ).toBeVisible();
    expect(
      screen.getByRole('heading', {
        name: operacao === 'S01' ? 'Confira antes de enviar' : 'Documentos',
      }),
    ).toBeVisible();
    expect(chamadas).toBe(1);
  },
);

it('recusa finalidade composta apenas por U+0085 antes de chamar Crédito', async () => {
  let simulacoes = 0;
  server.use(
    mockContexto('cliente'),
    http.get('*/api/v1/modalidades', () =>
      HttpResponse.json({
        itens: [
          {
            modalidade: 'PESSOAL',
            nome: 'Crédito pessoal',
            versaoModalidade: 1,
            taxaMensal: '0.01',
            valorMinCentavos: 100000,
            valorMaxCentavos: 5000000,
            parcelasMin: 6,
            parcelasMax: 48,
          },
        ],
        simulacaoDisponivel: true,
      }),
    ),
    http.post('*/api/v1/simulacoes', () => {
      simulacoes++;
      return HttpResponse.json(termos.simulacao);
    }),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/simular' }).element);
  await user.type(await screen.findByLabelText('Valor'), '30000');
  await user.type(screen.getByLabelText('Prazo em meses'), '24');
  await user.type(screen.getByLabelText('Finalidade'), '\u0085');
  await user.click(screen.getByRole('button', { name: /^Simular$/ }));
  expect(await screen.findByText(/Informe a finalidade/)).toBeVisible();
  expect(simulacoes).toBe(0);
});

it('mantém a incerteza se a tentativa seguinte recebe 503', async () => {
  let chamadas = 0;
  const { user } = await abrirRevisao(() =>
    ++chamadas === 1
      ? HttpResponse.error()
      : falhaDeEnvio(503, 'SERVICO_INDISPONIVEL'),
  );
  expect(
    await screen.findByText('Não foi possível confirmar o envio'),
  ).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  expect(
    await screen.findByText('Não foi possível concluir a operação.'),
  ).toBeVisible();
  expect(screen.getByText('Não foi possível confirmar o envio')).toBeVisible();
  expect(
    screen.getByRole('link', { name: 'Ver minhas solicitações' }),
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeEnabled();
});

it('conserva o erro do documento quando o servidor também indica erro na renda', async () => {
  const { user } = await abrirRevisao(() =>
    falhaDeEnvio(422, 'CAMPO_INVALIDO', [
      {
        campo: 'rendaDeclaradaCentavos',
        codigo: 'CAMPO_INVALIDO',
        mensagem: 'Revise a renda fictícia.',
      },
      {
        campo: 'identidade.tipo',
        codigo: 'CAMPO_INVALIDO',
        mensagem: 'Revise o tipo fictício.',
      },
    ]),
  );
  const renda = await screen.findByLabelText('Renda mensal líquida');
  expect(await screen.findByText('Revise a renda fictícia.')).toBeVisible();
  await user.clear(renda);
  await user.type(renda, '4000');
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(await screen.findByText('Revise o tipo fictício.')).toBeVisible();
});

it('validação de Documentos foca o primeiro campo, anuncia o fim e retira o erro do arquivo enviado', async () => {
  server.use(
    http.post('*/api/v1/arquivos-temporarios', () =>
      HttpResponse.json(
        {
          referencia: 'identidade',
          expiraEm: '2026-12-17T12:30:00.000Z',
          tipoMime: 'application/pdf',
          tamanhoBytes: 8,
        },
        { status: 201 },
      ),
    ),
  );
  const { user, inputs } = await abrirDocumentos();
  const identidade = within(
    screen.getByRole('region', { name: 'Documento de identidade' }),
  );
  const tipo = identidade.getByLabelText('Tipo de documento');
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  const focoInicial = document.activeElement;
  await user.selectOptions(tipo, 'RG');
  const adicionar = identidade.getByRole('button', {
    name: 'Adicionar arquivo',
  });
  adicionar.focus();
  await user.upload(
    inputs[0]!,
    new File(['%PDF-1.7'], 'identidade.pdf', { type: 'application/pdf' }),
  );
  await identidade.findByText(/· enviado$/);
  expect(identidade.queryByText('Envie pelo menos um arquivo.')).toBeNull();
  expect(
    screen
      .getAllByRole('status')
      .find((elemento) => elemento.textContent?.includes('identidade.pdf')),
  ).toHaveTextContent(/Envio concluído para identidade.pdf/i);
  expect(adicionar).toHaveFocus();
  expect(focoInicial).toBe(tipo);
  await user.click(
    identidade.getByRole('button', { name: 'Remover identidade.pdf' }),
  );
  expect(adicionar).toHaveFocus();
});

it('em Documentos explica o motivo da recusa de conteúdo sem texto genérico', async () => {
  await tentarUpload(() => falhaDeEnvio(422, 'CONTEUDO_INVALIDO'));
  expect(
    await screen.findByText('O conteúdo não corresponde ao tipo.'),
  ).toBeVisible();
});

it.each([
  ['valor', { valorCentavos: 2000000 }],
  ['modalidade', { modalidade: 'VEICULOS' }],
  ['prazo', { parcelas: 12 }],
  ['versão', { versaoModalidade: 1 }],
] as const)(
  'pede nova tentativa quando a resposta de catálogo tem %s incompatível',
  async (_campo, alteracao) => {
    await abrirRevisao(() =>
      HttpResponse.json(
        {
          codigo: 'CATALOGO_ALTERADO',
          mensagem: 'As condições mudaram.',
          novaSimulacao: {
            ...termos.simulacao,
            versaoModalidade: 2,
            ...alteracao,
          },
        },
        { status: 409 },
      ),
    );
    expect(
      await screen.findByText('Não foi possível confirmar o envio'),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Confirmar e enviar' }),
    ).not.toBeInTheDocument();
  },
);

it('envia categorias distintas e repete a chave da intenção do upload no registro', async () => {
  const multipart = vi.spyOn(FormData.prototype, 'append');
  const envios: components['schemas']['RegistrarSolicitacaoEntrada'][] = [];
  try {
    prepararEnvios(async ({ request }) => {
      envios.push(
        (await request.json()) as components['schemas']['RegistrarSolicitacaoEntrada'],
      );
      return falhaDeEnvio(503, 'SERVICO_INDISPONIVEL');
    });
    const { user } = await completarDocumentos(await abrirDocumentos());
    await user.click(
      screen.getByRole('button', { name: 'Enviar solicitação' }),
    );
    await screen.findByText('Não foi possível concluir a operação.');
    expect(envios).toHaveLength(1);
    const partes = (campo: string) =>
      multipart.mock.calls
        .filter(([nome]) => nome === campo)
        .map(([, valor]) => valor);
    expect(partes('categoria')).toEqual(['IDENTIDADE', 'RENDA']);
    expect(partes('chaveEnvio')).toEqual([
      envios[0]!.chaveEnvio,
      envios[0]!.chaveEnvio,
    ]);
  } finally {
    multipart.mockRestore();
  }
});

it('um upload com falha libera vaga e cada grupo tem seu próprio limite', async () => {
  let chamadas = 0;
  prepararEnvios(undefined, () =>
    ++chamadas === 1
      ? falhaDeEnvio(503, 'SERVICO_INDISPONIVEL')
      : respostaTemporaria(`ref-${chamadas}`),
  );
  const fluxo = await abrirDocumentos();
  const falhou = await carregarArquivo(fluxo, 0, 'falhou.pdf');
  expect(
    await within(falhou as HTMLElement).findByRole('button', {
      name: 'Tentar de novo',
    }),
  ).toBeEnabled();
  for (const [grupo, nome] of [
    [0, 'rg-a.pdf'],
    [0, 'rg-b.pdf'],
    [0, 'rg-c.pdf'],
    [1, 'renda.pdf'],
  ] as const) {
    const linha = (await carregarArquivo(fluxo, grupo, nome)) as HTMLElement;
    expect(await within(linha).findByText(/· enviado$/)).toBeVisible();
  }
  expect(chamadas).toBe(5);
});

function respostaReferenciaVencida() {
  return falhaDeEnvio(409, 'REFERENCIA_EXPIRADA', [
    {
      campo: 'identidade.referencias[2]',
      codigo: 'CAMPO_INVALIDO',
      mensagem: 'Arquivo vencido.',
    },
  ]);
}

async function preencherTresArquivosIdentidade(
  fluxo: Awaited<ReturnType<typeof abrirDocumentos>>,
) {
  for (const nome of ['rg-a.pdf', 'rg-b.pdf', 'rg-c.pdf']) {
    const linha = await carregarArquivo(fluxo, 0, nome);
    expect(
      await within(linha as HTMLElement).findByText(/· enviado$/),
    ).toBeVisible();
  }
  const renda = await carregarArquivo(fluxo, 1, 'renda.pdf');
  expect(
    await within(renda as HTMLElement).findByText(/· enviado$/),
  ).toBeVisible();
}

it('permite reenviar o arquivo vencido mesmo com as três vagas preenchidas', async () => {
  prepararEnvios(respostaReferenciaVencida);
  const fluxo = await abrirDocumentos();
  await escolherTipos(fluxo.user);
  await preencherTresArquivosIdentidade(fluxo);
  await fluxo.user.click(screen.getByRole('button', { name: 'Continuar' }));
  await fluxo.user.click(
    screen.getByRole('button', { name: 'Enviar solicitação' }),
  );
  await fluxo.user.click(
    await screen.findByRole('button', { name: 'Reenviar' }),
  );
  const linha = screen
    .getByText('rg-c.pdf')
    .closest<HTMLElement>('.linha-arquivo')!;
  expect(await within(linha).findByText(/· enviado$/)).toBeVisible();
});

it('impede continuar sem arquivo, com upload com falha ou com arquivo vencido', async () => {
  let chamadas = 0;
  prepararEnvios(respostaReferenciaVencida, () =>
    ++chamadas === 5
      ? falhaDeEnvio(503, 'SERVICO_INDISPONIVEL')
      : respostaTemporaria(`ref-${chamadas}`),
  );
  const fluxo = await abrirDocumentos();
  const continuar = () =>
    fluxo.user.click(screen.getByRole('button', { name: 'Continuar' }));
  const identidade = () =>
    within(screen.getByRole('region', { name: 'Documento de identidade' }));
  const renda = () =>
    within(screen.getByRole('region', { name: 'Comprovante de renda' }));
  await escolherTipos(fluxo.user);
  await continuar();
  expect(
    await identidade().findByText('Envie pelo menos um arquivo.'),
  ).toBeVisible();

  await preencherTresArquivosIdentidade(fluxo);
  await carregarArquivo(fluxo, 1, 'falhou.pdf');
  expect(
    await renda().findByRole('button', { name: 'Tentar de novo' }),
  ).toBeEnabled();
  await continuar();
  expect(
    await renda().findByText('Resolva os arquivos com erro para continuar.'),
  ).toBeVisible();
  await fluxo.user.click(
    renda().getByRole('button', { name: 'Remover falhou.pdf' }),
  );
  await continuar();
  await fluxo.user.click(
    screen.getByRole('button', { name: 'Enviar solicitação' }),
  );
  await screen.findByRole('button', { name: 'Reenviar' });

  await continuar();
  expect(
    await identidade().findByText(
      'Resolva os arquivos com erro para continuar.',
    ),
  ).toBeVisible();
  expect(
    screen.queryByRole('heading', { name: 'Confira antes de enviar' }),
  ).not.toBeInTheDocument();
});

it('bloqueia Voltar durante S01 e cancela o registro em andamento ao sair da tela', async () => {
  const pedidoRecebido = adiar<AbortSignal>();
  const resposta = adiar();
  const recibo = apiExample('S01', 201);
  const { router } = await abrirRevisao(async ({ request }) => {
    pedidoRecebido.resolver(request.signal);
    await resposta.promessa;
    return HttpResponse.json(recibo.body, { status: recibo.status });
  });
  try {
    const sinal = await pedidoRecebido.promessa;
    expect(screen.getByRole('button', { name: 'Voltar' })).toBeDisabled();
    await act(() => router.navigate('/simular'));
    expect(sinal.aborted).toBe(true);
  } finally {
    await act(() => resposta.resolver());
  }
  expect(
    await screen.findByRole('heading', { name: 'Simular crédito' }),
  ).toBeVisible();
  expect(router.state.location.pathname).toBe('/simular');
});

it.each(['0', '1000000,01'])(
  'recusa renda fora do intervalo ao informar %s',
  async (valor) => {
    const { user, renda } = await abrirRenda();
    await user.type(renda, valor);
    await user.click(screen.getByRole('button', { name: 'Continuar' }));
    expect(
      await screen.findByText('Informe de R$ 0,01 a R$ 1.000.000,00.'),
    ).toBeVisible();
  },
);

it('a Revisão exibe a finalidade, as parcelas e o aviso sobre correção de documentos', async () => {
  prepararEnvios();
  await completarDocumentos(await abrirDocumentos());
  const revisao = within(
    screen.getByRole('region', { name: 'Confira antes de enviar' }),
  );
  expect(revisao.getByText(termos.finalidade)).toBeVisible();
  expect(revisao.getByText('23 × R$ 1.412,20')).toBeVisible();
  expect(
    screen.getByText(/só podem ser corrigidos quando o analista pedir/),
  ).toBeVisible();
});

it('erro somente no tipo de comprovante leva da Revisão a Documentos', async () => {
  await abrirRevisao(() =>
    falhaDeEnvio(422, 'CAMPO_INVALIDO', [
      {
        campo: 'renda.tipo',
        codigo: 'CAMPO_INVALIDO',
        mensagem: 'Escolha outro tipo de comprovante.',
      },
    ]),
  );
  const grupo = within(
    await screen.findByRole('region', { name: 'Comprovante de renda' }),
  );
  expect(
    await grupo.findByText('Escolha outro tipo de comprovante.'),
  ).toBeVisible();
  expect(
    screen.queryByRole('heading', { name: 'Confira antes de enviar' }),
  ).not.toBeInTheDocument();
});

it('S12 com 415 explica os formatos aceitos', async () => {
  await tentarUpload(() => falhaDeEnvio(415, 'TIPO_NAO_ACEITO'));
  expect(
    await screen.findByText('Formato não aceito. Use PDF, JPG ou PNG.'),
  ).toBeVisible();
});

it('anuncia o início do envio de arquivo e bloqueia os controles até cancelar ao sair', async () => {
  const requisicao = adiar<AbortSignal>();
  const resposta = adiar();
  const fetchOriginal = globalThis.fetch;
  const fetch = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (request, opcoes) => {
      if (
        request instanceof Request &&
        new URL(request.url).pathname === '/api/v1/arquivos-temporarios'
      ) {
        requisicao.resolver(request.signal);
        await resposta.promessa;
        return respostaTemporaria('ref-1');
      }
      return fetchOriginal(request, opcoes);
    });
  try {
    const fluxo = await abrirDocumentos();
    await carregarArquivo(fluxo, 0, 'rg.pdf');
    const sinal = await requisicao.promessa;
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('Enviando rg.pdf'),
    );
    for (const controle of [
      ...screen.getAllByLabelText('Tipo de documento'),
      ...screen.getAllByRole('button', { name: 'Adicionar arquivo' }),
      screen.getByRole('button', { name: 'Remover rg.pdf' }),
      screen.getByRole('button', { name: 'Voltar' }),
      screen.getByRole('button', { name: 'Continuar' }),
    ])
      expect(controle).toBeDisabled();
    await act(() => fluxo.router.navigate('/simular'));
    expect(sinal.aborted).toBe(true);
  } finally {
    await act(() => resposta.resolver());
    fetch.mockRestore();
  }
});

it('avançar de novo para a Revisão limpa o aviso de envio incerto', async () => {
  let envios = 0;
  const { user } = await abrirRevisao(() => {
    envios++;
    return HttpResponse.error();
  });
  expect(
    await screen.findByText('Não foi possível confirmar o envio'),
  ).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Voltar' }));
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(
    await screen.findByRole('button', { name: 'Enviar solicitação' }),
  ).toBeEnabled();
  expect(
    screen.queryByText('Não foi possível confirmar o envio'),
  ).not.toBeInTheDocument();
  expect(envios).toBe(1);
});

it('o registro bem-sucedido atualiza a lista de pedidos já visitada', async () => {
  const recibo = apiExample('S01', 201);
  const exemplo = apiExample('S02', 200)
    .body as components['schemas']['ListarMinhasSolicitacoesSaida'];
  let registrada = false;
  let leituras = 0;
  prepararEnvios(() => {
    registrada = true;
    return HttpResponse.json(recibo.body, { status: recibo.status });
  });
  server.use(
    mockApi('S03', 200, 'titular'),
    http.get('*/api/v1/minhas-solicitacoes', () => {
      leituras++;
      return HttpResponse.json(
        registrada ? exemplo : { ...exemplo, itens: [], total: 0 },
      );
    }),
  );
  const fluxo = await abrirRenda();
  fluxo.queryClient.setQueryDefaults(queryKeys.minhasSolicitacoes({}), {
    staleTime: Infinity,
  });
  await act(() => fluxo.router.navigate('/minhas-solicitacoes'));
  expect(
    await screen.findByText('Você ainda não tem solicitações'),
  ).toBeVisible();
  expect(leituras).toBe(1);
  await act(() =>
    fluxo.router.navigate('/solicitacoes/nova', { state: termos }),
  );
  await completarDocumentos(await preencherRenda(fluxo));
  await fluxo.user.click(
    screen.getByRole('button', { name: 'Enviar solicitação' }),
  );
  expect(
    await screen.findByRole('heading', { name: 'Solicitação #1042' }),
  ).toBeVisible();
  await act(() => fluxo.router.navigate('/minhas-solicitacoes'));
  expect(await screen.findByText('#1042', { exact: true })).toBeVisible();
  expect(leituras).toBe(2);
});
