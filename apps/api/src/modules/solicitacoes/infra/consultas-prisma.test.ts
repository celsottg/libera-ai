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
