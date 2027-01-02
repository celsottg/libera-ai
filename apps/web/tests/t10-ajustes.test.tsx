import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { focusManager, notifyManager } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { afterEach, expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { apiExample } from './msw/examples';
import { createMockServer, mockContexto } from './msw/server';
import { detalheSchema } from '../src/features/solicitacoes/model/respostas';

const server = createMockServer();
afterEach(() => focusManager.setFocused(undefined));
const exemplo = detalheSchema.parse(apiExample('S03', 200, 'responsavel').body);
if (exemplo.visao !== 'RESPONSAVEL')
  throw new Error('Use a visão do analista.');
const pedido = {
  ...exemplo,
  conferencia: null,
  rendaComprovadaMascarada: null,
};
const url = '*/api/v1/solicitacoes/1042';

it.each([
  ['analise/inicio', 'Iniciar análise', 'Iniciando…'],
  ['analise/pausas', 'Pausar', 'Pausando…'],
  ['analise/retomadas', 'Retomar análise', 'Retomando…'],
  ['risco', 'Salvar risco', 'Salvando…'],
  ['conferencias-renda', 'Registrar conferência', 'Registrando…'],
] as const)(
  '%s indica o envio só no botão acionado',
  async (rota, botao, rotulo) => {
    let liberar!: () => void;
    const espera = new Promise<void>((resolve) => {
      liberar = resolve;
    });
    const intervalo = pedido.relogio.ultimoIntervalo!;
    const detalhe =
      rota === 'analise/inicio'
        ? {
            ...pedido,
            status: 'SOLICITADA',
            relogio: { ultimoIntervalo: null, tempoAtivoMs: 0 },
          }
        : rota === 'analise/retomadas'
          ? {
              ...pedido,
              relogio: {
                ...pedido.relogio,
                ultimoIntervalo: {
                  ...intervalo,
                  encerradoEm: '2026-12-17T12:50:00.000Z',
                },
              },
            }
          : pedido;
    const metodo = rota === 'risco' ? http.put : http.post;
    server.use(
      mockContexto('analista'),
      http.get(url, () => HttpResponse.json(detalhe)),
      metodo(`${url}/${rota}`, async () => {
        await espera;
        return HttpResponse.json(
          { codigo: 'ERRO_INTERNO', mensagem: 'Erro fictício.' },
          { status: 500 },
        );
      }),
    );
    const usuario = userEvent.setup();
    render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
    if (rota === 'conferencias-renda')
      await usuario.type(
        await screen.findByLabelText('Renda mensal líquida comprovada'),
        '3900',
      );
    const controle = await screen.findByRole('button', { name: botao });
    const estado = screen.getByText(
      /Em contagem desde|Pausada desde|A contagem começa/,
    );
    const frase = estado.textContent;
    try {
      await usuario.click(controle);
      expect(
        await screen.findByRole('button', { name: rotulo }, { timeout: 400 }),
      ).toBeDisabled();
      expect(screen.getAllByRole('button', { busy: true })).toEqual([controle]);
      expect(estado.textContent).toBe(frase);
    } finally {
      liberar();
    }
    expect(await screen.findByRole('button', { name: botao })).toBeEnabled();
  },
);

it.each([
  ['analista', '/solicitacoes/1042', 'Justificativa'],
  ['analista', '/solicitacoes/1042/documentos', 'Documentos'],
  ['cliente', '/solicitacoes/1042', 'Resumo'],
] as const)(
  'falha ao voltar à janela mantém o foco em %s %s',
  async (perfil, rota, nome) => {
    let falhar = false;
    server.use(
      mockContexto(perfil),
      http.get(url, () =>
        falhar
          ? HttpResponse.json(
              { codigo: 'SERVICO_INDISPONIVEL', mensagem: 'Falha fictícia.' },
              { status: 503 },
            )
          : HttpResponse.json(
              perfil === 'analista'
                ? pedido
                : apiExample('S03', 200, 'titular').body,
            ),
      ),
    );
    render(createApp({ initialEntry: rota }).element);
    const controle =
      nome === 'Justificativa'
        ? await screen.findByLabelText(nome)
        : await screen.findByRole('link', { name: nome });
    act(() => {
      controle.focus();
      focusManager.setFocused(false);
      falhar = true;
      focusManager.setFocused(true);
    });
    expect(
      await screen.findByText('Não foi possível concluir a operação.'),
    ).toBeVisible();
    expect(controle).toHaveFocus();
  },
);

it('comprovante alterado em segundo plano anuncia sem tirar o foco da justificativa', async () => {
  let mudou = false;
  server.use(
    mockContexto('analista'),
    http.get(url, () =>
      HttpResponse.json(
        mudou
          ? {
              ...pedido,
              versao: 8,
              documentos: pedido.documentos.map((doc) =>
                doc.categoria === 'RENDA'
                  ? {
                      ...doc,
                      versoes: doc.versoes.map((versao) => ({
                        ...versao,
                        versaoDocumentoId: '83',
                        numero: 2,
                      })),
                    }
                  : doc,
              ),
            }
          : pedido,
      ),
    ),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  const campo = await screen.findByLabelText('Justificativa');
  await usuario.type(campo, 'Texto fictício.');
  act(() => {
    focusManager.setFocused(false);
    mudou = true;
    focusManager.setFocused(true);
  });
  expect(await screen.findByText(/O comprovante mudou./)).toBeVisible();
  expect(campo).toHaveFocus();
  expect(campo).toHaveValue('Texto fictício.');
});

it('mostra a conferência vigente conforme a leitura mais nova', async () => {
  server.use(
    mockContexto('analista'),
    http.get(url, () => HttpResponse.json(pedido)),
    http.post(`${url}/conferencias-renda`, () =>
      HttpResponse.json({
        id: pedido.id,
        versao: pedido.versao + 1,
        conferencia: {
          versaoDocumentoId: '82',
          conferidaEm: '2026-12-17T12:50:00.000Z',
          excedeLimite: true,
        },
        minutaExcedeLimite: null,
      }),
    ),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.type(
    await screen.findByLabelText('Renda mensal líquida comprovada'),
    '3900',
  );
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar conferência' }),
  );
  expect(
    await screen.findByRole('button', { name: 'Registrar conferência' }),
  ).toBeEnabled();
  expect(
    screen.queryByRole('link', { name: 'Ir para a Decisão' }),
  ).not.toBeInTheDocument();
});

it.each([true, false])(
  'falha no S03 após Salvar risco com digitação ativa: %s',
  async (digitando) => {
    let salvar!: () => void;
    const espera = new Promise<void>((resolve) => {
      salvar = resolve;
    });
    let salvo = false;
    server.use(
      mockContexto('analista'),
      http.get(url, () =>
        salvo
          ? HttpResponse.json(
              {
                codigo: 'SERVICO_INDISPONIVEL',
                mensagem: 'Falha fictícia.',
              },
              { status: 503 },
            )
          : HttpResponse.json(pedido),
      ),
      http.put(`${url}/risco`, async () => {
        await espera;
        salvo = true;
        return HttpResponse.json({
          id: pedido.id,
          versao: pedido.versao + 1,
          risco: 'ALTO',
        });
      }),
    );
    const usuario = userEvent.setup();
    render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
    await usuario.selectOptions(
      await screen.findByLabelText('Nível de risco'),
      'ALTO',
    );
    await usuario.click(screen.getByRole('button', { name: 'Salvar risco' }));
    const campo = screen.getByLabelText('Justificativa');
    if (digitando) await usuario.type(campo, 'Texto fictício.');
    await act(async () => {
      salvar();
      await espera;
    });
    const aviso = await screen.findByText(
      'Não foi possível concluir a operação.',
    );
    expect(digitando ? campo : aviso.closest('[role="alert"]')).toHaveFocus();
  },
);

it('422 em Salvar risco marca a seleção sem tirar o foco de outro campo', async () => {
  let responder!: () => void;
  const espera = new Promise<void>((resolve) => {
    responder = resolve;
  });
  server.use(
    mockContexto('analista'),
    http.get(url, () => HttpResponse.json(pedido)),
    http.put(`${url}/risco`, async () => {
      await espera;
      return HttpResponse.json(
        {
          codigo: 'CAMPO_INVALIDO',
          mensagem: 'Revise o campo.',
          erros: [
            {
              campo: 'risco',
              codigo: 'CAMPO_INVALIDO',
              mensagem: 'Risco inválido.',
            },
          ],
        },
        { status: 422 },
      );
    }),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  const selecao = await screen.findByLabelText('Nível de risco');
  await usuario.selectOptions(selecao, 'ALTO');
  await usuario.click(screen.getByRole('button', { name: 'Salvar risco' }));
  const campo = screen.getByLabelText('Justificativa');
  await usuario.type(campo, 'Texto fictício.');
  await act(async () => {
    responder();
    await espera;
  });
  expect(await screen.findByText('Selecione um nível de risco.')).toBeVisible();
  expect(selecao).toHaveAttribute('aria-invalid', 'true');
  expect(campo).toHaveFocus();
});

it.each([true, false])(
  'aviso de renda confirmada respeita a seleção ativa: %s',
  async (selecionando) => {
    let responder!: () => void;
    const espera = new Promise<void>((resolve) => {
      responder = resolve;
    });
    let confirmada = false;
    const conferencia = {
      versaoDocumentoId: '82',
      conferidaEm: '2026-12-17T12:50:00.000Z',
      excedeLimite: true,
    };
    server.use(
      mockContexto('analista'),
      http.get(url, () =>
        HttpResponse.json(
          confirmada
            ? { ...pedido, conferencia, versao: pedido.versao + 1 }
            : pedido,
        ),
      ),
      http.post(`${url}/conferencias-renda`, async () => {
        await espera;
        confirmada = true;
        return HttpResponse.json({
          id: pedido.id,
          versao: pedido.versao + 1,
          conferencia,
          minutaExcedeLimite: null,
        });
      }),
    );
    const usuario = userEvent.setup();
    render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
    await usuario.type(
      await screen.findByLabelText('Renda mensal líquida comprovada'),
      '3900',
    );
    await usuario.click(
      screen.getByRole('button', { name: 'Registrar conferência' }),
    );
    const selecao = screen.getByLabelText('Nível de risco');
    if (selecionando) act(() => selecao.focus());
    notifyManager.setScheduler((notificar) => setTimeout(notificar, 80));
    try {
      await act(async () => {
        responder();
        await espera;
      });
      const aviso = await screen.findByText(
        'Renda conferida · pedido acima do limite',
      );
      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: 'Registrar nova conferência' }),
        ).toBeEnabled(),
      );
      expect(
        selecionando ? selecao : aviso.closest('[role="alert"]'),
      ).toHaveFocus();
    } finally {
      notifyManager.setScheduler((notificar) => setTimeout(notificar, 0));
    }
  },
);

it('resultado incerto sem conferência nova mantém o digitado, mesmo se a versão subiu', async () => {
  let enviada = false;
  const comConferencia = {
    ...pedido,
    conferencia: {
      versaoDocumentoId: '82',
      conferidaEm: '2026-12-17T12:45:00.000Z',
      excedeLimite: false,
    },
    rendaComprovadaMascarada: 'R$ ••••,••',
  };
  server.use(
    mockContexto('analista'),
    http.get(url, () =>
      HttpResponse.json(
        enviada
          ? {
              ...comConferencia,
              versao: pedido.versao + 1,
            }
          : comConferencia,
      ),
    ),
    http.post(`${url}/conferencias-renda`, () => {
      enviada = true;
      return HttpResponse.error();
    }),
  );
  const usuario = userEvent.setup();
  render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
  await usuario.click(
    await screen.findByRole('button', { name: 'Registrar nova conferência' }),
  );
  await usuario.type(
    screen.getByLabelText('Renda mensal líquida comprovada'),
    '3900',
  );
  await usuario.type(screen.getByLabelText('Justificativa'), 'Texto fictício.');
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar conferência' }),
  );

  expect(
    await screen.findByText(/Não foi possível confirmar a ação/),
  ).toBeVisible();
  expect(screen.getByLabelText('Justificativa')).toHaveValue('Texto fictício.');
  expect(screen.getByLabelText('Renda mensal líquida comprovada')).toHaveValue(
    'R$ 3.900,00',
  );
});
