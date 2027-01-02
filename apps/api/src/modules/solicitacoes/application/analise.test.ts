import {
  Analise,
  type AnaliseBloqueada,
  type RegistroAnalise,
} from './analise';
import type { IntervaloAnalise } from '../domain/tempo-analise';

function cenario(
  estado: AnaliseBloqueada['pedido'] = {
    status: 'SOLICITADA',
    responsavelId: '9',
    versao: 2,
  },
) {
  let pedido = estado;
  let fila = Promise.resolve();
  const intervalos: IntervaloAnalise[] = [];
  const agora = jest.fn(() => Date.parse('2026-12-17T12:00:00.000Z'));
  const iniciar = jest.fn(
    async (autorId: string, versao: number, instante: Date) => {
      const intervalo = {
        intervaloId: '45',
        iniciadoEm: instante,
        encerradoEm: null,
      };
      intervalos.unshift(intervalo);
      pedido = { status: 'EM_ANALISE', responsavelId: autorId, versao };
      return intervalo;
    },
  );
  const encerrar = jest.fn(async (intervaloId: string, instante: Date) => {
    const intervalo = intervalos.find(
      (item) => item.intervaloId === intervaloId,
    );
    if (!intervalo) throw new Error('Intervalo ausente no cenário.');
    intervalo.encerradoEm = instante;
  });
  const abrir = jest.fn(async (_autorId: string, instante: Date) => {
    const intervalo = {
      intervaloId: '46',
      iniciadoEm: instante,
      encerradoEm: null,
    };
    intervalos.unshift(intervalo);
    return intervalo;
  });
  const riscoAtual = jest.fn(
    async (): ReturnType<AnaliseBloqueada['riscoAtual']> => 'BAIXO',
  );
  const classificar = jest.fn(async () => {});
  const versaoAtualDoComprovante = jest.fn(
    async (): Promise<string | null> => '82',
  );
  const dadosRenda = jest.fn(
    async (): ReturnType<AnaliseBloqueada['dadosRenda']> => ({
      rendaDeclaradaCentavos: 400_000,
      maiorParcelaCentavos: 120_000,
      minuta: null,
    }),
  );
  const conferir = jest.fn<
    ReturnType<AnaliseBloqueada['conferir']>,
    Parameters<AnaliseBloqueada['conferir']>
  >(async (_autorId, _dados, _versao, instante) => new Date(instante));
  const registro: RegistroAnalise = {
    sobBloqueio(_id, executar) {
      const resultado = fila.then(() =>
        executar({
          pedido,
          intervalos: async () => intervalos,
          iniciar,
          encerrar,
          abrir,
          riscoAtual,
          classificar,
          versaoAtualDoComprovante,
          dadosRenda,
          conferir,
        }),
      );
      fila = resultado.then(
        () => undefined,
        () => undefined,
      );
      return resultado;
    },
  };
  const excedeLimite = jest.fn(
    (maiorParcelaCentavos: number, rendaCentavos: number) =>
      maiorParcelaCentavos * 100 > rendaCentavos * 30,
  );
  const avaliarMinuta = jest.fn(() => ({ excedeLimite: false }));
  return {
    avaliarMinuta,
    analise: new Analise(registro, agora, {
      excedeLimite,
      avaliarMinuta,
    }),
    agora,
    iniciar,
    intervalos,
    encerrar,
    abrir,
    riscoAtual,
    classificar,
    versaoAtualDoComprovante,
    dadosRenda,
    conferir,
  };
}

test('S07 permite somente um início e registra status, versão e intervalo na mesma escrita', async () => {
  const { analise, agora, iniciar } = cenario();
  const resultados = await Promise.allSettled([
    analise.iniciar('9', '1042', { versao: 2 }),
    analise.iniciar('9', '1042', { versao: 2 }),
  ]);
  expect(resultados).toMatchObject([
    {
      status: 'fulfilled',
      value: {
        id: '1042',
        status: 'EM_ANALISE',
        versao: 3,
        intervalo: {
          intervaloId: '45',
          iniciadoEm: '2026-12-17T12:00:00.000Z',
          encerradoEm: null,
        },
      },
    },
    { status: 'rejected', reason: { codigo: 'ESTADO_INVALIDO' } },
  ]);
  expect(agora).toHaveBeenCalledTimes(1);
  expect(iniciar).toHaveBeenCalledTimes(1);
  expect(iniciar).toHaveBeenCalledWith(
    '9',
    3,
    new Date('2026-12-17T12:00:00.000Z'),
  );
});

test.each([
  [null, {}, 'NAO_ENCONTRADO'],
  [
    { status: 'SOLICITADA', responsavelId: null, versao: 2 },
    {},
    'ACESSO_NEGADO',
  ],
  [
    { status: 'SOLICITADA', responsavelId: '10', versao: 2 },
    {},
    'ACESSO_NEGADO',
  ],
  [
    { status: 'PENDENTE_DOCUMENTACAO', responsavelId: '9', versao: 2 },
    {},
    'CAMPO_INVALIDO',
  ],
  [
    { status: 'PENDENTE_DOCUMENTACAO', responsavelId: '9', versao: 2 },
    { versao: 1 },
    'ESTADO_INVALIDO',
  ],
  [
    { status: 'SOLICITADA', responsavelId: '9', versao: 2 },
    { versao: 1 },
    'VERSAO_DESATUALIZADA',
  ],
] as const)(
  'S07 respeita a precedência e não escreve quando falha com %j e %j',
  async (estado, entrada, codigo) => {
    const { analise, iniciar } = cenario(estado);
    await expect(analise.iniciar('9', '1042', entrada)).rejects.toMatchObject({
      codigo,
    });
    expect(iniciar).not.toHaveBeenCalled();
  },
);

test('S07 recusa início se o pedido já tiver um intervalo aberto', async () => {
  const { analise, iniciar, intervalos } = cenario();
  intervalos.push({
    intervaloId: '44',
    iniciadoEm: new Date(0),
    encerradoEm: null,
  });
  await expect(
    analise.iniciar('9', '1042', { versao: 2 }),
  ).rejects.toMatchObject({
    codigo: 'ESTADO_INVALIDO',
  });
  expect(iniciar).not.toHaveBeenCalled();
});

const emAnalise = {
  status: 'EM_ANALISE',
  responsavelId: '9',
  versao: 3,
} as const;
const hora = (minuto: string) => new Date(`2026-12-17T${minuto}:00.000Z`);
const aberto = () => ({
  intervaloId: '45',
  iniciadoEm: hora('12:00'),
  encerradoEm: null,
});
const encerrado = () => ({ ...aberto(), encerradoEm: hora('12:12') });

test('S08 rejeita pausa atrasada depois de abrir outro intervalo', async () => {
  const { analise, intervalos, encerrar } = cenario(emAnalise);
  intervalos.push(
    { intervaloId: '46', iniciadoEm: hora('12:42'), encerradoEm: null },
    encerrado(),
  );
  await expect(
    analise.pausar('9', '1042', { intervaloId: '45' }),
  ).rejects.toMatchObject({
    codigo: 'INTERVALO_ALTERADO',
  });
  expect(encerrar).not.toHaveBeenCalled();
});

test('S08 repete a pausa com o fim original e o mesmo acumulado', async () => {
  const { analise, agora, intervalos, encerrar } = cenario(emAnalise);
  intervalos.push(aberto());
  agora.mockReturnValueOnce(+hora('12:12')).mockReturnValueOnce(+hora('12:15'));
  const primeira = await analise.pausar('9', '1042', { intervaloId: '45' });
  await expect(
    analise.pausar('9', '1042', { intervaloId: '45' }),
  ).resolves.toEqual(primeira);
  expect(primeira).toEqual({
    intervalo: {
      intervaloId: '45',
      iniciadoEm: hora('12:00').toISOString(),
      encerradoEm: hora('12:12').toISOString(),
    },
    tempoAtivoMs: 720_000,
  });
  expect(encerrar).toHaveBeenCalledTimes(1);
});

test('S08 usa o início como fim mínimo quando o relógio recua', async () => {
  const { analise, agora, intervalos, encerrar } = cenario(emAnalise);
  intervalos.push({ ...aberto(), iniciadoEm: hora('12:01') });
  agora.mockReturnValue(+hora('12:00'));
  await expect(
    analise.pausar('9', '1042', { intervaloId: '45' }),
  ).resolves.toMatchObject({
    intervalo: { encerradoEm: hora('12:01').toISOString() },
    tempoAtivoMs: 0,
  });
  expect(encerrar).toHaveBeenCalledWith('45', hora('12:01'));
});

test('S09 abre um intervalo e carrega o tempo anterior inclusive após a troca de responsável', async () => {
  const { analise, agora, intervalos, abrir, encerrar } = cenario({
    ...emAnalise,
    responsavelId: '10',
  });
  intervalos.push(encerrado());
  agora.mockReturnValue(+hora('12:42'));
  await expect(
    analise.retomar('10', '1042', { intervaloId: '45' }),
  ).resolves.toEqual({
    intervalo: {
      intervaloId: '46',
      iniciadoEm: hora('12:42').toISOString(),
      encerradoEm: null,
    },
    tempoAtivoMs: 720_000,
  });
  expect(abrir).toHaveBeenCalledWith('10', hora('12:42'));
  expect(encerrar).not.toHaveBeenCalled();
  expect(intervalos[1]).toEqual(encerrado());
});

test('S09 impede retomada de intervalo aberto e conserva o limite anterior se o relógio recuar', async () => {
  const { analise, agora, intervalos, abrir } = cenario(emAnalise);
  intervalos.push(aberto());
  await expect(
    analise.retomar('9', '1042', { intervaloId: '45' }),
  ).rejects.toMatchObject({
    codigo: 'ESTADO_INVALIDO',
  });
  expect(abrir).not.toHaveBeenCalled();

  intervalos.splice(0, 1, encerrado());
  agora.mockReturnValue(+hora('12:10'));
  await expect(
    analise.retomar('9', '1042', { intervaloId: '45' }),
  ).resolves.toMatchObject({
    intervalo: { iniciadoEm: hora('12:12').toISOString(), encerradoEm: null },
    tempoAtivoMs: 720_000,
  });
});

test.each(['pausar', 'retomar'] as const)(
  '%s valida os campos, o estado e só então o último intervalo',
  async (acao) => {
    const foraDeAnalise = cenario({ ...emAnalise, status: 'APROVADA' }).analise;
    await expect(
      foraDeAnalise[acao]('9', '1042', { intervaloId: null, extra: 1 }),
    ).rejects.toMatchObject({
      codigo: 'CAMPO_INVALIDO',
      erros: [{ campo: 'intervaloId' }, { campo: 'corpo' }],
    });
    await expect(
      foraDeAnalise[acao]('9', '1042', { intervaloId: '45' }),
    ).rejects.toMatchObject({
      codigo: 'ESTADO_INVALIDO',
    });
    await expect(
      cenario(emAnalise).analise[acao]('9', '1042', { intervaloId: '45' }),
    ).rejects.toMatchObject({
      codigo: 'INTERVALO_ALTERADO',
    });
  },
);

test('S10 exige Em análise mesmo com versão antiga e mantém a versão quando o risco é igual', async () => {
  const inapto = cenario({ ...emAnalise, status: 'APROVADA' });
  await expect(
    inapto.analise.classificarRisco('9', '1042', { versao: 2, risco: 'BAIXO' }),
  ).rejects.toMatchObject({
    codigo: 'ESTADO_INVALIDO',
  });
  expect(inapto.riscoAtual).not.toHaveBeenCalled();

  const { analise, classificar, riscoAtual } = cenario(emAnalise);
  await expect(
    analise.classificarRisco('9', '1042', { versao: 2, risco: 'BAIXO' }),
  ).rejects.toMatchObject({
    codigo: 'VERSAO_DESATUALIZADA',
  });
  expect(riscoAtual).not.toHaveBeenCalled();
  await expect(
    analise.classificarRisco('9', '1042', { versao: 3, risco: 'BAIXO' }),
  ).resolves.toEqual({
    id: '1042',
    versao: 3,
    risco: 'BAIXO',
  });
  expect(classificar).not.toHaveBeenCalled();

  await expect(
    analise.classificarRisco('9', '1042', { versao: 3, risco: 'MEDIO' }),
  ).resolves.toEqual({
    id: '1042',
    versao: 4,
    risco: 'MEDIO',
  });
  expect(classificar).toHaveBeenCalledWith('MEDIO', 4);
});

const renda = {
  versao: 3,
  versaoDocumentoId: '82',
  rendaComprovadaCentavos: 400_000,
};

test.each([399_999, 400_001])(
  'S11 exige justificativa se a renda comprovada diverge (%i)',
  async (rendaComprovadaCentavos) => {
    const { analise, conferir } = cenario(emAnalise);
    await expect(
      analise.conferirRenda('9', '1042', {
        ...renda,
        rendaComprovadaCentavos,
      }),
    ).rejects.toMatchObject({ codigo: 'JUSTIFICATIVA_OBRIGATORIA' });
    expect(conferir).not.toHaveBeenCalled();
  },
);

test('S11 recusa comprovante inexistente ou superado antes de conferir divergência', async () => {
  const { analise, versaoAtualDoComprovante, dadosRenda, conferir } =
    cenario(emAnalise);
  versaoAtualDoComprovante
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce('83');
  const entrada = { ...renda, rendaComprovadaCentavos: 399_999 };
  await expect(
    analise.conferirRenda('9', '1042', entrada),
  ).rejects.toMatchObject({ codigo: 'EVIDENCIA_INVALIDA' });
  await expect(
    analise.conferirRenda('9', '1042', entrada),
  ).rejects.toMatchObject({ codigo: 'DOCUMENTO_SUPERADO' });
  expect(dadosRenda).not.toHaveBeenCalled();
  expect(conferir).not.toHaveBeenCalled();
});

test('S11 agrega os erros dos campos, inclusive texto vazio enviado explicitamente', async () => {
  const { analise, versaoAtualDoComprovante } = cenario(emAnalise);
  await expect(
    analise.conferirRenda('9', '1042', {
      versao: -1,
      versaoDocumentoId: '01',
      rendaComprovadaCentavos: 100_000_001,
      justificativa: ' \r\n ',
      outro: 1,
    }),
  ).rejects.toMatchObject({
    codigo: 'CAMPO_INVALIDO',
    erros: [
      { campo: 'versao' },
      { campo: 'versaoDocumentoId' },
      { campo: 'rendaComprovadaCentavos' },
      { campo: 'justificativa' },
      { campo: 'corpo' },
    ],
  });
  expect(versaoAtualDoComprovante).not.toHaveBeenCalled();
});

test('S11 normaliza LF, NFC e extremidades sem expor a renda nem a justificativa', async () => {
  const { analise, conferir } = cenario(emAnalise);
  const fim = '🙂'.repeat(998);
  await expect(
    analise.conferirRenda('9', '1042', {
      ...renda,
      justificativa: ` é
${fim} `,
    }),
  ).resolves.toEqual({
    id: '1042',
    versao: 4,
    conferencia: {
      versaoDocumentoId: '82',
      conferidaEm: hora('12:00').toISOString(),
      excedeLimite: false,
    },
    minutaExcedeLimite: null,
  });
  expect(conferir).toHaveBeenCalledWith(
    '9',
    {
      versaoDocumentoId: '82',
      rendaComprovadaCentavos: 400_000,
      justificativa: `é\n${fim}`,
    },
    4,
    +hora('12:00'),
  );
  await expect(
    analise.conferirRenda('9', '1042', {
      ...renda,
      justificativa: '🙂'.repeat(1001),
    }),
  ).rejects.toMatchObject({
    codigo: 'CAMPO_INVALIDO',
    erros: [{ campo: 'justificativa' }],
  });
});

test('S11 usa a maior parcela original e recalcula a minuta em centavos', async () => {
  const { analise, dadosRenda, avaliarMinuta } = cenario(emAnalise);
  avaliarMinuta.mockReturnValueOnce({ excedeLimite: true });
  dadosRenda
    .mockResolvedValueOnce({
      rendaDeclaradaCentavos: 400_000,
      maiorParcelaCentavos: 120_001,
      minuta: { valorCentavos: 5_000_000, taxaMensalBps: 0, meses: 6 },
    })
    .mockResolvedValueOnce({
      rendaDeclaradaCentavos: 400_000,
      maiorParcelaCentavos: 120_001,
      minuta: { valorCentavos: 1_000_000, taxaMensalBps: 0, meses: 24 },
    });
  for (const minutaExcedeLimite of [true, false]) {
    await expect(
      analise.conferirRenda('9', '1042', renda),
    ).resolves.toMatchObject({
      conferencia: { excedeLimite: true },
      minutaExcedeLimite,
    });
  }
  expect(avaliarMinuta).toHaveBeenNthCalledWith(
    1,
    { valorCentavos: 5_000_000, taxaMensalBps: 0, meses: 6 },
    400_000,
  );
  expect(avaliarMinuta).toHaveBeenNthCalledWith(
    2,
    { valorCentavos: 1_000_000, taxaMensalBps: 0, meses: 24 },
    400_000,
  );
});

test.each(['som\0', '\u0085', '\uD800', '\uDC00'])(
  'S11 recusa justificativa sem conteúdo visível ou que o PostgreSQL não consegue preservar (%j)',
  async (justificativa) => {
    const { analise, conferir } = cenario(emAnalise);
    await expect(
      analise.conferirRenda('9', '1042', { ...renda, justificativa }),
    ).rejects.toMatchObject({
      codigo: 'CAMPO_INVALIDO',
      erros: [{ campo: 'justificativa' }],
    });
    expect(conferir).not.toHaveBeenCalled();
  },
);
