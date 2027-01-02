// Provas do Revisor da T10.
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app/App';
import { apiExample } from './msw/examples';
import { createMockServer, mockContexto } from './msw/server';

const server = createMockServer();
const exemplo = apiExample('S03', 200, 'responsavel').body as Record<
  string,
  unknown
> & {
  relogio: { ultimoIntervalo: Record<string, unknown>; tempoAtivoMs: number };
  documentos: Array<{
    categoria: string;
    versoes: Array<Record<string, unknown>>;
  }>;
};
const semConferencia = {
  ...exemplo,
  conferencia: null,
  rendaComprovadaMascarada: null,
};
const url = '*/api/v1/solicitacoes/1042';
const nova = {
  versaoDocumentoId: '82',
  conferidaEm: '2026-12-17T12:50:00.000Z',
  excedeLimite: true,
};
const TEXTO = 'Segredo fictício zebra';
// renda digitada: R$ 7.654,32; revelada: R$ 4.567,89
const PRIVADOS = [/zebra/i, /765432/, /7\.?654,32/, /456789/, /4\.?567,89/];

const registros: string[] = [];
function texto(valor: unknown) {
  const vistos = new WeakSet<object>();
  return (
    JSON.stringify(valor, (_, v) => {
      if (v instanceof Error)
        return { m: v.message, s: v.stack, c: v.cause, ...v };
      if (typeof v === 'bigint') return String(v);
      if (v && typeof v === 'object') {
        if (vistos.has(v)) return;
        vistos.add(v);
      }
      return v;
    }) ?? String(valor)
  );
}
beforeEach(() => {
  registros.length = 0;
  for (const nivel of ['log', 'info', 'warn', 'error', 'debug'] as const)
    vi.spyOn(console, nivel).mockImplementation((...args) => {
      registros.push(args.map(texto).join(' '));
    });
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => vi.restoreAllMocks());

function varrer(app: ReturnType<typeof createApp>, comDom: boolean) {
  const lugares: Record<string, string> = {
    console: registros.join('\n'),
    consultas: texto(
      app.queryClient
        .getQueryCache()
        .getAll()
        .map((q) => [q.queryKey, q.state, q.meta]),
    ),
    mutacoes: texto(
      app.queryClient
        .getMutationCache()
        .getAll()
        .map((m) => m.state),
    ),
    endereco: location.href + document.title,
    historico: texto(history.state),
    rota: texto(app.router?.state?.location),
    armazenamento: texto({ ...localStorage }) + texto({ ...sessionStorage }),
    cookies: document.cookie,
    avisos: [...document.querySelectorAll('[role=alert],[role=status]')]
      .map((e) => e.outerHTML)
      .join('\n'),
  };
  if (comDom)
    lugares.tela =
      document.body.innerHTML +
      [...document.querySelectorAll('input,textarea')]
        .map((e) => (e as HTMLInputElement).value)
        .join('\n');
  for (const [lugar, conteudo] of Object.entries(lugares))
    for (const privado of PRIVADOS)
      expect(conteudo, `${lugar} guarda ${privado}`).not.toMatch(privado);
}

const erro = (status: number, codigo: string, extra = {}) =>
  HttpResponse.json(
    { codigo, mensagem: `Detalhe ${TEXTO} 765432`, ...extra },
    { status },
  );
const desfechos: Array<
  [string, () => Response | Promise<Response>, boolean, number]
> = [
  // nome, resposta, a escrita confirmou no servidor, leitura depois
  [
    '200',
    () =>
      HttpResponse.json({
        id: '1042',
        versao: 8,
        conferencia: nova,
        minutaExcedeLimite: true,
      }),
    true,
    200,
  ],
  [
    '200 com releitura 500',
    () =>
      HttpResponse.json({
        id: '1042',
        versao: 8,
        conferencia: nova,
        minutaExcedeLimite: true,
      }),
    true,
    500,
  ],
  [
    '200 malformado',
    () =>
      HttpResponse.json({
        id: '1042',
        rendaComprovadaCentavos: 765432,
        justificativa: TEXTO,
      }),
    true,
    200,
  ],
  [
    '200 sem JSON',
    () => new HttpResponse(TEXTO + ' 765432', { status: 200 }),
    true,
    200,
  ],
  ['rede', () => HttpResponse.error(), true, 200],
  ['rede sem gravação', () => HttpResponse.error(), false, 200],
  ['rede e releitura 500', () => HttpResponse.error(), true, 500],
  ['502', () => new HttpResponse(TEXTO, { status: 502 }), true, 200],
  ['500', () => erro(500, 'ERRO_INTERNO'), false, 200],
  ['503', () => erro(503, 'SERVICO_INDISPONIVEL'), false, 200],
  ['401', () => erro(401, 'NAO_AUTENTICADO'), false, 200],
  ['403 CSRF', () => erro(403, 'CSRF_INVALIDO'), false, 200],
  ['403', () => erro(403, 'ACESSO_NEGADO'), false, 200],
  ['404', () => erro(404, 'NAO_ENCONTRADO'), false, 404],
  ['409 versão', () => erro(409, 'VERSAO_DESATUALIZADA'), false, 200],
  ['409 estado', () => erro(409, 'ESTADO_INVALIDO'), false, 200],
  ['409 documento', () => erro(409, 'DOCUMENTO_SUPERADO'), false, 200],
  ['422 evidência', () => erro(422, 'EVIDENCIA_INVALIDA'), false, 200],
  [
    '422 justificativa',
    () => erro(422, 'JUSTIFICATIVA_OBRIGATORIA'),
    false,
    200,
  ],
  [
    '422 campo',
    () =>
      erro(422, 'CAMPO_INVALIDO', {
        erros: [
          { campo: 'justificativa', mensagem: TEXTO },
          { campo: 'rendaComprovadaCentavos', mensagem: '765432' },
        ],
      }),
    false,
    200,
  ],
  ['400', () => erro(400, 'REQUISICAO_INVALIDA'), false, 200],
  ['415', () => erro(415, 'TIPO_NAO_ACEITO'), false, 200],
];

async function preencher(usuario: ReturnType<typeof userEvent.setup>) {
  await usuario.type(
    await screen.findByLabelText('Renda mensal líquida comprovada'),
    '7654,32',
  );
  await usuario.type(screen.getByLabelText('Justificativa'), TEXTO);
}
const registrar = () =>
  screen.getByRole('button', { name: 'Registrar conferência' });

describe('sigilo de S11', () => {
  it.each(desfechos)(
    '%s: nada privado fora do formulário, e nada na tela depois de sair da aba',
    async (nome, resposta, gravou, leitura) => {
      let enviada = false;
      server.use(
        mockContexto('analista'),
        http.get(url, () =>
          enviada && leitura !== 200
            ? erro(
                leitura,
                leitura === 404 ? 'NAO_ENCONTRADO' : 'ERRO_INTERNO',
                { mensagem: 'Falha fictícia.' },
              )
            : HttpResponse.json(
                enviada && gravou
                  ? { ...exemplo, versao: 8, conferencia: nova }
                  : exemplo,
              ),
        ),
        http.post(`${url}/revelacoes`, () =>
          HttpResponse.json({
            campo: 'RENDA_COMPROVADA',
            valorCentavos: 456789,
          }),
        ),
        http.post(`${url}/conferencias-renda`, () => {
          enviada = true;
          return resposta();
        }),
      );
      const usuario = userEvent.setup();
      const app = createApp({ initialEntry: '/solicitacoes/1042' });
      render(app.element);
      await usuario.click(
        await screen.findByRole('button', { name: 'Mostrar Renda comprovada' }),
      );
      expect(await screen.findByText(/4\.567,89/)).toBeVisible();
      await usuario.click(
        screen.getByRole('button', { name: 'Registrar nova conferência' }),
      );
      await preencher(usuario);
      await usuario.click(registrar());
      await waitFor(() => expect(enviada).toBe(true));
      await act(() => new Promise((r) => setTimeout(r, 250)));
      await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
      varrer(app, false);
      // sucesso e incerto apagam a renda revelada
      if (gravou || nome.startsWith('rede'))
        expect(screen.queryByText(/4\.567,89/)).not.toBeInTheDocument();
      if (gravou && leitura === 200) varrer(app, true);
      const docs = screen.queryByRole('link', { name: /^Documentos$/ });
      if (docs) await usuario.click(docs);
      const analise = screen.queryByRole('link', { name: /^Análise$/ });
      if (analise) await usuario.click(analise);
      await waitFor(() => {
        expect(app.queryClient.isFetching()).toBe(0);
        expect(screen.queryByDisplayValue(TEXTO)).not.toBeInTheDocument();
      });
      varrer(app, true);
      cleanup();
      varrer(app, true);
    },
  );

  it('formulário e campos pedem que o navegador não guarde', async () => {
    server.use(
      mockContexto('analista'),
      http.get(url, () => HttpResponse.json(semConferencia)),
    );
    render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
    const renda = await screen.findByLabelText(
      'Renda mensal líquida comprovada',
    );
    expect(renda.closest('form')).toHaveAttribute('autocomplete', 'off');
    expect(renda).toHaveAttribute('autocomplete', 'off');
    expect(screen.getByLabelText('Justificativa')).toHaveAttribute(
      'autocomplete',
      'off',
    );
    expect(screen.getByLabelText('Justificativa')).not.toHaveAttribute(
      'maxlength',
    );
  });
});

describe('tempo', () => {
  it('pausada, ao voltar à aba minutos depois, mostra o mesmo tempo', async () => {
    const real = Date.now();
    const relogio = vi.spyOn(Date, 'now').mockReturnValue(real);
    let leituras = 0;
    server.use(
      mockContexto('analista'),
      http.get(url, async () => {
        if (++leituras > 1) await new Promise(() => undefined);
        return HttpResponse.json({
          ...semConferencia,
          relogio: { ultimoIntervalo: fechado, tempoAtivoMs: 1200000 },
        });
      }),
    );
    const usuario = userEvent.setup();
    abrir();
    await usuario.click(
      await screen.findByRole('link', { name: /^Documentos$/ }),
    );
    relogio.mockReturnValue(real + 600000);
    await usuario.click(screen.getByRole('link', { name: /^Análise$/ }));
    expect(await screen.findByRole('timer')).toHaveTextContent('00:20:00');
  });

  it('depois de pausar, o tempo é o da resposta, sem somar o que passou desde a leitura antiga', async () => {
    const real = Date.now();
    const relogio = vi.spyOn(Date, 'now').mockReturnValue(real);
    let leituras = 0;
    const retomado = {
      ultimoIntervalo: {
        intervaloId: '99',
        iniciadoEm: '2026-12-17T13:00:00.000Z',
        encerradoEm: null,
      },
      tempoAtivoMs: 1200000,
    };
    const pausado = {
      ultimoIntervalo: {
        ...exemplo.relogio.ultimoIntervalo,
        encerradoEm: '2026-12-17T12:50:00.000Z',
      },
      tempoAtivoMs: 1200000,
    };
    server.use(
      mockContexto('analista'),
      http.get(url, async () => {
        if (++leituras > 1) await new Promise(() => undefined);
        return HttpResponse.json({ ...semConferencia, relogio: pausado });
      }),
      http.post(`${url}/analise/retomadas`, () =>
        HttpResponse.json({
          intervalo: retomado.ultimoIntervalo,
          tempoAtivoMs: 1200000,
        }),
      ),
    );
    const usuario = userEvent.setup();
    render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
    const botao = await screen.findByRole('button', {
      name: 'Retomar análise',
    });
    relogio.mockReturnValue(real + 600000);
    await usuario.click(botao);
    await waitFor(() => expect(leituras).toBe(2));
    await screen.findByRole('button', { name: /^Paus/ });
    expect(screen.getByRole('timer')).toHaveTextContent('00:20:00');
  });
});

describe('foco do resultado', () => {
  it('risco salvo enquanto a pessoa escreve a justificativa não tira o foco do campo', async () => {
    let liberar!: () => void;
    const espera = new Promise<void>((r) => (liberar = r));
    server.use(
      mockContexto('analista'),
      http.get(url, () => HttpResponse.json(semConferencia)),
      http.put(`${url}/risco`, async () => {
        await espera;
        return HttpResponse.json({ id: '1042', versao: 7, risco: 'MEDIO' });
      }),
    );
    const usuario = userEvent.setup();
    render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
    await usuario.click(
      await screen.findByRole('button', { name: 'Salvar risco' }),
    );
    const campo = screen.getByLabelText('Justificativa');
    await usuario.type(campo, 'Texto');
    await act(async () => {
      liberar();
      await espera;
    });
    expect(await screen.findByText('Risco salvo.')).toBeVisible();
    expect(campo).toHaveFocus();
  });

  it('422 de S11 não tira o foco de quem já foi a outro campo', async () => {
    const p = pendente();
    server.use(
      mockContexto('analista'),
      http.get(url, () => HttpResponse.json(semConferencia)),
      http.post(`${url}/conferencias-renda`, async () => {
        await p.espera;
        return erro(422, 'JUSTIFICATIVA_OBRIGATORIA');
      }),
    );
    const usuario = userEvent.setup();
    abrir();
    await usuario.type(
      await screen.findByLabelText('Renda mensal líquida comprovada'),
      '3900',
    );
    await usuario.click(registrar());
    const risco = screen.getByLabelText('Nível de risco');
    act(() => risco.focus());
    await p.soltar();
    await waitFor(() =>
      expect(screen.getByLabelText('Justificativa')).toHaveAttribute(
        'aria-invalid',
        'true',
      ),
    );
    expect(risco).toHaveFocus();
  });

  it('409 em Pausar anuncia só depois da releitura e leva o foco ao aviso', async () => {
    let liberar!: () => void;
    const espera = new Promise<void>((r) => (liberar = r));
    let leituras = 0;
    server.use(
      mockContexto('analista'),
      http.get(url, async () => {
        if (++leituras > 1) await espera;
        return HttpResponse.json(semConferencia);
      }),
      http.post(`${url}/analise/pausas`, () => erro(409, 'INTERVALO_ALTERADO')),
    );
    const usuario = userEvent.setup();
    render(createApp({ initialEntry: '/solicitacoes/1042' }).element);
    await usuario.click(
      await screen.findByRole('button', { name: /^Pausar$/ }),
    );
    await waitFor(() => expect(leituras).toBe(2));
    expect(screen.queryByText(/A contagem mudou/)).not.toBeInTheDocument();
    await act(async () => {
      liberar();
      await espera;
    });
    const aviso = await screen.findByText(
      'A contagem mudou. Confira o tempo atual.',
    );
    expect(aviso.closest('[tabindex]')).toHaveFocus();
    // nova ação apaga o aviso anterior
    await usuario.selectOptions(
      screen.getByLabelText('Nível de risco'),
      'ALTO',
    );
    server.use(
      http.put(`${url}/risco`, () => new Promise<never>(() => undefined)),
    );
    await usuario.click(screen.getByRole('button', { name: /^Salv/ }));
    expect(screen.queryByText(/A contagem mudou/)).not.toBeInTheDocument();
  });
});

function pendente() {
  let liberar!: () => void;
  const espera = new Promise<void>((r) => (liberar = r));
  return {
    espera,
    soltar: () =>
      act(async () => {
        liberar();
        await espera;
      }),
  };
}
const fechado = {
  ...exemplo.relogio.ultimoIntervalo,
  encerradoEm: '2026-12-17T12:50:00.000Z',
};
const abrir = (rota = '/solicitacoes/1042') => {
  const app = createApp({ initialEntry: rota });
  render(app.element);
  return app;
};
const pausou = () =>
  HttpResponse.json({ intervalo: fechado, tempoAtivoMs: 1200000 });
const reler = (app: ReturnType<typeof createApp>) =>
  app.queryClient.refetchQueries({ queryKey: ['solicitacao', '1042'] });

describe('concorrência na tela', () => {
  it('pausa confirmada não sobrepõe um intervalo mais novo já lido', async () => {
    const p = pendente();
    let leituras = 0;
    const mais = {
      ...semConferencia,
      relogio: {
        ultimoIntervalo: {
          intervaloId: '99',
          iniciadoEm: '2026-12-17T13:00:00.000Z',
          encerradoEm: null,
        },
        tempoAtivoMs: 1200000,
      },
    };
    server.use(
      mockContexto('analista'),
      http.get(url, async () => {
        leituras++;
        if (leituras > 2) await new Promise(() => undefined);
        return HttpResponse.json(leituras === 1 ? semConferencia : mais);
      }),
      http.post(`${url}/analise/pausas`, async () => {
        await p.espera;
        return pausou();
      }),
    );
    const usuario = userEvent.setup();
    const app = abrir();
    await usuario.click(
      await screen.findByRole('button', { name: /^Pausar$/ }),
    );
    await act(() => reler(app));
    expect(await screen.findByText(/10h00/)).toBeVisible();
    await p.soltar();
    await waitFor(() => expect(leituras).toBe(3));
    expect(screen.getByText(/Em contagem desde .*10h00/)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: /^Retom/ }),
    ).not.toBeInTheDocument();
  });

  it('pausa confirmada não muda um pedido que já saiu de Em análise', async () => {
    const p = pendente();
    let leituras = 0;
    server.use(
      mockContexto('analista'),
      http.get(url, async () => {
        leituras++;
        if (leituras > 2) await new Promise(() => undefined);
        return HttpResponse.json(
          leituras === 1
            ? semConferencia
            : {
                ...semConferencia,
                status: 'PENDENTE_DOCUMENTACAO',
                relogio: {
                  ...exemplo.relogio,
                  tempoAtivoMs: 2400000,
                  ultimoIntervalo: {
                    ...fechado,
                    encerradoEm: '2026-12-17T13:10:00.000Z',
                  },
                },
              },
        );
      }),
      http.post(`${url}/analise/pausas`, async () => {
        await p.espera;
        return pausou();
      }),
    );
    const usuario = userEvent.setup();
    const app = abrir();
    await usuario.click(
      await screen.findByRole('button', { name: /^Pausar$/ }),
    );
    await act(() => reler(app));
    await waitFor(() =>
      expect(screen.getByRole('timer')).toHaveTextContent('00:40:00'),
    );
    await p.soltar();
    await waitFor(() => expect(leituras).toBe(3));
    expect(screen.getByRole('timer')).toHaveTextContent('00:40:00');
  });

  it('W3: clicar na aba atual durante S11 mantém o digitado e o bloqueio', async () => {
    const p = pendente();
    server.use(
      mockContexto('analista'),
      http.get(url, () => HttpResponse.json(semConferencia)),
      http.post(`${url}/conferencias-renda`, async () => {
        await p.espera;
        return erro(500, 'ERRO_INTERNO');
      }),
    );
    const usuario = userEvent.setup();
    abrir();
    await preencher(usuario);
    await usuario.click(registrar());
    await usuario.click(screen.getByRole('link', { name: /^Análise$/ }));
    expect(screen.getByLabelText('Justificativa')).toHaveValue(TEXTO);
    expect(screen.getByRole('button', { name: /^Regist/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^Pausar$/ })).toBeDisabled();
    await p.soltar();
    expect(
      await screen.findByText('Não foi possível concluir a operação.'),
    ).toBeVisible();
    expect(screen.getByLabelText('Justificativa')).toHaveValue(TEXTO);
  });

  it.each([
    ['rede', () => HttpResponse.error()],
    ['409', () => erro(409, 'INTERVALO_ALTERADO')],
    ['404', () => erro(404, 'NAO_ENCONTRADO')],
    ['CSRF', () => erro(403, 'CSRF_INVALIDO')],
  ] as const)(
    'W4: %s com a aba trocada relê sem mexer na tela atual',
    async (nome, resposta) => {
      const p = pendente();
      let leituras = 0,
        respondeu = false;
      server.use(
        mockContexto('analista'),
        http.get(url, () => {
          leituras++;
          return HttpResponse.json(semConferencia);
        }),
        http.post(`${url}/analise/pausas`, async () => {
          await p.espera;
          respondeu = true;
          return resposta();
        }),
      );
      const usuario = userEvent.setup();
      const app = abrir();
      await usuario.click(
        await screen.findByRole('button', { name: /^Pausar$/ }),
      );
      await usuario.click(screen.getByRole('link', { name: /^Documentos$/ }));
      await waitFor(() => expect(app.queryClient.isFetching()).toBe(0));
      const antes = leituras;
      await p.soltar();
      await waitFor(() => expect(respondeu).toBe(true));
      if (nome !== 'CSRF')
        await waitFor(() => expect(leituras).toBe(antes + 1));
      await act(() => new Promise((r) => setTimeout(r, 100)));
      expect(
        screen.getByRole('heading', { name: 'Solicitação #1042' }),
      ).toBeVisible();
      expect(
        app.queryClient.getQueryData(['solicitacao', '1042']),
      ).toBeDefined();
      expect(
        screen.queryByText('Por segurança, refaça a ação.'),
      ).not.toBeInTheDocument();
    },
  );

  it('W5: releitura de fundo não bloqueia ações nem campos', async () => {
    let leituras = 0;
    server.use(
      mockContexto('analista'),
      http.get(url, async () => {
        if (++leituras > 1) await new Promise(() => undefined);
        return HttpResponse.json(semConferencia);
      }),
    );
    const app = abrir();
    await screen.findByRole('button', { name: /^Pausar$/ });
    act(() => void reler(app));
    await waitFor(() => expect(leituras).toBe(2));
    for (const nome of [
      /^Pausar$/,
      /^Salvar risco$/,
      /^Registrar conferência$/,
      /^Transferir$/,
    ])
      expect(screen.getByRole('button', { name: nome })).toBeEnabled();
    expect(screen.getByLabelText('Justificativa')).toBeEnabled();
  });

  it('com a leitura em falha, as ações ficam bloqueadas', async () => {
    let leituras = 0;
    server.use(
      mockContexto('analista'),
      http.get(url, () =>
        ++leituras > 1
          ? erro(503, 'SERVICO_INDISPONIVEL', { mensagem: 'Falha fictícia.' })
          : HttpResponse.json(semConferencia),
      ),
    );
    const app = abrir();
    await screen.findByRole('button', { name: /^Pausar$/ });
    await act(() => reler(app));
    await screen.findByText('Não foi possível concluir a operação.');
    for (const nome of [
      /^Pausar$/,
      /^Salvar risco$/,
      /^Registrar conferência$/,
      /^Transferir$/,
    ])
      expect(screen.getByRole('button', { name: nome })).toBeDisabled();
  });

  it('S11 confirmado apaga o formulário mesmo se a releitura falhar', async () => {
    let gravada = false;
    server.use(
      mockContexto('analista'),
      http.get(url, () =>
        gravada
          ? erro(500, 'ERRO_INTERNO', { mensagem: 'Falha fictícia.' })
          : HttpResponse.json(semConferencia),
      ),
      http.post(`${url}/conferencias-renda`, () => {
        gravada = true;
        return HttpResponse.json({
          id: '1042',
          versao: 8,
          conferencia: nova,
          minutaExcedeLimite: null,
        });
      }),
    );
    const usuario = userEvent.setup();
    abrir();
    await preencher(usuario);
    await usuario.click(registrar());
    await screen.findByText('Não foi possível concluir a operação.');
    expect(screen.queryByDisplayValue(TEXTO)).not.toBeInTheDocument();
    expect(screen.queryByDisplayValue(/7\.654,32/)).not.toBeInTheDocument();
  });
});

const comConferencia = {
  ...exemplo,
  conferencia: {
    ...nova,
    conferidaEm: '2026-12-17T12:45:00.000Z',
    excedeLimite: false,
  },
};
const abrirNova = async (usuario: ReturnType<typeof userEvent.setup>) => {
  await usuario.click(
    await screen.findByRole('button', { name: 'Registrar nova conferência' }),
  );
  await preencher(usuario);
};

describe('conferência e decisões', () => {
  it('resultado incerto sem conferência nova mantém o digitado, mesmo se a versão subiu', async () => {
    let enviada = false;
    server.use(
      mockContexto('analista'),
      http.get(url, () =>
        HttpResponse.json(
          enviada ? { ...comConferencia, versao: 8 } : comConferencia,
        ),
      ),
      http.post(`${url}/conferencias-renda`, () => {
        enviada = true;
        return HttpResponse.error();
      }),
    );
    const usuario = userEvent.setup();
    abrir();
    await abrirNova(usuario);
    await usuario.click(registrar());
    await screen.findByText(/Não foi possível confirmar a ação/);
    expect(screen.getByLabelText('Justificativa')).toHaveValue(TEXTO);
  });

  it('outra conferência, lida ao fundo, fecha e apaga o formulário', async () => {
    let outra = false;
    server.use(
      mockContexto('analista'),
      http.get(url, () =>
        HttpResponse.json(
          outra
            ? { ...comConferencia, versao: 8, conferencia: nova }
            : comConferencia,
        ),
      ),
    );
    const usuario = userEvent.setup();
    const app = abrir();
    await abrirNova(usuario);
    outra = true;
    await act(() => reler(app));
    await usuario.click(
      await screen.findByRole('button', { name: 'Registrar nova conferência' }),
    );
    expect(screen.getByLabelText('Justificativa')).toHaveValue('');
    expect(
      screen.getByLabelText('Renda mensal líquida comprovada'),
    ).toHaveValue('');
  });

  it('DOCUMENTO_SUPERADO apaga a renda e mantém a justificativa mesmo sem troca visível', async () => {
    server.use(
      mockContexto('analista'),
      http.get(url, () => HttpResponse.json(semConferencia)),
      http.post(`${url}/conferencias-renda`, () =>
        erro(409, 'DOCUMENTO_SUPERADO'),
      ),
    );
    const usuario = userEvent.setup();
    abrir();
    await preencher(usuario);
    await usuario.click(registrar());
    await screen.findByText(/O comprovante mudou/);
    expect(
      screen.getByLabelText('Renda mensal líquida comprovada'),
    ).toHaveValue('');
    expect(screen.getByLabelText('Justificativa')).toHaveValue(TEXTO);
  });

  it('o aviso do comprovante sai na ação seguinte', async () => {
    let mudou = false;
    const trocado = structuredClone(semConferencia);
    for (const d of trocado.documentos)
      if (d.categoria === 'RENDA')
        d.versoes.push({ ...d.versoes[0], versaoDocumentoId: '83', numero: 2 });
    server.use(
      mockContexto('analista'),
      http.get(url, () => HttpResponse.json(mudou ? trocado : semConferencia)),
      http.put(`${url}/risco`, () =>
        HttpResponse.json({ id: '1042', versao: 7, risco: 'MEDIO' }),
      ),
    );
    const usuario = userEvent.setup();
    const app = abrir();
    await screen.findByLabelText('Justificativa');
    mudou = true;
    await act(() => reler(app));
    expect(await screen.findByText(/O comprovante mudou/)).toBeVisible();
    await usuario.click(screen.getByRole('button', { name: 'Salvar risco' }));
    await screen.findByText('Risco salvo.');
    expect(screen.queryByText(/O comprovante mudou/)).not.toBeInTheDocument();
  });

  it.each([
    ['EM_ANALISE', true],
    ['PENDENTE_DOCUMENTACAO', false],
  ] as const)('link para a Decisão em %s: %s', async (status, visivel) => {
    server.use(
      mockContexto('analista'),
      http.get(url, () =>
        HttpResponse.json({ ...exemplo, status, conferencia: nova }),
      ),
    );
    abrir();
    expect(
      await screen.findByText('Renda conferida · pedido acima do limite'),
    ).toBeVisible();
    expect(!!screen.queryByRole('link', { name: 'Ir para a Decisão' })).toBe(
      visivel,
    );
  });

  it('alerta inicial aparece só enquanto não há conferência', async () => {
    let atual: object = { ...semConferencia, alertaInicial: true };
    server.use(
      mockContexto('analista'),
      http.get(url, () => HttpResponse.json(atual)),
    );
    const app = abrir();
    expect(await screen.findByText('Alerta inicial de renda')).toBeVisible();
    atual = { ...comConferencia, alertaInicial: true };
    await act(() => reler(app));
    await screen.findByText('Renda conferida · pedido dentro do limite');
    expect(
      screen.queryByText('Alerta inicial de renda'),
    ).not.toBeInTheDocument();
  });
});

it('resultado de S11 aparece mesmo quando o pedido saiu de Em análise', async () => {
  let enviada = false;
  server.use(
    mockContexto('analista'),
    http.get(url, () =>
      HttpResponse.json(
        enviada
          ? { ...semConferencia, versao: 8, status: 'PENDENTE_DOCUMENTACAO' }
          : semConferencia,
      ),
    ),
    http.post(`${url}/conferencias-renda`, () => {
      enviada = true;
      return erro(409, 'ESTADO_INVALIDO');
    }),
  );
  const usuario = userEvent.setup();
  abrir();
  await preencher(usuario);
  await usuario.click(registrar());
  expect(
    await screen.findByText('Esta ação não está mais disponível.'),
  ).toBeVisible();
  expect(screen.queryByLabelText('Justificativa')).not.toBeInTheDocument();
});

it('renda fora de R$ 0,01 a R$ 1.000.000,00 não é enviada, e os limites são', async () => {
  const enviados: number[] = [];
  server.use(
    mockContexto('analista'),
    http.get(url, () => HttpResponse.json(semConferencia)),
    http.post(`${url}/conferencias-renda`, async ({ request }) => {
      enviados.push(
        ((await request.json()) as { rendaComprovadaCentavos: number })
          .rendaComprovadaCentavos,
      );
      return erro(422, 'JUSTIFICATIVA_OBRIGATORIA');
    }),
  );
  const usuario = userEvent.setup();
  abrir();
  const renda = await screen.findByLabelText('Renda mensal líquida comprovada');
  for (const [valor, total] of [
    ['0', 0],
    ['1000000,01', 0],
    ['0,01', 1],
    ['1000000', 2],
  ] as const) {
    await usuario.clear(renda);
    await usuario.type(renda, valor);
    await usuario.click(registrar());
    await waitFor(() => expect(registrar()).toBeEnabled());
    await waitFor(() => expect(enviados).toHaveLength(total));
    if (!total) {
      expect(renda).toHaveAttribute('aria-invalid', 'true');
      expect(renda).toHaveFocus();
    }
  }
  expect(enviados).toEqual([1, 100000000]);
});

describe('fila e transferência', () => {
  it.each([['iniciar'], ['classificar'], ['pausar']] as const)(
    '%s: fila relida só quando muda nela',
    async (acao) => {
      const inicial =
        acao === 'iniciar'
          ? {
              ...semConferencia,
              status: 'SOLICITADA',
              risco: null,
              relogio: { ultimoIntervalo: null, tempoAtivoMs: 0 },
            }
          : semConferencia;
      server.use(
        mockContexto('analista'),
        http.get(url, () => HttpResponse.json(inicial)),
        http.post(`${url}/analise/inicio`, () =>
          HttpResponse.json({
            id: '1042',
            status: 'EM_ANALISE',
            versao: 8,
            intervalo: exemplo.relogio.ultimoIntervalo,
          }),
        ),
        http.post(`${url}/analise/pausas`, pausou),
        http.put(`${url}/risco`, () =>
          HttpResponse.json({ id: '1042', versao: 7, risco: 'MEDIO' }),
        ),
      );
      const usuario = userEvent.setup();
      const app = abrir();
      const botao = await screen.findByRole('button', {
        name: {
          iniciar: 'Iniciar análise',
          classificar: 'Salvar risco',
          pausar: 'Pausar',
        }[acao],
      });
      app.queryClient.setQueryData(['fila', { pagina: 2 }], { pagina: 2 });
      await usuario.click(botao);
      await act(() => new Promise((r) => setTimeout(r, 150)));
      expect(
        app.queryClient.getQueryState(['fila', { pagina: 2 }])?.isInvalidated,
      ).toBe(acao !== 'pausar');
    },
  );

  async function transferir(usuario: ReturnType<typeof userEvent.setup>) {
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
  const equipe = http.get('*/api/v1/analistas/ativos', () =>
    HttpResponse.json(apiExample('AP2', 200, 'equipe').body as object),
  );

  it('transferência em andamento bloqueia as ações da análise', async () => {
    let chegou = false;
    server.use(
      mockContexto('analista'),
      equipe,
      http.get(url, () => HttpResponse.json(semConferencia)),
      http.post(`${url}/transferencias`, () => {
        chegou = true;
        return new Promise<never>(() => undefined);
      }),
    );
    const usuario = userEvent.setup();
    abrir();
    await transferir(usuario);
    await waitFor(() => expect(chegou).toBe(true));
    expect(
      screen.getByRole('button', { name: 'Pausar', hidden: true }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Salvar risco', hidden: true }),
    ).toBeDisabled();
  });

  it('409 na transferência bloqueia até a releitura, e o aviso sai na ação seguinte', async () => {
    const p = pendente();
    let leituras = 0;
    server.use(
      mockContexto('analista'),
      equipe,
      http.get(url, async () => {
        if (++leituras > 1) await p.espera;
        return HttpResponse.json(semConferencia);
      }),
      http.post(`${url}/transferencias`, () =>
        erro(409, 'VERSAO_DESATUALIZADA'),
      ),
      http.put(`${url}/risco`, () =>
        HttpResponse.json({ id: '1042', versao: 7, risco: 'MEDIO' }),
      ),
    );
    const usuario = userEvent.setup();
    abrir();
    await transferir(usuario);
    await waitFor(() => expect(leituras).toBe(2));
    expect(
      screen.getByRole('button', { name: 'Pausar', hidden: true }),
    ).toBeDisabled();
    await p.soltar();
    expect(
      await screen.findByText('O pedido mudou. Confira os dados atuais.'),
    ).toBeVisible();
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Salvar risco' }),
      ).toBeEnabled(),
    );
    await usuario.click(screen.getByRole('button', { name: 'Salvar risco' }));
    await screen.findByText('Risco salvo.');
    expect(
      screen.queryByText('O pedido mudou. Confira os dados atuais.'),
    ).not.toBeInTheDocument();
  });
});
