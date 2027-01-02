import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import { createApp } from '../src/app/App';
import { apiExample } from './msw/examples';
import { createMockServer, mockContexto } from './msw/server';

const server = createMockServer();
const exemplo = apiExample('S03', 200, 'responsavel').body as Record<
  string,
  unknown
>;

it('S11 acima do limite mostra aviso com link para Decisão e não guarda valores privados', async () => {
  let registrada = false;
  let corpoEnviado: unknown;
  const antes = {
    ...exemplo,
    conferencia: null,
    rendaComprovadaMascarada: null,
  };
  const conferencia = {
    versaoDocumentoId: '82',
    conferidaEm: '2026-12-17T12:50:00.000Z',
    excedeLimite: true,
  };
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json(
        registrada
          ? {
              ...antes,
              versao: 8,
              conferencia,
              rendaComprovadaMascarada: 'R$ ••••,••',
            }
          : antes,
      ),
    ),
    http.post(
      '*/api/v1/solicitacoes/1042/conferencias-renda',
      async ({ request }) => {
        corpoEnviado = await request.json();
        registrada = true;
        return HttpResponse.json({
          id: '1042',
          versao: 8,
          conferencia,
          minutaExcedeLimite: true,
        });
      },
    ),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/solicitacoes/1042' });
  render(app.element);
  await usuario.type(
    await screen.findByLabelText('Renda mensal líquida comprovada'),
    '3900',
  );
  await usuario.type(
    screen.getByLabelText('Justificativa'),
    'Renda fictícia divergente',
  );
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar conferência' }),
  );
  expect(
    await screen.findByText(/Ajuste a oferta na aba Decisão\./),
  ).toBeVisible();
  await waitFor(() =>
    expect(screen.getByRole('alert', { name: '' })).toHaveFocus(),
  );
  expect(
    screen.getByRole('link', { name: 'Ir para a Decisão' }),
  ).toHaveAttribute('href', '/solicitacoes/1042/decisao');
  expect(corpoEnviado).toEqual({
    versao: 7,
    versaoDocumentoId: '82',
    rendaComprovadaCentavos: 390000,
    justificativa: 'Renda fictícia divergente',
  });
  await waitFor(() =>
    expect(
      screen.queryByDisplayValue('Renda fictícia divergente'),
    ).not.toBeInTheDocument(),
  );
  const cache = JSON.stringify({
    consultas: app.queryClient
      .getQueryCache()
      .getAll()
      .map((q) => q.state.data),
    mutacoes: app.queryClient
      .getMutationCache()
      .getAll()
      .map((m) => m.state),
  });
  expect(cache).not.toContain('390000');
  expect(cache).not.toContain('Renda fictícia divergente');
});

it('S11 sem justificativa mantém a renda e foca o campo quando a API exige', async () => {
  let corpoEnviado: unknown;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json({
        ...exemplo,
        conferencia: null,
        rendaComprovadaMascarada: null,
      }),
    ),
    http.post(
      '*/api/v1/solicitacoes/1042/conferencias-renda',
      async ({ request }) => {
        corpoEnviado = await request.json();
        return HttpResponse.json(
          {
            codigo: 'JUSTIFICATIVA_OBRIGATORIA',
            mensagem: 'Informe uma justificativa para a divergência de renda.',
          },
          { status: 422 },
        );
      },
    ),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  const renda = await screen.findByLabelText('Renda mensal líquida comprovada');
  await usuario.type(renda, '3900');
  const justificativa = screen.getByLabelText('Justificativa');
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar conferência' }),
  );
  await waitFor(() => expect(justificativa).toHaveFocus());
  expect(renda).toHaveValue('R$ 3.900,00');
  expect(justificativa).toHaveAttribute('aria-invalid', 'true');
  expect(corpoEnviado).toEqual({
    versao: 7,
    versaoDocumentoId: '82',
    rendaComprovadaCentavos: 390000,
  });
});

it('S11 com versão desatualizada preserva formulário se conferência e comprovante não mudaram', async () => {
  let leituras = 0;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () => {
      leituras++;
      return HttpResponse.json({
        ...exemplo,
        versao: leituras === 1 ? 7 : 8,
        conferencia: null,
        rendaComprovadaMascarada: null,
      });
    }),
    http.post('*/api/v1/solicitacoes/1042/conferencias-renda', () =>
      HttpResponse.json(
        { codigo: 'VERSAO_DESATUALIZADA', mensagem: 'Pedido atualizado.' },
        { status: 409 },
      ),
    ),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.type(
    await screen.findByLabelText('Renda mensal líquida comprovada'),
    '3900',
  );
  await usuario.type(screen.getByLabelText('Justificativa'), 'Texto fictício');
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar conferência' }),
  );
  expect(
    await screen.findByText('O pedido mudou. Confira os dados atuais.'),
  ).toBeVisible();
  expect(screen.getByLabelText('Renda mensal líquida comprovada')).toHaveValue(
    'R$ 3.900,00',
  );
  expect(screen.getByLabelText('Justificativa')).toHaveValue('Texto fictício');
  expect(leituras).toBe(2);
});

it('S11 em acesso negado apaga dados do pedido e cache', async () => {
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json({
        ...exemplo,
        conferencia: null,
        rendaComprovadaMascarada: null,
      }),
    ),
    http.post('*/api/v1/solicitacoes/1042/conferencias-renda', () =>
      HttpResponse.json(
        { codigo: 'ACESSO_NEGADO', mensagem: 'Acesso negado.' },
        { status: 403 },
      ),
    ),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/solicitacoes/1042' });
  render(app.element);
  await usuario.type(
    await screen.findByLabelText('Renda mensal líquida comprovada'),
    '3900',
  );
  await usuario.type(screen.getByLabelText('Justificativa'), 'Texto fictício');
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar conferência' }),
  );
  expect(await screen.findByText('Sem acesso a este pedido')).toBeVisible();
  expect(
    screen.queryByLabelText('Renda mensal líquida comprovada'),
  ).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue('Texto fictício')).not.toBeInTheDocument();
  expect(app.queryClient.getQueryData(['solicitacao', '1042'])).toBeUndefined();
});

it('resultado incerto com nova conferência apaga formulário e não reenvia', async () => {
  let envios = 0;
  const conferencia = {
    versaoDocumentoId: '82',
    conferidaEm: '2026-12-17T12:50:00.000Z',
    excedeLimite: true,
  };
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json(
        envios
          ? { ...exemplo, versao: 8, conferencia }
          : { ...exemplo, conferencia: null, rendaComprovadaMascarada: null },
      ),
    ),
    http.post('*/api/v1/solicitacoes/1042/conferencias-renda', () => {
      envios++;
      return HttpResponse.error();
    }),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.type(
    await screen.findByLabelText('Renda mensal líquida comprovada'),
    '3900',
  );
  await usuario.type(screen.getByLabelText('Justificativa'), 'Texto fictício');
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar conferência' }),
  );
  expect(
    await screen.findByText(
      'Não foi possível confirmar a ação. Confira o pedido atualizado.',
    ),
  ).toBeVisible();
  expect(
    screen.queryByLabelText('Renda mensal líquida comprovada'),
  ).not.toBeInTheDocument();
  expect(screen.queryByDisplayValue('Texto fictício')).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Registrar nova conferência' }),
  ).toBeVisible();
  expect(envios).toBe(1);
});

it('W3 clicar novamente na aba Análise durante S11 não perde resultado nem bloqueio', async () => {
  let liberar!: () => void;
  let chamado = false;
  let registrada = false;
  const espera = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  const conferencia = {
    versaoDocumentoId: '82',
    conferidaEm: '2026-12-17T12:50:00.000Z',
    excedeLimite: true,
  };
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json(
        registrada
          ? { ...exemplo, versao: 8, conferencia }
          : { ...exemplo, conferencia: null, rendaComprovadaMascarada: null },
      ),
    ),
    http.post('*/api/v1/solicitacoes/1042/conferencias-renda', async () => {
      chamado = true;
      await espera;
      registrada = true;
      return HttpResponse.json({
        id: '1042',
        versao: 8,
        conferencia,
        minutaExcedeLimite: true,
      });
    }),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.type(
    await screen.findByLabelText('Renda mensal líquida comprovada'),
    '3900',
  );
  await usuario.type(screen.getByLabelText('Justificativa'), 'Texto fictício');
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar conferência' }),
  );
  await waitFor(() => expect(chamado).toBe(true));
  await usuario.click(screen.getByRole('link', { name: /^Análise$/ }));
  await act(async () => {
    liberar();
    await espera;
  });
  expect(
    await screen.findByText(/Ajuste a oferta na aba Decisão/),
  ).toBeVisible();
  expect(screen.queryByDisplayValue('Texto fictício')).not.toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Registrar nova conferência' }),
  ).toBeEnabled();
});

it('W2 leitura antiga não sobrepõe a pausa confirmada', async () => {
  let leituras = 0;
  let pausou = false;
  let antigaRetornou = false;
  let liberar!: () => void;
  const leituraAntiga = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  const relogio = exemplo.relogio as {
    ultimoIntervalo: { intervaloId: string; iniciadoEm: string };
    tempoAtivoMs: number;
  };
  const fechado = {
    ...relogio.ultimoIntervalo,
    encerradoEm: '2026-12-17T12:50:00.000Z',
  };
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', async () => {
      leituras++;
      if (leituras === 2) {
        await leituraAntiga;
        antigaRetornou = true;
        return HttpResponse.json(exemplo);
      }
      return HttpResponse.json(
        pausou
          ? {
              ...exemplo,
              relogio: { ultimoIntervalo: fechado, tempoAtivoMs: 1200000 },
            }
          : exemplo,
      );
    }),
    http.post('*/api/v1/solicitacoes/1042/analise/pausas', () => {
      pausou = true;
      return HttpResponse.json({ intervalo: fechado, tempoAtivoMs: 1200000 });
    }),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/solicitacoes/1042' });
  render(app.element);
  await screen.findByRole('button', { name: /^Pausar$/ });
  void app.queryClient.refetchQueries({ queryKey: ['solicitacao', '1042'] });
  await waitFor(() => expect(leituras).toBe(2));
  await usuario.click(screen.getByRole('button', { name: /^Pausar$/ }));
  await waitFor(() => expect(leituras).toBeGreaterThanOrEqual(3));
  expect(
    await screen.findByRole('button', { name: 'Retomar análise' }),
  ).toBeVisible();
  await act(async () => {
    liberar();
    await leituraAntiga;
  });
  await waitFor(() => expect(antigaRetornou).toBe(true));
  expect(
    await screen.findByRole('button', { name: 'Retomar análise' }),
  ).toBeVisible();
  expect(
    screen.queryByRole('button', { name: /^Pausar$/ }),
  ).not.toBeInTheDocument();
});

it('W7 sucesso S11 apaga renda revelada mesmo se releitura falha', async () => {
  let gravada = false;
  const conferencia = {
    versaoDocumentoId: '82',
    conferidaEm: '2026-12-17T12:50:00.000Z',
    excedeLimite: true,
  };
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () =>
      gravada
        ? HttpResponse.json(
            { codigo: 'ERRO_INTERNO', mensagem: 'Falha fictícia.' },
            { status: 500 },
          )
        : HttpResponse.json(exemplo),
    ),
    http.post('*/api/v1/solicitacoes/1042/revelacoes', () =>
      HttpResponse.json({ campo: 'RENDA_COMPROVADA', valorCentavos: 456789 }),
    ),
    http.post('*/api/v1/solicitacoes/1042/conferencias-renda', () => {
      gravada = true;
      return HttpResponse.json({
        id: '1042',
        versao: 8,
        conferencia,
        minutaExcedeLimite: true,
      });
    }),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.click(
    await screen.findByRole('button', { name: 'Mostrar Renda comprovada' }),
  );
  expect(await screen.findByText(/4\.567,89/)).toBeVisible();
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar nova conferência' }),
  );
  await usuario.type(
    screen.getByLabelText('Renda mensal líquida comprovada'),
    '3900',
  );
  await usuario.type(
    screen.getByLabelText('Justificativa'),
    'Divergência fictícia',
  );
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar conferência' }),
  );
  await waitFor(() => expect(gravada).toBe(true));
  await waitFor(() =>
    expect(screen.queryByText(/4\.567,89/)).not.toBeInTheDocument(),
  );
});

it('W7 descarta revelação de renda pendente após uma nova conferência', async () => {
  let liberar!: () => void;
  let recebida = false;
  let gravada = false;
  const espera = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  const conferencia = {
    versaoDocumentoId: '82',
    conferidaEm: '2026-12-17T12:30:00.000Z',
    excedeLimite: true,
  };
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json(
        gravada ? { ...exemplo, versao: 8, conferencia } : exemplo,
      ),
    ),
    http.post('*/api/v1/solicitacoes/1042/revelacoes', async () => {
      recebida = true;
      await espera;
      return HttpResponse.json({
        campo: 'RENDA_COMPROVADA',
        valorCentavos: 456789,
      });
    }),
    http.post('*/api/v1/solicitacoes/1042/conferencias-renda', () => {
      gravada = true;
      return HttpResponse.json({
        id: '1042',
        versao: 8,
        conferencia,
        minutaExcedeLimite: true,
      });
    }),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.click(
    await screen.findByRole('button', { name: 'Mostrar Renda comprovada' }),
  );
  await waitFor(() => expect(recebida).toBe(true));
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar nova conferência' }),
  );
  await usuario.type(
    screen.getByLabelText('Renda mensal líquida comprovada'),
    '3900',
  );
  await usuario.type(
    screen.getByLabelText('Justificativa'),
    'Divergência fictícia',
  );
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar conferência' }),
  );
  await waitFor(() => expect(gravada).toBe(true));
  await act(async () => {
    liberar();
    await espera;
  });
  await waitFor(() =>
    expect(
      screen.getByRole('button', {
        name: /(?:Mostrar|Ocultar) Renda comprovada/,
      }),
    ).toBeEnabled(),
  );
  expect(screen.queryByText(/4\.567,89/)).not.toBeInTheDocument();
});

it('W4 escrita sobrevive à troca de aba e atualiza o pedido ao voltar', async () => {
  let envios = 0;
  let iniciada = false;
  let liberar!: () => void;
  const espera = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  const intervalo = {
    intervaloId: '90',
    iniciadoEm: '2026-12-17T12:50:00.000Z',
    encerradoEm: null,
  };
  const inicial = {
    ...exemplo,
    status: 'SOLICITADA',
    risco: null,
    conferencia: null,
    rendaComprovadaMascarada: null,
    relogio: { ultimoIntervalo: null, tempoAtivoMs: 0 },
  };
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json(
        iniciada
          ? {
              ...inicial,
              status: 'EM_ANALISE',
              versao: 8,
              relogio: { ultimoIntervalo: intervalo, tempoAtivoMs: 0 },
            }
          : inicial,
      ),
    ),
    http.post('*/api/v1/solicitacoes/1042/analise/inicio', async () => {
      envios++;
      await espera;
      iniciada = true;
      return HttpResponse.json({
        id: '1042',
        status: 'EM_ANALISE',
        versao: 8,
        intervalo,
      });
    }),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.click(
    await screen.findByRole('button', { name: 'Iniciar análise' }),
  );
  await waitFor(() => expect(envios).toBe(1));
  await usuario.click(screen.getByRole('link', { name: /^Documentos$/ }));
  await usuario.click(screen.getByRole('link', { name: /^Análise$/ }));
  await act(async () => {
    liberar();
    await espera;
  });
  expect(await screen.findByRole('button', { name: /^Pausar$/ })).toBeVisible();
  expect(envios).toBe(1);
});

it('S11 com documento alterado prioriza aviso do comprovante e preserva justificativa', async () => {
  let alterado = false;
  let leituras = 0;
  const inicial = {
    ...exemplo,
    conferencia: null,
    rendaComprovadaMascarada: null,
  };
  const alteradoDetalhe = structuredClone(inicial) as typeof inicial & {
    documentos: Array<{
      categoria: string;
      versoes: Array<Record<string, unknown>>;
    }>;
  };
  const renda = alteradoDetalhe.documentos.find(
    (documento) => documento.categoria === 'RENDA',
  )!;
  renda.versoes.push({
    ...renda.versoes[0],
    versaoDocumentoId: '83',
    numero: 2,
  });
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () => {
      leituras++;
      return HttpResponse.json(
        alterado ? { ...alteradoDetalhe, versao: 8 } : inicial,
      );
    }),
    http.post('*/api/v1/solicitacoes/1042/conferencias-renda', () => {
      alterado = true;
      return HttpResponse.json(
        { codigo: 'VERSAO_DESATUALIZADA', mensagem: 'Pedido atualizado.' },
        { status: 409 },
      );
    }),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.type(
    await screen.findByLabelText('Renda mensal líquida comprovada'),
    '3900',
  );
  await usuario.type(screen.getByLabelText('Justificativa'), 'Texto fictício');
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar conferência' }),
  );
  expect(
    await screen.findByText(
      'O comprovante mudou. Confira a versão atual antes de registrar.',
    ),
  ).toBeVisible();
  expect(
    screen.queryByText('O pedido mudou. Confira os dados atuais.'),
  ).not.toBeInTheDocument();
  expect(screen.getByLabelText('Renda mensal líquida comprovada')).toHaveValue(
    '',
  );
  expect(screen.getByLabelText('Justificativa')).toHaveValue('Texto fictício');
  expect(screen.getByLabelText('Comprovante conferido')).toHaveValue('83');
  expect(leituras).toBe(2);
});

it('S11 evidência inválida pede nova seleção sem apagar renda e justificativa', async () => {
  let leituras = 0;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () => {
      leituras++;
      return HttpResponse.json({
        ...exemplo,
        conferencia: null,
        rendaComprovadaMascarada: null,
      });
    }),
    http.post('*/api/v1/solicitacoes/1042/conferencias-renda', () =>
      HttpResponse.json(
        { codigo: 'EVIDENCIA_INVALIDA', mensagem: 'Evidência inválida.' },
        { status: 422 },
      ),
    ),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.type(
    await screen.findByLabelText('Renda mensal líquida comprovada'),
    '3900',
  );
  await usuario.type(screen.getByLabelText('Justificativa'), 'Texto fictício');
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar conferência' }),
  );
  expect(
    await screen.findByText(
      'Selecione o comprovante de novo antes de registrar.',
    ),
  ).toBeVisible();
  expect(screen.getByLabelText('Comprovante conferido')).toHaveValue('');
  expect(screen.getByLabelText('Renda mensal líquida comprovada')).toHaveValue(
    'R$ 3.900,00',
  );
  expect(screen.getByLabelText('Justificativa')).toHaveValue('Texto fictício');
  expect(
    screen.getByRole('button', { name: 'Registrar conferência' }),
  ).toBeDisabled();
  await usuario.selectOptions(
    screen.getByLabelText('Comprovante conferido'),
    '82',
  );
  expect(
    screen.getByRole('button', { name: 'Registrar conferência' }),
  ).toBeEnabled();
  expect(leituras).toBe(2);
});

it('W8 relógio é timer sem anúncio por segundo e formulário precede dados no HTML', async () => {
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json({
        ...exemplo,
        conferencia: null,
        rendaComprovadaMascarada: null,
      }),
    ),
  );
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  const timer = await screen.findByRole('timer');
  expect(timer).not.toHaveAttribute('aria-live', 'polite');
  expect(
    timer.closest('section')?.querySelector('[role="status"]'),
  ).toHaveTextContent('Em contagem desde');
  const risco = screen.getByRole('heading', { name: 'Risco' });
  const conferencia = screen.getByRole('heading', {
    name: 'Conferência de renda',
  });
  const dados = screen.getByRole('heading', { name: 'Dados do cliente' });
  expect(
    risco.compareDocumentPosition(conferencia) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    conferencia.compareDocumentPosition(dados) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it('W1 salvar risco não reinicia a contagem da consulta em andamento', async () => {
  let agora = 1_800_000_000_000;
  const relogio = vi.spyOn(Date, 'now').mockImplementation(() => agora);
  let leituras = 0;
  let liberar!: () => void;
  const espera = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', async () => {
      leituras++;
      if (leituras > 1) {
        await espera;
        return HttpResponse.json({
          ...exemplo,
          versao: 8,
          risco: 'ALTO',
          relogio: { ...(exemplo.relogio as object), tempoAtivoMs: 1800000 },
        });
      }
      return HttpResponse.json(exemplo);
    }),
    http.put('*/api/v1/solicitacoes/1042/risco', () =>
      HttpResponse.json({ id: '1042', versao: 8, risco: 'ALTO' }),
    ),
  );
  try {
    const usuario = userEvent.setup();
    render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
    expect(await screen.findByRole('timer')).toHaveTextContent('00:20:00');
    agora += 600000;
    await waitFor(
      () => expect(screen.getByRole('timer')).toHaveTextContent('00:30:00'),
      { timeout: 3000 },
    );
    await usuario.selectOptions(
      screen.getByLabelText('Nível de risco'),
      'ALTO',
    );
    await usuario.click(screen.getByRole('button', { name: 'Salvar risco' }));
    await waitFor(() => expect(leituras).toBe(2));
    expect(screen.getByRole('timer')).toHaveTextContent('00:30:00');
    await act(async () => {
      liberar();
      await espera;
    });
    expect(await screen.findByText('Risco salvo.')).toBeVisible();
    expect(screen.getByRole('timer')).toHaveTextContent('00:30:00');
    agora -= 3600000;
    await new Promise<void>((resolve) => setTimeout(resolve, 1100));
    expect(screen.getByRole('timer')).toHaveTextContent('00:30:00');
  } finally {
    liberar();
    relogio.mockRestore();
  }
});

it.each([
  ['SOLICITADA', ['Iniciar análise', 'Transferir']],
  [
    'EM_ANALISE',
    ['Pausar', 'Salvar risco', 'Registrar conferência', 'Transferir'],
  ],
  ['PENDENTE_DOCUMENTACAO', ['Transferir']],
  ['APROVADA', ['Transferir']],
  ['REPROVADA', []],
  ['CONTRATADA', []],
  ['CANCELADA', []],
] as const)(
  'ações visíveis para %s seguem o estado do pedido',
  async (status, esperadas) => {
    const detalhe = {
      ...exemplo,
      status,
      conferencia: null,
      rendaComprovadaMascarada: null,
      relogio:
        status === 'SOLICITADA'
          ? { ultimoIntervalo: null, tempoAtivoMs: 0 }
          : exemplo.relogio,
    };
    server.use(
      mockContexto('analista'),
      http.get('*/api/v1/solicitacoes/1042', () => HttpResponse.json(detalhe)),
    );
    render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
    await screen.findByRole('heading', { name: 'Solicitação #1042' });
    for (const nome of [
      'Iniciar análise',
      'Pausar',
      'Retomar análise',
      'Salvar risco',
      'Registrar conferência',
      'Transferir',
    ]) {
      const botao = screen.queryByRole('button', {
        name: new RegExp(`^${nome}$`),
      });
      if ((esperadas as readonly string[]).includes(nome))
        expect(botao, `${status}: ${nome}`).toBeVisible();
      else expect(botao, `${status}: ${nome}`).not.toBeInTheDocument();
    }
  },
);

it('CSRF inválido em Pausar anuncia uma vez e devolve foco ao botão', async () => {
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () => HttpResponse.json(exemplo)),
    http.post('*/api/v1/solicitacoes/1042/analise/pausas', () =>
      HttpResponse.json(
        { codigo: 'CSRF_INVALIDO', mensagem: 'Sessão atualizada.' },
        { status: 403 },
      ),
    ),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  const pausar = await screen.findByRole('button', { name: /^Pausar$/ });
  await usuario.click(pausar);
  expect(
    await screen.findByText('Por segurança, refaça a ação.'),
  ).toBeVisible();
  expect(screen.getAllByText('Por segurança, refaça a ação.')).toHaveLength(1);
  await waitFor(() => expect(pausar).toBeEnabled());
  expect(pausar).toHaveFocus();
});

it('trocar de aba apaga renda, justificativa e risco não salvo', async () => {
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () =>
      HttpResponse.json({
        ...exemplo,
        conferencia: null,
        rendaComprovadaMascarada: null,
      }),
    ),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/solicitacoes/1042' });
  render(app.element);
  await usuario.type(
    await screen.findByLabelText('Renda mensal líquida comprovada'),
    '3900',
  );
  await usuario.type(screen.getByLabelText('Justificativa'), 'Texto fictício');
  await usuario.selectOptions(screen.getByLabelText('Nível de risco'), 'ALTO');
  await usuario.click(screen.getByRole('link', { name: /^Documentos$/ }));
  await usuario.click(screen.getByRole('link', { name: /^Análise$/ }));
  expect(
    await screen.findByLabelText('Renda mensal líquida comprovada'),
  ).toHaveValue('');
  expect(screen.getByLabelText('Justificativa')).toHaveValue('');
  expect(screen.getByLabelText('Nível de risco')).toHaveValue('MEDIO');
  const cache = JSON.stringify(
    app.queryClient
      .getQueryCache()
      .getAll()
      .map((q) => q.state.data),
  );
  expect(cache).not.toContain('390000');
  expect(cache).not.toContain('Texto fictício');
});

const casosDeAcao = [
  {
    nome: 'iniciar',
    rota: 'analise/inicio',
    metodo: 'post',
    botao: 'Iniciar análise',
  },
  { nome: 'pausar', rota: 'analise/pausas', metodo: 'post', botao: 'Pausar' },
  {
    nome: 'retomar',
    rota: 'analise/retomadas',
    metodo: 'post',
    botao: 'Retomar análise',
  },
  { nome: 'risco', rota: 'risco', metodo: 'put', botao: 'Salvar risco' },
  {
    nome: 'renda',
    rota: 'conferencias-renda',
    metodo: 'post',
    botao: 'Registrar conferência',
  },
] as const;

for (const caso of casosDeAcao) {
  for (const status of [500, 503] as const) {
    it(`${caso.nome}: ${status} conhecido mantém dados e anuncia no cartão`, async () => {
      let envios = 0;
      const intervalo = (
        exemplo.relogio as { ultimoIntervalo: Record<string, unknown> }
      ).ultimoIntervalo;
      const detalhe = {
        ...exemplo,
        status: caso.nome === 'iniciar' ? 'SOLICITADA' : 'EM_ANALISE',
        conferencia: null,
        rendaComprovadaMascarada: null,
        relogio:
          caso.nome === 'iniciar'
            ? { ultimoIntervalo: null, tempoAtivoMs: 0 }
            : caso.nome === 'retomar'
              ? {
                  ultimoIntervalo: {
                    ...intervalo,
                    encerradoEm: '2026-12-17T12:50:00.000Z',
                  },
                  tempoAtivoMs: 1200000,
                }
              : exemplo.relogio,
      };
      const metodo = caso.metodo === 'put' ? http.put : http.post;
      server.use(
        mockContexto('analista'),
        http.get('*/api/v1/solicitacoes/1042', () =>
          HttpResponse.json(detalhe),
        ),
        metodo(`*/api/v1/solicitacoes/1042/${caso.rota}`, () => {
          envios++;
          return HttpResponse.json(
            {
              codigo: status === 500 ? 'ERRO_INTERNO' : 'SERVICO_INDISPONIVEL',
              mensagem: 'Falha fictícia.',
            },
            { status },
          );
        }),
      );
      const usuario = userEvent.setup();
      render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
      if (caso.nome === 'risco')
        await usuario.selectOptions(
          await screen.findByLabelText('Nível de risco'),
          'ALTO',
        );
      if (caso.nome === 'renda') {
        await usuario.type(
          await screen.findByLabelText('Renda mensal líquida comprovada'),
          '3900',
        );
        await usuario.type(
          screen.getByLabelText('Justificativa'),
          'Texto fictício',
        );
      }
      await usuario.click(
        await screen.findByRole('button', {
          name: new RegExp(`^${caso.botao}$`),
        }),
      );
      const aviso = await screen.findByText(
        'Não foi possível concluir a operação.',
      );
      expect(aviso).toBeVisible();
      expect(aviso.closest('[role="alert"]')).toHaveFocus();
      expect(envios).toBe(1);
      if (caso.nome === 'renda') {
        expect(screen.getByLabelText('Justificativa')).toHaveValue(
          'Texto fictício',
        );
        expect(
          screen.getByLabelText('Renda mensal líquida comprovada'),
        ).toHaveValue('R$ 3.900,00');
      }
    });
  }
}

for (const caso of casosDeAcao) {
  for (const status of [403, 404] as const) {
    it(`${caso.nome}: ${status} remove o pedido e seus dados`, async () => {
      const intervalo = (
        exemplo.relogio as { ultimoIntervalo: Record<string, unknown> }
      ).ultimoIntervalo;
      const detalhe = {
        ...exemplo,
        status: caso.nome === 'iniciar' ? 'SOLICITADA' : 'EM_ANALISE',
        conferencia: null,
        rendaComprovadaMascarada: null,
        relogio:
          caso.nome === 'iniciar'
            ? { ultimoIntervalo: null, tempoAtivoMs: 0 }
            : caso.nome === 'retomar'
              ? {
                  ultimoIntervalo: {
                    ...intervalo,
                    encerradoEm: '2026-12-17T12:50:00.000Z',
                  },
                  tempoAtivoMs: 1200000,
                }
              : exemplo.relogio,
      };
      const metodo = caso.metodo === 'put' ? http.put : http.post;
      const falha = () =>
        HttpResponse.json(
          {
            codigo: status === 403 ? 'ACESSO_NEGADO' : 'NAO_ENCONTRADO',
            mensagem: 'Falha fictícia.',
          },
          { status },
        );
      let recusado = false;
      server.use(
        mockContexto('analista'),
        http.get('*/api/v1/solicitacoes/1042', () =>
          recusado ? falha() : HttpResponse.json(detalhe),
        ),
        metodo(`*/api/v1/solicitacoes/1042/${caso.rota}`, () => {
          recusado = true;
          return falha();
        }),
      );
      const usuario = userEvent.setup();
      const app = createApp({ initialEntry: '/solicitacoes/1042' });
      render(app.element);
      if (caso.nome === 'risco')
        await usuario.selectOptions(
          await screen.findByLabelText('Nível de risco'),
          'ALTO',
        );
      if (caso.nome === 'renda') {
        await usuario.type(
          await screen.findByLabelText('Renda mensal líquida comprovada'),
          '3900',
        );
        await usuario.type(
          screen.getByLabelText('Justificativa'),
          'Texto fictício',
        );
      }
      await usuario.click(
        await screen.findByRole('button', {
          name: new RegExp(`^${caso.botao}$`),
        }),
      );
      expect(
        await screen.findByText(
          status === 403 ? 'Sem acesso a este pedido' : 'Pedido não encontrado',
        ),
      ).toBeVisible();
      expect(
        screen.queryByRole('heading', { name: 'Solicitação #1042' }),
      ).not.toBeInTheDocument();
      expect(
        app.queryClient.getQueryData(['solicitacao', '1042']),
      ).toBeUndefined();
      if (status === 404)
        expect(
          screen.getAllByRole('link', { name: /Fila/ }).length,
        ).toBeGreaterThan(0);
    });
  }
}

for (const caso of casosDeAcao) {
  for (const modo of ['estado', 'incerto'] as const) {
    it(`${caso.nome}: ${modo} relê uma vez e não reenvia`, async () => {
      let envios = 0;
      let leituras = 0;
      const intervalo = (
        exemplo.relogio as { ultimoIntervalo: Record<string, unknown> }
      ).ultimoIntervalo;
      const detalhe = {
        ...exemplo,
        status: caso.nome === 'iniciar' ? 'SOLICITADA' : 'EM_ANALISE',
        conferencia: null,
        rendaComprovadaMascarada: null,
        relogio:
          caso.nome === 'iniciar'
            ? { ultimoIntervalo: null, tempoAtivoMs: 0 }
            : caso.nome === 'retomar'
              ? {
                  ultimoIntervalo: {
                    ...intervalo,
                    encerradoEm: '2026-12-17T12:50:00.000Z',
                  },
                  tempoAtivoMs: 1200000,
                }
              : exemplo.relogio,
      };
      const metodo = caso.metodo === 'put' ? http.put : http.post;
      server.use(
        mockContexto('analista'),
        http.get('*/api/v1/solicitacoes/1042', () => {
          leituras++;
          return HttpResponse.json(detalhe);
        }),
        metodo(`*/api/v1/solicitacoes/1042/${caso.rota}`, () => {
          envios++;
          return modo === 'estado'
            ? HttpResponse.json(
                { codigo: 'ESTADO_INVALIDO', mensagem: 'Estado alterado.' },
                { status: 409 },
              )
            : HttpResponse.error();
        }),
      );
      const usuario = userEvent.setup();
      render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
      if (caso.nome === 'risco')
        await usuario.selectOptions(
          await screen.findByLabelText('Nível de risco'),
          'ALTO',
        );
      if (caso.nome === 'renda') {
        await usuario.type(
          await screen.findByLabelText('Renda mensal líquida comprovada'),
          '3900',
        );
        await usuario.type(
          screen.getByLabelText('Justificativa'),
          'Texto fictício',
        );
      }
      await usuario.click(
        await screen.findByRole('button', {
          name: new RegExp(`^${caso.botao}$`),
        }),
      );
      const aviso = await screen.findByText(
        modo === 'estado'
          ? 'Esta ação não está mais disponível.'
          : 'Não foi possível confirmar a ação. Confira o pedido atualizado.',
      );
      expect(aviso).toBeVisible();
      expect(aviso.closest('[role="alert"]')).toHaveFocus();
      expect(envios).toBe(1);
      expect(leituras).toBe(2);
      if (caso.nome === 'renda')
        expect(screen.getByLabelText('Justificativa')).toHaveValue(
          'Texto fictício',
        );
    });
  }
}

for (const caso of casosDeAcao) {
  it(`${caso.nome}: conflito de versão ou intervalo relê e anuncia`, async () => {
    let leituras = 0;
    const intervalo = (
      exemplo.relogio as { ultimoIntervalo: Record<string, unknown> }
    ).ultimoIntervalo;
    const detalhe = {
      ...exemplo,
      status: caso.nome === 'iniciar' ? 'SOLICITADA' : 'EM_ANALISE',
      conferencia: null,
      rendaComprovadaMascarada: null,
      relogio:
        caso.nome === 'iniciar'
          ? { ultimoIntervalo: null, tempoAtivoMs: 0 }
          : caso.nome === 'retomar'
            ? {
                ultimoIntervalo: {
                  ...intervalo,
                  encerradoEm: '2026-12-17T12:50:00.000Z',
                },
                tempoAtivoMs: 1200000,
              }
            : exemplo.relogio,
    };
    const intervaloMudou = caso.nome === 'pausar' || caso.nome === 'retomar';
    const metodo = caso.metodo === 'put' ? http.put : http.post;
    server.use(
      mockContexto('analista'),
      http.get('*/api/v1/solicitacoes/1042', () => {
        leituras++;
        return HttpResponse.json(detalhe);
      }),
      metodo(`*/api/v1/solicitacoes/1042/${caso.rota}`, () =>
        HttpResponse.json(
          {
            codigo: intervaloMudou
              ? 'INTERVALO_ALTERADO'
              : 'VERSAO_DESATUALIZADA',
            mensagem: 'Atualizado.',
          },
          { status: 409 },
        ),
      ),
    );
    const usuario = userEvent.setup();
    render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
    if (caso.nome === 'risco')
      await usuario.selectOptions(
        await screen.findByLabelText('Nível de risco'),
        'ALTO',
      );
    if (caso.nome === 'renda') {
      await usuario.type(
        await screen.findByLabelText('Renda mensal líquida comprovada'),
        '3900',
      );
      await usuario.type(
        screen.getByLabelText('Justificativa'),
        'Texto fictício',
      );
    }
    await usuario.click(
      await screen.findByRole('button', {
        name: new RegExp(`^${caso.botao}$`),
      }),
    );
    const aviso = await screen.findByText(
      intervaloMudou
        ? 'A contagem mudou. Confira o tempo atual.'
        : 'O pedido mudou. Confira os dados atuais.',
    );
    expect(aviso.closest('[role="alert"]')).toHaveFocus();
    expect(leituras).toBe(2);
  });
}

for (const caso of casosDeAcao) {
  it(`${caso.nome}: CAMPO_INVALIDO marca campos visíveis ou avisa no cartão`, async () => {
    const intervalo = (
      exemplo.relogio as { ultimoIntervalo: Record<string, unknown> }
    ).ultimoIntervalo;
    const detalhe = {
      ...exemplo,
      status: caso.nome === 'iniciar' ? 'SOLICITADA' : 'EM_ANALISE',
      conferencia: null,
      rendaComprovadaMascarada: null,
      relogio:
        caso.nome === 'iniciar'
          ? { ultimoIntervalo: null, tempoAtivoMs: 0 }
          : caso.nome === 'retomar'
            ? {
                ultimoIntervalo: {
                  ...intervalo,
                  encerradoEm: '2026-12-17T12:50:00.000Z',
                },
                tempoAtivoMs: 1200000,
              }
            : exemplo.relogio,
    };
    const metodo = caso.metodo === 'put' ? http.put : http.post;
    const campos =
      caso.nome === 'risco'
        ? ['risco']
        : caso.nome === 'renda'
          ? ['versaoDocumentoId', 'rendaComprovadaCentavos', 'justificativa']
          : ['versao'];
    server.use(
      mockContexto('analista'),
      http.get('*/api/v1/solicitacoes/1042', () => HttpResponse.json(detalhe)),
      metodo(`*/api/v1/solicitacoes/1042/${caso.rota}`, () =>
        HttpResponse.json(
          {
            codigo: 'CAMPO_INVALIDO',
            mensagem: 'Revise os dados informados.',
            erros: campos.map((campo) => ({
              campo,
              codigo: 'CAMPO_INVALIDO',
              mensagem: 'Inválido.',
            })),
          },
          { status: 422 },
        ),
      ),
    );
    const usuario = userEvent.setup();
    render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
    if (caso.nome === 'risco')
      await usuario.selectOptions(
        await screen.findByLabelText('Nível de risco'),
        'ALTO',
      );
    if (caso.nome === 'renda') {
      await usuario.type(
        await screen.findByLabelText('Renda mensal líquida comprovada'),
        '3900',
      );
      await usuario.type(
        screen.getByLabelText('Justificativa'),
        'Texto fictício',
      );
    }
    await usuario.click(
      await screen.findByRole('button', {
        name: new RegExp(`^${caso.botao}$`),
      }),
    );
    if (caso.nome === 'risco')
      await waitFor(() =>
        expect(screen.getByLabelText('Nível de risco')).toHaveAttribute(
          'aria-invalid',
          'true',
        ),
      );
    else if (caso.nome === 'renda') {
      await waitFor(() =>
        expect(screen.getByLabelText('Comprovante conferido')).toHaveAttribute(
          'aria-invalid',
          'true',
        ),
      );
      expect(
        screen.getByLabelText('Renda mensal líquida comprovada'),
      ).toHaveAttribute('aria-invalid', 'true');
      expect(screen.getByLabelText('Justificativa')).toHaveAttribute(
        'aria-invalid',
        'true',
      );
    } else
      expect(
        await screen.findByText('Revise os dados informados.'),
      ).toBeVisible();
  });
}

it('uma escrita bloqueia outras ações até a releitura, sem antecipar a pausa', async () => {
  let liberarEscrita!: () => void;
  let liberarLeitura!: () => void;
  let envios = 0;
  let leituras = 0;
  const escrita = new Promise<void>((resolve) => {
    liberarEscrita = resolve;
  });
  const leitura = new Promise<void>((resolve) => {
    liberarLeitura = resolve;
  });
  const intervalo = (
    exemplo.relogio as { ultimoIntervalo: Record<string, unknown> }
  ).ultimoIntervalo;
  const fechado = { ...intervalo, encerradoEm: '2026-12-17T12:50:00.000Z' };
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', async () => {
      leituras++;
      if (leituras > 1) {
        await leitura;
        return HttpResponse.json({
          ...exemplo,
          relogio: { ultimoIntervalo: fechado, tempoAtivoMs: 1200000 },
        });
      }
      return HttpResponse.json(exemplo);
    }),
    http.post('*/api/v1/solicitacoes/1042/analise/pausas', async () => {
      envios++;
      await escrita;
      return HttpResponse.json({ intervalo: fechado, tempoAtivoMs: 1200000 });
    }),
    http.put('*/api/v1/solicitacoes/1042/risco', () => {
      envios++;
      return HttpResponse.json({ id: '1042', versao: 8, risco: 'ALTO' });
    }),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.selectOptions(
    await screen.findByLabelText('Nível de risco'),
    'ALTO',
  );
  await usuario.click(screen.getByRole('button', { name: /^Pausar$/ }));
  await waitFor(() => expect(envios).toBe(1));
  expect(screen.getByRole('button', { name: 'Pausando…' })).toBeDisabled();
  expect(
    screen.queryByRole('button', { name: 'Retomar análise' }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Salvar risco' })).toBeDisabled();
  await act(async () => {
    liberarEscrita();
    await escrita;
  });
  await waitFor(() => expect(leituras).toBe(2));
  expect(
    screen.getByRole('button', { name: 'Retomar análise' }),
  ).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Salvar risco' })).toBeDisabled();
  await act(async () => {
    liberarLeitura();
    await leitura;
  });
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Retomar análise' }),
    ).toBeEnabled(),
  );
  expect(envios).toBe(1);
});

for (const caso of casosDeAcao) {
  it(`${caso.nome}: CSRF inválido mantém dados e mostra aviso único`, async () => {
    const intervalo = (
      exemplo.relogio as { ultimoIntervalo: Record<string, unknown> }
    ).ultimoIntervalo;
    const detalhe = {
      ...exemplo,
      status: caso.nome === 'iniciar' ? 'SOLICITADA' : 'EM_ANALISE',
      conferencia: null,
      rendaComprovadaMascarada: null,
      relogio:
        caso.nome === 'iniciar'
          ? { ultimoIntervalo: null, tempoAtivoMs: 0 }
          : caso.nome === 'retomar'
            ? {
                ultimoIntervalo: {
                  ...intervalo,
                  encerradoEm: '2026-12-17T12:50:00.000Z',
                },
                tempoAtivoMs: 1200000,
              }
            : exemplo.relogio,
    };
    const metodo = caso.metodo === 'put' ? http.put : http.post;
    server.use(
      mockContexto('analista'),
      http.get('*/api/v1/solicitacoes/1042', () => HttpResponse.json(detalhe)),
      metodo(`*/api/v1/solicitacoes/1042/${caso.rota}`, () =>
        HttpResponse.json(
          { codigo: 'CSRF_INVALIDO', mensagem: 'Sessão atualizada.' },
          { status: 403 },
        ),
      ),
    );
    const usuario = userEvent.setup();
    render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
    if (caso.nome === 'risco')
      await usuario.selectOptions(
        await screen.findByLabelText('Nível de risco'),
        'ALTO',
      );
    if (caso.nome === 'renda') {
      await usuario.type(
        await screen.findByLabelText('Renda mensal líquida comprovada'),
        '3900',
      );
      await usuario.type(
        screen.getByLabelText('Justificativa'),
        'Texto fictício',
      );
    }
    const botao = await screen.findByRole('button', {
      name: new RegExp(`^${caso.botao}$`),
    });
    await usuario.click(botao);
    expect(
      await screen.findByText('Por segurança, refaça a ação.'),
    ).toBeVisible();
    expect(screen.getAllByText('Por segurança, refaça a ação.')).toHaveLength(
      1,
    );
    await waitFor(() => expect(botao).toBeEnabled());
    expect(botao).toHaveFocus();
    if (caso.nome === 'renda')
      expect(screen.getByLabelText('Justificativa')).toHaveValue(
        'Texto fictício',
      );
  });
}

it('risco acompanha releituras sem edição, preserva escolha local e a descarta após salvar', async () => {
  let detalhe = {
    ...exemplo,
    nomeCliente: 'Cliente fictício inicial',
    versao: 7,
    risco: 'MEDIO',
  };
  let enviado: unknown;
  server.use(
    mockContexto('analista'),
    http.get('*/api/v1/solicitacoes/1042', () => HttpResponse.json(detalhe)),
    http.put('*/api/v1/solicitacoes/1042/risco', async ({ request }) => {
      enviado = await request.json();
      detalhe = {
        ...detalhe,
        nomeCliente: 'Cliente fictício salvo',
        versao: 10,
        risco: 'ALTO',
      };
      return HttpResponse.json({ id: '1042', versao: 10, risco: 'ALTO' });
    }),
  );
  const usuario = userEvent.setup();
  const app = createApp({ initialEntry: '/solicitacoes/1042' });
  render(app.element);
  const risco = await screen.findByLabelText('Nível de risco');
  expect(risco).toHaveValue('MEDIO');
  detalhe = {
    ...detalhe,
    nomeCliente: 'Cliente fictício primeiro',
    versao: 8,
    risco: 'BAIXO',
  };
  await act(async () => {
    await app.queryClient.refetchQueries({ queryKey: ['solicitacao', '1042'] });
  });
  await screen.findByText('Cliente fictício primeiro');
  expect(risco).toHaveValue('BAIXO');
  await usuario.selectOptions(risco, 'ALTO');
  detalhe = {
    ...detalhe,
    nomeCliente: 'Cliente fictício segundo',
    versao: 9,
    risco: 'MEDIO',
  };
  await act(async () => {
    await app.queryClient.refetchQueries({ queryKey: ['solicitacao', '1042'] });
  });
  await screen.findByText('Cliente fictício segundo');
  expect(risco).toHaveValue('ALTO');
  await usuario.click(screen.getByRole('button', { name: 'Salvar risco' }));
  expect(await screen.findByText('Risco salvo.')).toBeVisible();
  expect(enviado).toEqual({ versao: 9, risco: 'ALTO' });
  detalhe = {
    ...detalhe,
    nomeCliente: 'Cliente fictício terceiro',
    versao: 11,
    risco: 'BAIXO',
  };
  await act(async () => {
    await app.queryClient.refetchQueries({ queryKey: ['solicitacao', '1042'] });
  });
  await screen.findByText('Cliente fictício terceiro');
  expect(risco).toHaveValue('BAIXO');
});
