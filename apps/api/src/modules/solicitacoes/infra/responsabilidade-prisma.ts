import { instanteNaoAnterior } from '../domain/tempo-analise';
import type { PrismaClient } from '../../../generated/prisma/client';
import type {
  PedidoBloqueado,
  RegistroResponsabilidade,
} from '../application/responsabilidade';
import { comPedidoBloqueado } from './pedido-bloqueado';

export class ResponsabilidadePrisma implements RegistroResponsabilidade {
  constructor(private readonly prisma: PrismaClient) {}

  sobBloqueio<T>(
    id: string,
    executar: (pedido: PedidoBloqueado) => Promise<T>,
  ): Promise<T> {
    return comPedidoBloqueado(this.prisma, id, (tx, solicitacaoId, pedido) =>
      executar({
        pedido,
        async analistaAtivo(id) {
          const analista = await tx.usuario.findFirst({
            where: {
              id: BigInt(id),
              perfil: 'ANALISTA',
              situacao: 'ATIVA',
            },
            select: { id: true, nome: true },
          });
          return analista && { id: String(analista.id), nome: analista.nome };
        },
        async fecharIntervalo(instante) {
          const ativo = await tx.intervaloAnalise.findFirst({
            where: { solicitacaoId, encerradoEm: null },
            select: { id: true, iniciadoEm: true },
          });
          if (!ativo) return instante;
          const encerradoEm = instanteNaoAnterior(instante, ativo.iniciadoEm);
          await tx.intervaloAnalise.update({
            where: { id: ativo.id },
            data: {
              encerradoEm,
              motivoFim: 'TRANSFERENCIA',
            },
            select: { id: true },
          });
          return encerradoEm.getTime();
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
      }),
    );
  }
}
