import type { PrismaClient } from '../../../generated/prisma/client';
import type {
  PedidoBloqueado,
  RegistroResponsabilidade,
} from '../application/responsabilidade';
import type { StatusPedido } from '../domain/pedido';
import { bancoDisponivel } from './banco';

export class ResponsabilidadePrisma implements RegistroResponsabilidade {
  constructor(private readonly prisma: PrismaClient) {}

  sobBloqueio<T>(
    id: string,
    executar: (pedido: PedidoBloqueado) => Promise<T>,
  ): Promise<T> {
    const solicitacaoId = BigInt(id);
    return bancoDisponivel(() =>
      this.prisma.$transaction(
        async (tx) => {
          const [pedido] = await tx.$queryRaw<
            {
              status: StatusPedido;
              responsavel_id: bigint | null;
              versao: number;
            }[]
          >`
          SELECT status, responsavel_id, versao
          FROM app.solicitacao WHERE id = ${solicitacaoId} FOR UPDATE
        `;
          return executar({
            pedido: pedido
              ? {
                  status: pedido.status,
                  responsavelId: pedido.responsavel_id?.toString() ?? null,
                  versao: pedido.versao,
                }
              : null,
            async analistaAtivo(id) {
              const analista = await tx.usuario.findFirst({
                where: {
                  id: BigInt(id),
                  perfil: 'ANALISTA',
                  situacao: 'ATIVA',
                },
                select: { id: true, nome: true },
              });
              return (
                analista && { id: String(analista.id), nome: analista.nome }
              );
            },
            async fecharIntervalo(instante) {
              await tx.intervaloAnalise.updateMany({
                where: { solicitacaoId, encerradoEm: null },
                data: {
                  encerradoEm: new Date(instante),
                  motivoFim: 'TRANSFERENCIA',
                },
              });
            },
            async gravar({ autorId, origemId, destinoId, versao, instante }) {
              const responsavelId = BigInt(destinoId);
              await tx.solicitacao.update({
                where: { id: solicitacaoId },
                data: { responsavelId, versao },
                select: { id: true },
              });
              await tx.atribuicao.create({
                data: {
                  solicitacaoId,
                  autorId: BigInt(autorId),
                  origemId: origemId === null ? null : BigInt(origemId),
                  destinoId: responsavelId,
                  versao,
                  atribuidaEm: new Date(instante),
                },
                select: { id: true },
              });
            },
          });
        },
        { isolationLevel: 'ReadCommitted' },
      ),
    );
  }
}
