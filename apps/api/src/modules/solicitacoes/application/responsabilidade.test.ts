import type { StatusPedido } from '../domain/pedido';
import {
  Responsabilidade,
  type RegistroResponsabilidade,
} from './responsabilidade';

function cenario(
  estado: {
    status: StatusPedido;
    responsavelId: string | null;
    versao: number;
  } | null = {
    status: 'SOLICITADA',
    responsavelId: null,
    versao: 1,
  },
  inicioIntervalo?: number,
) {
  let pedido = estado && { ...estado, sequencia: 3 };
  let fila = Promise.resolve();
  const historico: {
    autorId: string;
    origemId: string | null;
    destinoId: string;
    versao: number;
    instante: number;
  }[] = [];
  const ativos = new Map([
    ['9', { id: '9', nome: 'Ana Exemplo' }],
    ['10', { id: '10', nome: 'Bruno Exemplo' }],
  ]);
  const fechamentos: number[] = [];
  const registro: RegistroResponsabilidade = {
    sobBloqueio(_id, executar) {
      const resultado = fila.then(() =>
        executar({
          pedido,
          async analistaAtivo(id) {
            return ativos.get(id) ?? null;
          },
          async gravar(atribuicao) {
            historico.push(atribuicao);
            if (!pedido) throw new Error('Pedido ausente na gravação.');
            pedido = {
              ...pedido,
              responsavelId: atribuicao.destinoId,
              versao: atribuicao.versao,
            };
          },
          async fecharIntervalo(instante) {
            const efetivo = Math.max(instante, inicioIntervalo ?? instante);
            fechamentos.push(efetivo);
            return efetivo;
          },
        }),
      );
      fila = resultado.then(
        () => undefined,
        () => undefined,
      );
      return resultado;
    },
  };
  const responsaveis = new Responsabilidade(registro, () => 123);
  return {
    responsaveis,
    historico,
    fechamentos,
    estado: () => pedido,
  };
}

test('S05 confirma uma atribuição na disputa pela mesma versão', async () => {
  const { responsaveis, historico, fechamentos } = cenario();
  const ana = responsaveis.atribuir('9', '1042', {
    versao: 1,
    analistaId: '9',
  });
  const bruno = responsaveis.atribuir('10', '1042', {
    versao: 1,
    analistaId: '10',
  });
  const [primeira, segunda] = await Promise.allSettled([ana, bruno]);
  expect(primeira).toEqual({
    status: 'fulfilled',
    value: {
      id: '1042',
      status: 'SOLICITADA',
      versao: 2,
      responsavel: { id: '9', nome: 'Ana Exemplo' },
    },
  });
  expect(segunda).toMatchObject({
    status: 'rejected',
    reason: { codigo: 'RESPONSAVEL_DEFINIDO' },
  });
  expect(historico).toEqual([
    { autorId: '9', origemId: null, destinoId: '9', versao: 2, instante: 123 },
  ]);
  expect(fechamentos).toEqual([]);
});

test.each([
  [null, {}, 'NAO_ENCONTRADO'],
  [{ status: 'APROVADA', responsavelId: '9', versao: 7 }, {}, 'CAMPO_INVALIDO'],
  [
    { status: 'APROVADA', responsavelId: '9', versao: 7 },
    { versao: 1, analistaId: '99' },
    'ESTADO_INVALIDO',
  ],
  [
    { status: 'SOLICITADA', responsavelId: '9', versao: 7 },
    { versao: 1, analistaId: '99' },
    'RESPONSAVEL_DEFINIDO',
  ],
  [
    { status: 'SOLICITADA', responsavelId: null, versao: 7 },
    { versao: 1, analistaId: '99' },
    'VERSAO_DESATUALIZADA',
  ],
  [
    { status: 'SOLICITADA', responsavelId: null, versao: 7 },
    { versao: 7, analistaId: '99' },
    'DESTINO_INATIVO',
  ],
] as const)(
  'S05 aplica a prioridade de %j com %j',
  async (pedido, entrada, codigo) => {
    const { responsaveis, historico } = cenario(pedido);
    await expect(
      responsaveis.atribuir('9', '1042', entrada),
    ).rejects.toMatchObject({
      codigo,
    });
    expect(historico).toEqual([]);
  },
);

test('S05 identifica cada campo inválido sem incluir o valor recebido', async () => {
  const { responsaveis } = cenario();
  await expect(
    responsaveis.atribuir('9', '1042', {
      versao: '1',
      analistaId: '000123',
      extra: 'dado fictício',
    }),
  ).rejects.toMatchObject({
    codigo: 'CAMPO_INVALIDO',
    erros: [
      expect.objectContaining({ campo: 'versao' }),
      expect.objectContaining({ campo: 'analistaId' }),
      expect.objectContaining({ campo: 'corpo' }),
    ],
  });
});

test('S06 passa da versão 7 à 8 sem mudar status nem sequência e fecha o intervalo', async () => {
  const { responsaveis, historico, fechamentos, estado } = cenario({
    status: 'EM_ANALISE',
    responsavelId: '9',
    versao: 7,
  });
  await expect(
    responsaveis.transferir('9', '1042', { versao: 7, analistaId: '10' }),
  ).resolves.toEqual({ id: '1042', versao: 8, transferida: true });
  expect(estado()).toEqual({
    status: 'EM_ANALISE',
    responsavelId: '10',
    versao: 8,
    sequencia: 3,
  });
  expect(fechamentos).toEqual([123]);
  expect(historico).toEqual([
    { autorId: '9', origemId: '9', destinoId: '10', versao: 8, instante: 123 },
  ]);
});

test.each([
  [null, {}, 'NAO_ENCONTRADO'],
  [
    { status: 'CONTRATADA', responsavelId: '10', versao: 7 },
    {},
    'ACESSO_NEGADO',
  ],
  [
    { status: 'CONTRATADA', responsavelId: '9', versao: 7 },
    { versao: 1, analistaId: '9' },
    'CAMPO_INVALIDO',
  ],
  ...(['REPROVADA', 'CANCELADA', 'CONTRATADA'] as const).map(
    (status) =>
      [
        { status, responsavelId: '9', versao: 7 },
        { versao: 1, analistaId: '99' },
        'ESTADO_INVALIDO',
      ] as const,
  ),
  [
    { status: 'APROVADA', responsavelId: '9', versao: 7 },
    { versao: 1, analistaId: '99' },
    'VERSAO_DESATUALIZADA',
  ],
  [
    { status: 'PENDENTE_DOCUMENTACAO', responsavelId: '9', versao: 7 },
    { versao: 7, analistaId: '99' },
    'DESTINO_INATIVO',
  ],
] as const)(
  'S06 aplica a prioridade de %j com %j',
  async (pedido, entrada, codigo) => {
    const { responsaveis, historico, fechamentos } = cenario(pedido);
    await expect(
      responsaveis.transferir('9', '1042', entrada),
    ).rejects.toMatchObject({ codigo });
    expect(historico).toEqual([]);
    expect(fechamentos).toEqual([]);
  },
);

test('S06 usa a hora efetiva do encerramento para a atribuição quando o relógio recua', async () => {
  const { responsaveis, historico, fechamentos } = cenario(
    {
      status: 'EM_ANALISE',
      responsavelId: '9',
      versao: 7,
    },
    200,
  );
  await responsaveis.transferir('9', '1042', { versao: 7, analistaId: '10' });
  expect(fechamentos).toEqual([200]);
  expect(historico[0]?.instante).toBe(200);
});
