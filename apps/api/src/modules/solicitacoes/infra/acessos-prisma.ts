import type { Prisma, PrismaClient } from '../../../generated/prisma/client';
import {
  lerCampo,
  type RegistroAcessos,
  type Revelacao,
} from '../application/acessos';
import { FalhaSolicitacoes } from '../application/falha';
import type { AtorPedido } from '../domain/pedido';
import { bancoDisponivel, DefeitoDados } from './banco';

export class AcessosPrisma implements RegistroAcessos {
  constructor(private readonly prisma: PrismaClient) {}

  revelar(ator: AtorPedido, id: string, recebido: unknown, instante: number) {
    const solicitacaoId = BigInt(id);
    return bancoDisponivel(() =>
      this.prisma.$transaction(async (tx) => {
        const clienteId = await autorizar(tx, ator, solicitacaoId);
        const campo = lerCampo(recebido);
        let revelacao: Revelacao;
        if (campo === 'CPF') {
          const cliente = await tx.usuario.findUniqueOrThrow({
            where: { id: clienteId },
            select: { cpf: true },
          });
          if (!/^\d{11}$/.test(cliente.cpf)) throw new DefeitoDados();
          revelacao = { campo, cpf: cliente.cpf };
        } else if (campo === 'RENDA_DECLARADA') {
          const pedido = await tx.solicitacao.findUniqueOrThrow({
            where: { id: solicitacaoId },
            select: { rendaDeclaradaCentavos: true },
          });
          revelacao = { campo, valorCentavos: pedido.rendaDeclaradaCentavos };
        } else {
          const conferencia = await tx.conferenciaRenda.findFirst({
            where: { solicitacaoId, invalidadaEm: null },
            select: { rendaCentavos: true },
          });
          if (!conferencia) throw new FalhaSolicitacoes('SEM_RENDA_COMPROVADA');
          revelacao = { campo, valorCentavos: conferencia.rendaCentavos };
        }
        await tx.acessoRestrito.create({
          data: {
            solicitacaoId,
            usuarioId: BigInt(ator.id),
            acao: 'REVELACAO',
            campo,
            ocorridoEm: new Date(instante),
          },
          select: { id: true },
        });
        return revelacao;
      }),
    );
  }

  autorizarArquivo(
    ator: AtorPedido,
    id: string,
    arquivoId: string,
    instante: number,
  ) {
    const solicitacaoId = BigInt(id);
    return bancoDisponivel(() =>
      this.prisma.$transaction(async (tx) => {
        await autorizar(tx, ator, solicitacaoId);
        const arquivo = await tx.arquivo.findFirst({
          where: { id: BigInt(arquivoId), solicitacaoId, descartadoEm: null },
          select: {
            id: true,
            objetoStorage: true,
            tipoMime: true,
            tamanhoBytes: true,
          },
        });
        if (!arquivo) throw new FalhaSolicitacoes('NAO_ENCONTRADO');
        await tx.acessoRestrito.create({
          data: {
            solicitacaoId,
            usuarioId: BigInt(ator.id),
            arquivoId: arquivo.id,
            acao: 'LEITURA_ARQUIVO',
            ocorridoEm: new Date(instante),
          },
          select: { id: true },
        });
        return {
          objeto: arquivo.objetoStorage,
          tipoMime: arquivo.tipoMime,
          tamanhoBytes: arquivo.tamanhoBytes,
        };
      }),
    );
  }
}

async function autorizar(
  tx: Prisma.TransactionClient,
  ator: AtorPedido,
  id: bigint,
) {
  const [pedido] = await tx.$queryRaw<
    { cliente_id: bigint; responsavel_id: bigint | null }[]
  >`
    SELECT cliente_id, responsavel_id FROM app.solicitacao WHERE id = ${id} FOR SHARE
  `;
  const atorId = BigInt(ator.id);
  if (!pedido || (ator.perfil === 'CLIENTE' && atorId !== pedido.cliente_id))
    throw new FalhaSolicitacoes('NAO_ENCONTRADO');
  if (ator.perfil === 'ANALISTA' && atorId !== pedido.responsavel_id)
    throw new FalhaSolicitacoes('ACESSO_NEGADO');
  return pedido.cliente_id;
}
