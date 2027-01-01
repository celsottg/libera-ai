import { render, screen, waitFor, act, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import type { components } from '@libera-ai/api-client';
import { createApp } from '../src/app/App';
import { queryKeys } from '../src/shared/api/keys';
import { apiExample } from './msw/examples';
import { createMockServer, mockApi, mockContexto } from './msw/server';
import { adiar } from './t08-suporte';

const server = createMockServer();
type DetalheTitular = Extract<
  components['schemas']['ConsultarSolicitacaoSaida'],
  { visao: 'TITULAR' }
>;
const titular = apiExample('S03', 200, 'titular').body as DetalheTitular;

function simularTitular(
  alterar: (id: string) => Partial<DetalheTitular> = () => ({}),
) {
  return http.get('*/api/v1/solicitacoes/:id', ({ params }) => {
    const id = String(params.id);
    return HttpResponse.json({ ...titular, id, ...alterar(id) });
  });
}

function abrirPagina(entrada: string, detalhe = simularTitular()) {
  server.use(mockContexto('cliente'), detalhe);
  const app = createApp({ initialEntry: entrada });
  render(app.element);
  return app;
}

function iniciar(entrada = '/solicitacoes/1042', naoEncontrado = false) {
  return abrirPagina(entrada, naoEncontrado ? mockApi('S03', 404) : undefined)
    .router;
}

it('renda começa mascarada, é revelada por S26 e volta a ser ocultada', async () => {
  let chamadas = 0;
  server.use(
    http.post('*/api/v1/solicitacoes/:id/revelacoes', async ({ request }) => {
      chamadas++;
      expect(await request.json()).toEqual({ campo: 'RENDA_DECLARADA' });
      return HttpResponse.json({
        campo: 'RENDA_DECLARADA',
        valorCentavos: 400000,
      });
    }),
  );
  const user = userEvent.setup();
  iniciar();
  const mostrar = await screen.findByRole('button', {
    name: 'Mostrar Renda declarada',
  });
  expect(screen.queryByText('R$ 4.000,00')).not.toBeInTheDocument();
  await user.click(mostrar);
  expect(await screen.findByText('R$ 4.000,00')).toBeInTheDocument();
  expect(chamadas).toBe(1);
  await user.click(screen.getByRole('button', { name: /ocultar/i }));
  expect(screen.queryByText('R$ 4.000,00')).not.toBeInTheDocument();
});

it('CPF revelado em um pedido desaparece ao abrir outro pedido já carregado', async () => {
  server.use(
    http.post('*/api/v1/solicitacoes/:id/revelacoes', () =>
      HttpResponse.json({ campo: 'CPF', cpf: '52998224725' }),
    ),
  );
  const user = userEvent.setup();
  const { router, queryClient } = abrirPagina('/solicitacoes/1043');
  queryClient.setQueryDefaults(queryKeys.solicitacao('1043'), {
    staleTime: Infinity,
  });
  expect(
    await screen.findByRole('heading', { name: 'Solicitação #1043' }),
  ).toBeVisible();
  expect(await screen.findByText('Seus dados')).toBeVisible();
  await act(() => router.navigate('/solicitacoes/1042'));
  await user.click(await screen.findByRole('button', { name: 'Mostrar CPF' }));
  expect(await screen.findByText('529.982.247-25')).toBeVisible();
  await act(() => router.navigate('/solicitacoes/1043'));
  expect(
    await screen.findByRole('heading', { name: 'Solicitação #1043' }),
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Mostrar CPF' })).toBeVisible();
  expect(screen.queryByText('529.982.247-25')).not.toBeInTheDocument();
});

it('trocar de pedido cancela a revelação pendente e mantém a renda mascarada', async () => {
  const chamada = adiar<AbortSignal>();
  const liberarResposta = adiar();
  const respostaLiberada = adiar();
  server.use(
    http.post('*/api/v1/solicitacoes/:id/revelacoes', async ({ request }) => {
      chamada.resolver(request.signal);
      await liberarResposta.promessa;
      respostaLiberada.resolver();
      return HttpResponse.json({
        campo: 'RENDA_DECLARADA',
        valorCentavos: 400000,
      });
    }),
  );
  const user = userEvent.setup();
  const router = iniciar();
  await user.click(
    await screen.findByRole('button', { name: 'Mostrar Renda declarada' }),
  );
  try {
    const sinal = await chamada.promessa;
    await act(() => router.navigate('/solicitacoes/1043'));
    expect(
      await screen.findByRole('heading', { name: 'Solicitação #1043' }),
    ).toBeVisible();
    expect(sinal.aborted).toBe(true);
  } finally {
    await act(async () => {
      liberarResposta.resolver();
      await respostaLiberada.promessa;
    });
  }
  expect(
    await screen.findByRole('button', { name: 'Mostrar Renda declarada' }),
  ).toBeVisible();
  expect(screen.queryByText('R$ 4.000,00')).not.toBeInTheDocument();
});

it('S27 404 avisa e não abre outra aba', async () => {
  server.use(mockApi('S27', 404));
  const abrir = vi.spyOn(window, 'open').mockImplementation(() => null);
  try {
    const user = userEvent.setup();
    iniciar('/solicitacoes/1042/documentos');
    await user.click(
      (await screen.findAllByRole('button', { name: 'Abrir' }))[0]!,
    );
    expect(
      await screen.findByText(/arquivo.*(?:indisponível|não encontrado)/i),
    ).toBeInTheDocument();
    expect(abrir).not.toHaveBeenCalled();
  } finally {
    abrir.mockRestore();
  }
});

it('S03 com identificador inexistente apresenta a volta para a lista', async () => {
  iniciar('/solicitacoes/1042', true);
  expect(await screen.findByText('Pedido não encontrado')).toBeInTheDocument();
  expect(
    within(screen.getByRole('main')).getByRole('link', {
      name: /minhas solicitações/i,
    }),
  ).toBeInTheDocument();
});

function simularDownload(
  tipo = 'application/pdf',
  corpo: BodyInit = new Uint8Array([37, 80, 68, 70, 45]),
) {
  server.use(
    http.get(
      '*/api/v1/solicitacoes/:id/arquivos/:arquivoId',
      () =>
        new HttpResponse(corpo, {
          status: 200,
          headers: { 'Content-Type': tipo },
        }),
    ),
  );
}

function simularUrlsBlob() {
  const criarUrl = vi.fn<(blob: Blob) => string>();
  const revogarUrl = vi.fn();
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = criarUrl;
      static revokeObjectURL = revogarUrl;
    },
  );
  return { criarUrl, revogarUrl };
}

it('S27 abre o Blob sem opener, oferece link após bloqueio e revoga as URLs no Resumo', async () => {
  simularDownload();
  const { criarUrl, revogarUrl } = simularUrlsBlob();
  const endereco = 'blob:https://app.test/arquivo-ficticio';
  const enderecoAlternativo = 'blob:https://app.test/arquivo-bloqueado';
  criarUrl
    .mockReturnValueOnce(endereco)
    .mockReturnValueOnce(enderecoAlternativo);
  const aba = { opener: window };
  const abrir = vi
    .spyOn(window, 'open')
    .mockReturnValueOnce(aba as Window)
    .mockReturnValueOnce(null);
  try {
    const user = userEvent.setup();
    iniciar('/solicitacoes/1042/documentos');
    await user.click(
      (await screen.findAllByRole('button', { name: 'Abrir' }))[0]!,
    );
    await waitFor(() => expect(criarUrl).toHaveBeenCalled());
    const blob = criarUrl.mock.calls[0]![0] as Blob;
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('application/pdf');
    expect(blob.size).toBe(5);
    expect(abrir).toHaveBeenCalledWith(endereco, '_blank');
    expect(aba.opener).toBeNull();
    await user.click(
      (await screen.findAllByRole('button', { name: 'Abrir' }))[0]!,
    );
    expect(
      await screen.findByRole('link', { name: 'Abrir arquivo recebido' }),
    ).toHaveAttribute('href', enderecoAlternativo);
    expect(revogarUrl).not.toHaveBeenCalled();
    await user.click(screen.getByRole('link', { name: 'Resumo' }));
    expect(
      await screen.findByRole('heading', { name: 'Seu pedido' }),
    ).toBeVisible();
    expect(revogarUrl.mock.calls).toEqual([[endereco], [enderecoAlternativo]]);
  } finally {
    abrir.mockRestore();
    vi.unstubAllGlobals();
  }
});

it.each(['/solicitacoes/1042', '/solicitacoes/1042/documentos'])(
  'marca Minhas solicitações como seção atual em %s',
  async (rota) => {
    iniciar(rota);
    await screen.findByRole('heading', { name: 'Solicitação #1042' });
    expect(
      within(screen.getByRole('navigation', { name: 'Principal' })).getByRole(
        'link',
        { name: 'Minhas solicitações' },
      ),
    ).toHaveAttribute('aria-current', 'true');
  },
);

it('trocar de aba apaga a renda revelada sem nova chamada S26', async () => {
  let revelacoes = 0;
  server.use(
    http.post('*/api/v1/solicitacoes/:id/revelacoes', () => {
      revelacoes++;
      return HttpResponse.json({
        campo: 'RENDA_DECLARADA',
        valorCentavos: 400000,
      });
    }),
  );
  iniciar();
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole('button', { name: 'Mostrar Renda declarada' }),
  );
  expect(await screen.findByText('R$ 4.000,00')).toBeVisible();
  await user.click(screen.getByRole('link', { name: 'Documentos' }));
  expect(
    await screen.findByRole('heading', { name: 'Documentos enviados' }),
  ).toBeVisible();
  await user.click(screen.getByRole('link', { name: 'Resumo' }));
  expect(
    await screen.findByRole('button', { name: 'Mostrar Renda declarada' }),
  ).toBeVisible();
  expect(screen.queryByText('R$ 4.000,00')).not.toBeInTheDocument();
  expect(revelacoes).toBe(1);
});

it('preserva documentos carregados durante uma releitura de S03 que falha', async () => {
  server.use(mockContexto('cliente'), mockApi('S03', 200, 'titular'));
  const app = createApp({ initialEntry: '/solicitacoes/1042/documentos' });
  render(app.element);
  expect(
    await screen.findByRole('heading', { name: 'Documentos enviados' }),
  ).toBeVisible();
  server.use(mockApi('S03', 503));
  await act(() =>
    app.queryClient.refetchQueries({ queryKey: ['solicitacao', '1042'] }),
  );
  expect(
    await screen.findByText('Não foi possível concluir a operação.'),
  ).toBeVisible();
  expect(
    screen.getByRole('heading', { name: 'Documentos enviados' }),
  ).toBeVisible();
});

it('recusa a revelação quando S26 responde com outro campo', async () => {
  server.use(
    http.post('*/api/v1/solicitacoes/:id/revelacoes', () =>
      HttpResponse.json({ campo: 'RENDA_DECLARADA', valorCentavos: 400000 }),
    ),
  );
  const user = userEvent.setup();
  iniciar();
  await user.click(await screen.findByRole('button', { name: 'Mostrar CPF' }));
  expect(
    await screen.findByText('Não foi possível concluir a operação.'),
  ).toBeVisible();
  expect(screen.queryByText('R$ 4.000,00')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Mostrar CPF' })).toBeEnabled();
});

it('relê o pedido quando S26 informa que a renda comprovada deixou de existir', async () => {
  let semRenda = false;
  server.use(
    http.post('*/api/v1/solicitacoes/:id/revelacoes', () => {
      semRenda = true;
      return HttpResponse.json(
        {
          codigo: 'SEM_RENDA_COMPROVADA',
          mensagem: 'Renda comprovada indisponível.',
        },
        { status: 409 },
      );
    }),
  );
  const user = userEvent.setup();
  abrirPagina(
    '/solicitacoes/1042',
    simularTitular(() => (semRenda ? { rendaComprovadaMascarada: null } : {})),
  );
  await user.click(
    await screen.findByRole('button', { name: 'Mostrar Renda comprovada' }),
  );
  await waitFor(() =>
    expect(screen.queryByText('Renda comprovada')).not.toBeInTheDocument(),
  );
  expect(
    screen.getByRole('button', { name: 'Mostrar Renda declarada' }),
  ).toBeEnabled();
});

it('oculta a renda declarada já revelada quando passa a haver renda comprovada', async () => {
  let comRenda = false;
  server.use(
    http.post('*/api/v1/solicitacoes/:id/revelacoes', () =>
      HttpResponse.json({ campo: 'RENDA_DECLARADA', valorCentavos: 400000 }),
    ),
  );
  const user = userEvent.setup();
  const { queryClient } = abrirPagina(
    '/solicitacoes/1042',
    simularTitular(() => ({
      rendaComprovadaMascarada: comRenda
        ? titular.rendaComprovadaMascarada
        : null,
    })),
  );
  expect(
    screen.queryByRole('button', { name: 'Mostrar Renda comprovada' }),
  ).not.toBeInTheDocument();
  await user.click(
    await screen.findByRole('button', { name: 'Mostrar Renda declarada' }),
  );
  expect(await screen.findByText('R$ 4.000,00')).toBeVisible();
  comRenda = true;
  await act(() =>
    queryClient.refetchQueries({ queryKey: queryKeys.solicitacao('1042') }),
  );
  expect(
    await screen.findByRole('button', { name: 'Mostrar Renda comprovada' }),
  ).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Mostrar Renda declarada' }),
  ).toBeVisible();
  expect(screen.queryByText('R$ 4.000,00')).not.toBeInTheDocument();
});

it('ordena as versões do documento e oferece abertura apenas para arquivo disponível', async () => {
  const documento = titular.documentos[0]!;
  const versao = documento.versoes[0]!;
  const arquivo = versao.arquivos[0]!;
  abrirPagina(
    '/solicitacoes/1042/documentos',
    simularTitular(() => ({
      documentos: [
        {
          ...documento,
          versoes: [
            {
              ...versao,
              numero: 1,
              arquivos: [
                { ...arquivo, nomeOriginal: 'antigo.pdf', disponivel: false },
              ],
            },
            {
              ...versao,
              versaoDocumentoId: '82',
              numero: 2,
              arquivos: [
                { ...arquivo, arquivoId: '67', nomeOriginal: 'atual.pdf' },
              ],
            },
          ],
        },
      ],
    })),
  );
  const atual = (await screen.findByText('atual.pdf')).closest<HTMLElement>(
    '.linha-arquivo',
  )!;
  const anterior = screen
    .getByText('antigo.pdf')
    .closest<HTMLElement>('.linha-arquivo')!;
  expect(
    atual.compareDocumentPosition(anterior) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(atual).toHaveTextContent(/Versão 2.*· atual/);
  expect(anterior).toHaveTextContent(/Versão 1.*· substituída/);
  expect(within(atual).getByRole('button', { name: 'Abrir' })).toBeEnabled();
  expect(
    within(anterior).queryByRole('button', { name: 'Abrir' }),
  ).not.toBeInTheDocument();
});

it.each([
  ['tipo incorreto', 'image/png', '%PDF'],
  ['conteúdo vazio', 'application/pdf', ''],
])('S27 com %s não abre o arquivo', async (_cenario, tipo, corpo) => {
  simularDownload(tipo, corpo);
  const { criarUrl } = simularUrlsBlob();
  const abrir = vi.spyOn(window, 'open').mockReturnValue(null);
  try {
    const user = userEvent.setup();
    iniciar('/solicitacoes/1042/documentos');
    await user.click(
      (await screen.findAllByRole('button', { name: 'Abrir' }))[0]!,
    );
    expect(
      await screen.findByText('Não foi possível concluir a operação.'),
    ).toBeVisible();
    expect(criarUrl).not.toHaveBeenCalled();
    expect(abrir).not.toHaveBeenCalled();
  } finally {
    abrir.mockRestore();
    vi.unstubAllGlobals();
  }
});

it('sair de Documentos cancela o download pendente sem abrir outra aba', async () => {
  const pedidoRecebido = adiar<AbortSignal>();
  const resposta = adiar();
  const respostaLiberada = adiar();
  server.use(
    http.get(
      '*/api/v1/solicitacoes/:id/arquivos/:arquivoId',
      async ({ request }) => {
        pedidoRecebido.resolver(request.signal);
        await resposta.promessa;
        respostaLiberada.resolver();
        return new HttpResponse('%PDF', {
          headers: { 'Content-Type': 'application/pdf' },
        });
      },
    ),
  );
  const { criarUrl } = simularUrlsBlob();
  const abrir = vi.spyOn(window, 'open').mockReturnValue(null);
  try {
    const user = userEvent.setup();
    iniciar('/solicitacoes/1042/documentos');
    await user.click(
      (await screen.findAllByRole('button', { name: 'Abrir' }))[0]!,
    );
    const sinal = await pedidoRecebido.promessa;
    await user.click(screen.getByRole('link', { name: 'Resumo' }));
    expect(
      await screen.findByRole('heading', { name: 'Seu pedido' }),
    ).toBeVisible();
    expect(sinal.aborted).toBe(true);
    await act(async () => {
      resposta.resolver();
      await respostaLiberada.promessa;
    });
    expect(criarUrl).not.toHaveBeenCalled();
    expect(abrir).not.toHaveBeenCalled();
  } finally {
    resposta.resolver();
    abrir.mockRestore();
    vi.unstubAllGlobals();
  }
});

it('avisa quando a proposta vence, exibe o horário de Brasília e marca o andamento atual', async () => {
  abrirPagina(
    '/solicitacoes/1042',
    simularTitular(() => ({
      status: 'APROVADA',
      proposta: {
        valorCentavos: 3000000,
        taxaMensal: '0.01',
        parcelas: 24,
        parcelaRegularCentavos: 141220,
        ultimaParcelaCentavos: 141231,
        maiorParcelaCentavos: 141231,
        jurosCentavos: 389291,
        totalCentavos: 3389291,
        venceEm: '2026-12-18T02:30:00.000Z',
        vencida: true,
      },
    })),
  );
  expect(await screen.findByText('Proposta vencida')).toBeVisible();
  expect(
    screen.getByText(/O prazo terminou em 17\/12\/2026 · 23h30/),
  ).toBeVisible();
  const andamento = screen
    .getByRole('heading', { name: 'Andamento' })
    .closest('section')!;
  const marcos = within(andamento).getAllByRole('listitem');
  expect(marcos.at(-1)).toHaveAttribute('aria-current', 'step');
  expect(marcos[0]).not.toHaveAttribute('aria-current');
});

it('recusa o detalhe quando S03 responde com o id de outro pedido', async () => {
  abrirPagina(
    '/solicitacoes/1042',
    simularTitular(() => ({ id: '9' })),
  );
  expect(
    await screen.findByText('Não foi possível concluir a operação.'),
  ).toBeVisible();
  expect(
    screen.queryByRole('heading', { name: 'Seu pedido' }),
  ).not.toBeInTheDocument();
});

it('o protocolo do envio aparece somente no pedido correspondente', async () => {
  const router = iniciar('/simular');
  await screen.findByRole('heading', { name: 'Simular crédito' });
  await act(() =>
    router.navigate('/solicitacoes/1042', { state: { protocoloEnviado: '7' } }),
  );
  expect(
    await screen.findByRole('heading', { name: 'Seu pedido' }),
  ).toBeVisible();
  expect(screen.queryByText(/Solicitação enviada/)).not.toBeInTheDocument();
});
