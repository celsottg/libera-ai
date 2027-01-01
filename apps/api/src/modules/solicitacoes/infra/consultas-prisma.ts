import type { PrismaClient } from '../../../generated/prisma/client';
import { escreverTaxaMensal, validarModalidade } from '../../credito/publico';
import type {
  ConsultasPedido,
  DadosTitular,
  LinhaPedido,
} from '../application/acompanhamento';
import type { DestinoPendente } from '../application/enviar-arquivo';
import type { Destino } from '../domain/arquivo';
import { bancoDisponivel } from './banco';

const selecaoLinha = {
  id: true,
  status: true,
  versao: true,
  valorCentavos: true,
  prazoMeses: true,
  enviadaEm: true,
  modalidadeVersao: {
    select: { codigo: true, taxaMensalBps: true, versao: true },
  },
} as const;

type LinhaBanco = {
  id: bigint;
  status: LinhaPedido['status'];
  versao: number;
  valorCentavos: number;
  prazoMeses: number;
  enviadaEm: Date;
  modalidadeVersao: { codigo: string };
};

function linha(pedido: LinhaBanco): LinhaPedido {
  return {
    id: String(pedido.id),
    status: pedido.status,
    versao: pedido.versao,
    modalidade: validarModalidade(pedido.modalidadeVersao.codigo),
    valorCentavos: pedido.valorCentavos,
    parcelas: pedido.prazoMeses,
    enviadaEm: pedido.enviadaEm.toISOString(),
  };
}

export class ConsultasPrisma implements ConsultasPedido, DestinoPendente {
  constructor(private readonly prisma: PrismaClient) {}

  async listar(titularId: string, pagina: number, tamanho: number) {
    const where = { clienteId: BigInt(titularId) };
    const { pedidos, total } = await bancoDisponivel(() =>
      this.prisma.$transaction(
        async (tx) => {
          const total = await tx.solicitacao.count({ where });
          if (pagina > Math.ceil(total / tamanho))
            return { pedidos: [], total };
          const pedidos = await tx.solicitacao.findMany({
            where,
            orderBy: [{ enviadaEm: 'desc' }, { id: 'desc' }],
            skip: (pagina - 1) * tamanho,
            take: tamanho,
            select: selecaoLinha,
          });
          return { pedidos, total };
        },
        { isolationLevel: 'RepeatableRead' },
      ),
    );
    return { itens: pedidos.map(linha), total };
  }

  async detalhe(id: string, titularId?: string) {
    const pedido = await bancoDisponivel(() =>
      this.prisma.$transaction(
        async (tx) => {
          const identificacao = await tx.solicitacao.findUnique({
            where: { id: BigInt(id) },
            select: { clienteId: true },
          });
          if (!identificacao) return null;
          if (String(identificacao.clienteId) !== titularId)
            return { identificacao, detalhe: null };
          const solicitacaoId = BigInt(id);
          const dados = await tx.solicitacao.findUniqueOrThrow({
            where: { id: solicitacaoId },
            select: { ...selecaoLinha, finalidade: true },
          });
          // Relações irmãs numa seleção do Prisma disparam consultas paralelas
          // no mesmo cliente pg. Mantemos o snapshot com leituras sequenciais.
          const documentos = await tx.documento.findMany({
            where: { solicitacaoId },
            orderBy: [{ categoria: 'asc' }, { id: 'asc' }],
            select: {
              id: true,
              categoria: true,
              descricao: true,
              versoes: {
                orderBy: { numero: 'asc' },
                select: {
                  id: true,
                  numero: true,
                  tipoDocumento: true,
                  confirmadaEm: true,
                  itemPendenciaId: true,
                  arquivos: {
                    orderBy: { posicao: 'asc' },
                    select: {
                      id: true,
                      nomeOriginal: true,
                      tipoMime: true,
                      tamanhoBytes: true,
                      descartadoEm: true,
                    },
                  },
                },
              },
            },
          });
          const pendencia = await tx.pendencia.findFirst({
            where: { solicitacaoId, encerradaEm: null },
            select: {
              id: true,
              itens: {
                orderBy: { id: 'asc' },
                select: { id: true, documentoId: true, instrucao: true },
              },
            },
          });
          const proposta = await tx.proposta.findUnique({
            where: { solicitacaoId },
          });
          const conferencia = await tx.conferenciaRenda.findFirst({
            where: { solicitacaoId, invalidadaEm: null },
            select: { id: true },
          });
          const eventos = await tx.eventoAuditoria.findMany({
            where: { solicitacaoId, tipo: { not: 'RETIFICACAO' } },
            orderBy: { sequencia: 'asc' },
            select: {
              novoStatus: true,
              ocorridoEm: true,
              mensagemAoCliente: true,
            },
          });
          const detalhe = {
            ...dados,
            documentos,
            pendencia,
            proposta,
            conferencia,
            eventos,
          };
          return { identificacao, detalhe };
        },
        { isolationLevel: 'RepeatableRead' },
      ),
    );
    if (!pedido) return null;
    const clienteId = String(pedido.identificacao.clienteId);
    const detalhe = pedido.detalhe;
    if (!detalhe) return { clienteId };

    const { proposta, pendencia } = detalhe;
    if (
      !detalhe.eventos.length ||
      (pendencia && !pendencia.itens.length) ||
      (detalhe.status === 'APROVADA' && !proposta)
    )
      throw new Error('Histórico do pedido incompleto.');
    const documentosPorId = new Map(detalhe.documentos.map((d) => [d.id, d]));
    const entregues = new Set(
      detalhe.documentos.flatMap((d) =>
        d.versoes.map((v) => v.itemPendenciaId),
      ),
    );
    const dados: DadosTitular = {
      ...linha(detalhe),
      finalidade: detalhe.finalidade,
      versaoModalidade: detalhe.modalidadeVersao.versao,
      taxaMensal: escreverTaxaMensal(detalhe.modalidadeVersao.taxaMensalBps),
      temRendaComprovada: detalhe.conferencia !== null,
      documentos: detalhe.documentos.map((d) => ({
        documentoId: String(d.id),
        categoria: d.categoria,
        descricao: d.descricao,
        versoes: d.versoes.map((v) => ({
          versaoDocumentoId: String(v.id),
          numero: v.numero,
          tipo: v.tipoDocumento,
          confirmadaEm: v.confirmadaEm.toISOString(),
          arquivos: v.arquivos.map((a) => ({
            arquivoId: String(a.id),
            nomeOriginal: a.nomeOriginal,
            tipoMime: a.tipoMime,
            tamanhoBytes: a.tamanhoBytes,
            disponivel: !a.descartadoEm,
          })),
        })),
      })),
      pendencia: pendencia
        ? {
            pendenciaId: String(pendencia.id),
            itens: pendencia.itens.map((item) => {
              const documento = documentosPorId.get(item.documentoId);
              if (!documento)
                throw new Error('Documento da pendência ausente.');
              return {
                itemId: String(item.id),
                documentoId: String(item.documentoId),
                categoria: documento.categoria,
                descricao: documento.descricao,
                instrucao: item.instrucao,
                entregue: entregues.has(item.id),
              };
            }),
          }
        : null,
      proposta: proposta
        ? {
            valorCentavos: proposta.valorCentavos,
            taxaMensal: escreverTaxaMensal(proposta.taxaMensalBps),
            parcelas: proposta.prazoMeses,
            parcelaRegularCentavos: proposta.parcelaRegularCentavos,
            ultimaParcelaCentavos: proposta.ultimaParcelaCentavos,
            totalCentavos: proposta.totalCentavos,
            venceEm: proposta.venceEm.toISOString(),
          }
        : null,
      cronologia: detalhe.eventos.map((e) => {
        if (!e.novoStatus) throw new Error('Evento público sem status.');
        return {
          status: e.novoStatus,
          ocorridoEm: e.ocorridoEm.toISOString(),
          mensagemAoCliente: e.mensagemAoCliente,
        };
      }),
    };
    return { clienteId, dados };
  }

  async destinoPendente(
    titularId: string,
    destino: Extract<Destino, { tipo: 'PENDENCIA' }>,
  ) {
    const solicitacaoId = BigInt(destino.solicitacaoId);
    const itemId = BigInt(destino.itemId);
    return bancoDisponivel(() =>
      this.prisma.$transaction(
        async (tx) => {
          const item = await tx.itemPendencia.findFirst({
            where: {
              id: itemId,
              solicitacaoId,
              pendenciaId: BigInt(destino.pendenciaId),
              pendencia: { solicitacao: { clienteId: BigInt(titularId) } },
            },
            select: {
              pendencia: {
                select: {
                  encerradaEm: true,
                  solicitacao: { select: { status: true } },
                },
              },
            },
          });
          if (!item) return 'ausente';
          if (
            item.pendencia.encerradaEm ||
            item.pendencia.solicitacao.status !== 'PENDENTE_DOCUMENTACAO'
          )
            return 'fechado';
          const entrega = await tx.versaoDocumento.findFirst({
            where: { solicitacaoId, itemPendenciaId: itemId },
            select: { id: true },
          });
          return entrega ? 'fechado' : 'aberto';
        },
        { isolationLevel: 'RepeatableRead' },
      ),
    );
  }

  async vinculados(objetos: string[]) {
    const arquivos = await bancoDisponivel(() =>
      this.prisma.arquivo.findMany({
        where: { objetoStorage: { in: objetos } },
        select: { objetoStorage: true },
      }),
    );
    return arquivos.map(({ objetoStorage }) => objetoStorage);
  }
}
