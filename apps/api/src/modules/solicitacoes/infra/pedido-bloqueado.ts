import type { Prisma, PrismaClient } from '../../../generated/prisma/client';
import type { StatusPedido } from '../domain/pedido';
import { bancoDisponivel } from './banco';

export function comPedidoBloqueado<T>(
  prisma: PrismaClient,
  id: string,
  executar: (
    tx: Prisma.TransactionClient,
    solicitacaoId: bigint,
    pedido: {
      status: StatusPedido;
      responsavelId: string | null;
      versao: number;
    } | null,
  ) => Promise<T>,
) {
  const solicitacaoId = BigInt(id);
  return bancoDisponivel(() =>
    prisma.$transaction(
      async (tx) => {
        const [linha] = await tx.$queryRaw<
          {
            status: StatusPedido;
            responsavel_id: bigint | null;
            versao: number;
          }[]
        >`
          SELECT status, responsavel_id, versao
          FROM app.solicitacao WHERE id = ${solicitacaoId} FOR UPDATE
        `;
        return executar(
          tx,
          solicitacaoId,
          linha
            ? {
                status: linha.status,
                responsavelId: linha.responsavel_id?.toString() ?? null,
                versao: linha.versao,
              }
            : null,
        );
      },
      { isolationLevel: 'ReadCommitted' },
    ),
  );
}
