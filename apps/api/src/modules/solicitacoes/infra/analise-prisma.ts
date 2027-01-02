import { instanteNaoAnterior } from '../domain/tempo-analise';
import type { PrismaClient } from '../../../generated/prisma/client';
import type { AnaliseBloqueada, RegistroAnalise } from '../application/analise';
import { DefeitoDados } from './banco';
import { comPedidoBloqueado } from './pedido-bloqueado';

const selecionarIntervalo = {
  id: true,
  iniciadoEm: true,
  encerradoEm: true,
} as const;

function intervaloDaLinha({
  id,
  ...intervalo
}: {
  id: bigint;
  iniciadoEm: Date;
  encerradoEm: Date | null;
}) {
  return { intervaloId: String(id), ...intervalo };
}

export class AnalisePrisma implements RegistroAnalise {
  constructor(private readonly prisma: PrismaClient) {}

  sobBloqueio<T>(
    id: string,
    executar: (analise: AnaliseBloqueada) => Promise<T>,
  ) {
    return comPedidoBloqueado(this.prisma, id, (tx, solicitacaoId, pedido) => {
      async function abrir(autorId: string, instante: Date) {
        const intervalo = await tx.intervaloAnalise.create({
          data: {
            solicitacaoId,
            analistaId: BigInt(autorId),
            iniciadoEm: instante,
          },
          select: selecionarIntervalo,
        });
        return intervaloDaLinha(intervalo);
      }
      return executar({
        pedido,
        async intervalos() {
          const linhas = await tx.intervaloAnalise.findMany({
            where: { solicitacaoId },
            orderBy: [{ iniciadoEm: 'desc' }, { id: 'desc' }],
            select: selecionarIntervalo,
          });
          return linhas.map(intervaloDaLinha);
        },
        abrir,
        async encerrar(intervaloId, instante) {
          await tx.intervaloAnalise.update({
            where: { id: BigInt(intervaloId) },
            data: { encerradoEm: instante, motivoFim: 'PAUSA' },
            select: { id: true },
          });
        },
        async riscoAtual() {
          const { risco } = await tx.solicitacao.findUniqueOrThrow({
            where: { id: solicitacaoId },
            select: { risco: true },
          });
          return risco;
        },
        async classificar(risco, versao) {
          await tx.solicitacao.update({
            where: { id: solicitacaoId },
            data: { risco, versao },
            select: { id: true },
          });
        },
        async versaoAtualDoComprovante(versaoDocumentoId) {
          const versao = await tx.versaoDocumento.findFirst({
            where: {
              id: BigInt(versaoDocumentoId),
              solicitacaoId,
              documento: { categoria: 'RENDA' },
            },
            select: { documentoId: true },
          });
          if (!versao) return null;
          const atual = await tx.versaoDocumento.findFirstOrThrow({
            where: { documentoId: versao.documentoId },
            orderBy: { numero: 'desc' },
            select: { id: true },
          });
          return String(atual.id);
        },
        async dadosRenda() {
          const {
            rendaDeclaradaCentavos,
            maiorParcelaCentavos,
            minutaValorCentavos,
            minutaTaxaBps,
            minutaMeses,
          } = await tx.solicitacao.findUniqueOrThrow({
            where: { id: solicitacaoId },
            select: {
              rendaDeclaradaCentavos: true,
              maiorParcelaCentavos: true,
              minutaValorCentavos: true,
              minutaTaxaBps: true,
              minutaMeses: true,
            },
          });
          return {
            rendaDeclaradaCentavos,
            maiorParcelaCentavos,
            minuta:
              minutaValorCentavos !== null &&
              minutaTaxaBps !== null &&
              minutaMeses !== null
                ? {
                    valorCentavos: minutaValorCentavos,
                    taxaMensalBps: minutaTaxaBps,
                    meses: minutaMeses,
                  }
                : null,
          };
        },
        async conferir(autorId, nova, versao, instante) {
          const anterior = await tx.conferenciaRenda.findFirst({
            where: { solicitacaoId, invalidadaEm: null },
            select: { id: true, conferidaEm: true },
          });
          const conferidaEm = anterior
            ? instanteNaoAnterior(instante, anterior.conferidaEm)
            : new Date(instante);
          if (anterior) {
            await tx.conferenciaRenda.update({
              where: { id: anterior.id },
              data: {
                invalidadaEm: conferidaEm,
                motivoInvalidacao: 'NOVA_CONFERENCIA',
              },
              select: { id: true },
            });
          }
          await tx.conferenciaRenda.create({
            data: {
              solicitacaoId,
              analistaId: BigInt(autorId),
              versaoDocumentoId: BigInt(nova.versaoDocumentoId),
              rendaCentavos: nova.rendaComprovadaCentavos,
              justificativa: nova.justificativa ?? null,
              conferidaEm,
            },
            select: { id: true },
          });
          await tx.solicitacao.update({
            where: { id: solicitacaoId },
            data: { versao },
            select: { id: true },
          });
          return conferidaEm;
        },
        async iniciar(autorId, versao, instante) {
          const ultimoEvento = await tx.eventoAuditoria.findFirst({
            where: { solicitacaoId },
            orderBy: { sequencia: 'desc' },
            select: { sequencia: true },
          });
          if (!ultimoEvento) throw new DefeitoDados();
          const analistaId = BigInt(autorId);
          await tx.solicitacao.update({
            where: { id: solicitacaoId },
            data: { status: 'EM_ANALISE', versao },
            select: { id: true },
          });
          const intervalo = await abrir(autorId, instante);
          await tx.eventoAuditoria.create({
            data: {
              solicitacaoId,
              autorId: analistaId,
              tipo: 'TRANSICAO',
              tipoAutor: 'USUARIO',
              perfilAutor: 'ANALISTA',
              statusAnterior: 'SOLICITADA',
              novoStatus: 'EM_ANALISE',
              ocorridoEm: instante,
              sequencia: ultimoEvento.sequencia + 1,
              versaoPedido: versao,
            },
            select: { id: true },
          });
          return intervalo;
        },
      });
    });
  }
}
