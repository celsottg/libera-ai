import type { PrismaClient } from '../../../generated/prisma/client';
import { ConsultasPrisma } from './consultas-prisma';

test('desempata solicitações da mesma data pelo id decrescente antes de paginar', async () => {
  const enviadaEm = new Date('2026-12-17T12:00:00Z');
  const linha = {
    enviadaEm,
    status: 'SOLICITADA',
    versao: 1,
    valorCentavos: 100_000,
    prazoMeses: 6,
    modalidadeVersao: { codigo: 'PESSOAL' },
  };
  const solicitacao = {
    count: jest.fn(async () => 3),
    findMany: jest.fn(async () => [
      { ...linha, id: 3n },
      { ...linha, id: 2n },
    ]),
  };
  const prisma = {
    $transaction: (operacao: (tx: unknown) => unknown) =>
      operacao({ solicitacao }),
  } as unknown as PrismaClient;
  const resultado = await new ConsultasPrisma(prisma).listar('1', 1, 2);
  expect(resultado.itens.map(({ id }) => id)).toEqual(['3', '2']);
  expect(solicitacao.findMany).toHaveBeenCalledWith(
    expect.objectContaining({
      orderBy: [{ enviadaEm: 'desc' }, { id: 'desc' }],
      skip: 0,
      take: 2,
    }),
  );
});

test.each([
  ['titular sem eventos', 'SOLICITADA', 'TITULAR'],
  ['responsável em Aprovada sem proposta', 'APROVADA', 'RESPONSAVEL'],
] as const)(
  'S03 %s preserva a classificação de defeito nos dados',
  async (_caso, status, visao) => {
    const pedido = {
      id: 10n,
      clienteId: 1n,
      responsavelId: 9n,
      status,
      versao: 2,
      valorCentavos: 100_000,
      prazoMeses: 6,
      enviadaEm: new Date('2026-12-17T12:00:00Z'),
      finalidade: 'Pedido fictício',
      modalidadeVersao: { codigo: 'PESSOAL', taxaMensalBps: 100, versao: 1 },
    };
    const tx = {
      solicitacao: {
        findUnique: async () => pedido,
        findUniqueOrThrow: async () => pedido,
      },
      usuario: { findUniqueOrThrow: async () => ({ nome: 'Cliente Exemplo' }) },
      documento: { findMany: async () => [] },
      pendencia: { findFirst: async () => null },
      proposta: { findUnique: async () => null },
      conferenciaRenda: { findFirst: async () => null },
      eventoAuditoria: { findMany: async () => [] },
      intervaloAnalise: { findMany: async () => [] },
    };
    const prisma = {
      $transaction: (operacao: (tx: unknown) => unknown) => operacao(tx),
    } as unknown as PrismaClient;
    const consultas = new ConsultasPrisma(prisma);
    const resultado =
      visao === 'TITULAR'
        ? consultas.detalhe('10', '1')
        : consultas.detalheResponsavel('10', '9');
    await expect(resultado).rejects.toThrow('Histórico do pedido incompleto.');
  },
);

test('S04 preserva a classificação de modalidade inconsistente', async () => {
  const tx = {
    solicitacao: {
      count: async () => 1,
      findMany: async () => [
        {
          id: 10n,
          status: 'SOLICITADA',
          responsavelId: null,
          modalidadeVersao: { codigo: 'MODALIDADE_FICTICIA_INVALIDA' },
        },
      ],
    },
  };
  const prisma = {
    $transaction: (operacao: (tx: unknown) => unknown) => operacao(tx),
  } as unknown as PrismaClient;
  await expect(
    new ConsultasPrisma(prisma).lerFila({ pagina: 1, tamanho: 20 }),
  ).rejects.toThrow('Modalidade gravada inválida.');
});
