import type { Prisma, PrismaClient } from '../../../generated/prisma/client';
import { escreverTaxaMensal, validarModalidade } from '../../credito/publico';
import type {
  ConsultasPedido,
  DadosComuns,
  DadosResponsavel,
  DadosTitular,
  LinhaPedido,
} from '../application/acompanhamento';
import type { DestinoPendente } from '../application/enviar-arquivo';
import type { FiltrosFila, LeituraFila } from '../application/fila';
import type { Destino } from '../domain/arquivo';
import { bancoDisponivel, DefeitoDados } from './banco';

const selecaoLinha = {
  id: true,
  status: true,
  versao: true,
  valorCentavos: true,
  prazoMeses: true,
  enviadaEm: true,
} as const;

const selecaoDetalhe = {
  ...selecaoLinha,
  finalidade: true,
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

export class ConsultasPrisma
  implements ConsultasPedido, DestinoPendente, LeituraFila
{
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
            select: {
              ...selecaoLinha,
              modalidadeVersao: { select: { codigo: true } },
            },
          });
          return { pedidos, total };
        },
        { isolationLevel: 'RepeatableRead' },
      ),
    );
    return { itens: pedidos.map(linha), total };
  }

  async lerFila(filtros: FiltrosFila) {
    const {
      pagina,
      tamanho,
      modalidade,
      status,
      risco,
      valorMinCentavos,
      valorMaxCentavos,
    } = filtros;
    const where: Prisma.SolicitacaoWhereInput = {
      status,
      risco,
      modalidadeVersao: modalidade ? { codigo: modalidade } : undefined,
      valorCentavos: {
        gte: limiteInteiro(valorMinCentavos),
        lte: limiteInteiro(valorMaxCentavos),
      },
    };
    const { pedidos, total, analistas } = await bancoDisponivel(() =>
      this.prisma.$transaction(
        async (tx) => {
          const total = await tx.solicitacao.count({ where });
          if (pagina > Math.ceil(total / tamanho))
            return { pedidos: [], total, analistas: [] };
          const pedidos = await tx.solicitacao.findMany({
            where,
            orderBy: [{ enviadaEm: 'desc' }, { id: 'desc' }],
            skip: (pagina - 1) * tamanho,
            take: tamanho,
            select: {
              ...selecaoLinha,
              modalidadeVersao: { select: { codigo: true } },
              risco: true,
              alertaInicial: true,
              responsavelId: true,
            },
          });
          const ids = [
            ...new Set(
              pedidos.flatMap(({ responsavelId }) =>
                responsavelId === null ? [] : [responsavelId],
              ),
            ),
          ];
          const analistas = ids.length
            ? await tx.usuario.findMany({
                where: { id: { in: ids } },
                select: { id: true, nome: true },
              })
            : [];
          return { pedidos, total, analistas };
        },
        { isolationLevel: 'RepeatableRead' },
      ),
    );
    const responsaveis = new Map(
      analistas.map(({ id, nome }) => [id, { id: String(id), nome }] as const),
    );
    return {
      total,
      itens: pedidos.map((pedido) => {
        const responsavel =
          pedido.responsavelId === null
            ? null
            : responsaveis.get(pedido.responsavelId);
        if (responsavel === undefined) throw new DefeitoDados();
        return {
          ...linha(pedido),
          risco: pedido.risco,
          alertaInicial: pedido.alertaInicial,
          responsavel,
        };
      }),
    };
  }

  async detalhe(
    id: string,
    titularId: string,
  ): ReturnType<ConsultasPedido['detalhe']> {
    const solicitacaoId = BigInt(id);
    const leitura = await bancoDisponivel(() =>
      this.prisma.$transaction(
        async (tx) => {
          const identificacao = await tx.solicitacao.findUnique({
            where: { id: solicitacaoId },
            select: { clienteId: true },
          });
          if (!identificacao) return null;
          const clienteId = String(identificacao.clienteId);
          if (clienteId !== titularId) return { clienteId };

          const pedido = await tx.solicitacao.findUniqueOrThrow({
            where: { id: solicitacaoId },
            select: selecaoDetalhe,
          });
          const comuns = await lerComuns(tx, solicitacaoId);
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
          return { clienteId, pedido, comuns, conferencia, eventos };
        },
        { isolationLevel: 'RepeatableRead' },
      ),
    );
    if (!leitura?.pedido) return leitura;
    const { clienteId, pedido, comuns, conferencia, eventos } = leitura;
    if (!eventos.length) throw new Error('Histórico do pedido incompleto.');
    const dados: DadosTitular = {
      ...dadosComuns(pedido, comuns),
      temRendaComprovada: conferencia !== null,
      cronologia: eventos.map((evento) => {
        if (!evento.novoStatus) throw new Error('Evento público sem status.');
        return {
          status: evento.novoStatus,
          ocorridoEm: evento.ocorridoEm.toISOString(),
          mensagemAoCliente: evento.mensagemAoCliente,
        };
      }),
    };
    return { clienteId, dados };
  }

  async detalheResponsavel(
    id: string,
    analistaId: string,
  ): ReturnType<ConsultasPedido['detalheResponsavel']> {
    const solicitacaoId = BigInt(id);
    const leitura = await bancoDisponivel(() =>
      this.prisma.$transaction(
        async (tx) => {
          const identificacao = await tx.solicitacao.findUnique({
            where: { id: solicitacaoId },
            select: { responsavelId: true, clienteId: true },
          });
          if (!identificacao) return null;
          const responsavelId = identificacao.responsavelId?.toString() ?? null;
          if (responsavelId !== analistaId) return { responsavelId };

          const pedido = await tx.solicitacao.findUniqueOrThrow({
            where: { id: solicitacaoId },
            select: {
              ...selecaoDetalhe,
              alertaInicial: true,
              risco: true,
              maiorParcelaCentavos: true,
              minutaValorCentavos: true,
              minutaTaxaBps: true,
              minutaMeses: true,
            },
          });
          const cliente = await tx.usuario.findUniqueOrThrow({
            where: { id: identificacao.clienteId },
            select: { nome: true },
          });
          const comuns = await lerComuns(tx, solicitacaoId);
          const conferencia = await tx.conferenciaRenda.findFirst({
            where: { solicitacaoId, invalidadaEm: null },
            select: {
              versaoDocumentoId: true,
              conferidaEm: true,
              rendaCentavos: true,
            },
          });
          const intervalos = await tx.intervaloAnalise.findMany({
            where: { solicitacaoId },
            orderBy: [{ iniciadoEm: 'desc' }, { id: 'desc' }],
            select: { id: true, iniciadoEm: true, encerradoEm: true },
          });
          return {
            responsavelId,
            pedido,
            comuns,
            cliente,
            conferencia,
            intervalos,
          };
        },
        { isolationLevel: 'RepeatableRead' },
      ),
    );
    if (!leitura?.pedido) return leitura;
    const { responsavelId, pedido, comuns, cliente, conferencia, intervalos } =
      leitura;
    const dados: DadosResponsavel = {
      ...dadosComuns(pedido, comuns),
      nomeCliente: cliente.nome,
      risco: pedido.risco,
      alertaInicial: pedido.alertaInicial,
      maiorParcelaCentavos: pedido.maiorParcelaCentavos,
      conferida: conferencia && {
        versaoDocumentoId: String(conferencia.versaoDocumentoId),
        conferidaEm: conferencia.conferidaEm.toISOString(),
        rendaCentavos: conferencia.rendaCentavos,
      },
      intervalos: intervalos.map(({ id, ...intervalo }) => ({
        intervaloId: String(id),
        ...intervalo,
      })),
      minuta:
        pedido.minutaValorCentavos !== null &&
        pedido.minutaTaxaBps !== null &&
        pedido.minutaMeses !== null
          ? {
              valorCentavos: pedido.minutaValorCentavos,
              taxaMensal: escreverTaxaMensal(pedido.minutaTaxaBps),
              parcelas: pedido.minutaMeses,
            }
          : null,
    };
    return { responsavelId, dados };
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

function limiteInteiro(valor: bigint | undefined) {
  if (valor === undefined) return undefined;
  // A coluna é INTEGER e o maior valor permitido para um pedido é menor.
  return Number(valor > 2_147_483_647n ? 2_147_483_647n : valor);
}

async function lerComuns(tx: Prisma.TransactionClient, solicitacaoId: bigint) {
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
    select: {
      valorCentavos: true,
      taxaMensalBps: true,
      prazoMeses: true,
      parcelaRegularCentavos: true,
      ultimaParcelaCentavos: true,
      totalCentavos: true,
      venceEm: true,
    },
  });
  return { documentos, pendencia, proposta };
}

function dadosComuns(
  pedido: Prisma.SolicitacaoGetPayload<{ select: typeof selecaoDetalhe }>,
  { documentos, pendencia, proposta }: Awaited<ReturnType<typeof lerComuns>>,
): DadosComuns {
  if (
    (pendencia && !pendencia.itens.length) ||
    (pedido.status === 'APROVADA' && !proposta)
  )
    throw new Error('Histórico do pedido incompleto.');

  const documentosPorId = new Map(documentos.map((d) => [d.id, d]));
  const entregues = new Set(
    documentos.flatMap((d) => d.versoes.map((v) => v.itemPendenciaId)),
  );
  return {
    ...linha(pedido),
    finalidade: pedido.finalidade,
    versaoModalidade: pedido.modalidadeVersao.versao,
    taxaMensal: escreverTaxaMensal(pedido.modalidadeVersao.taxaMensalBps),
    documentos: documentos.map((d) => ({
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
            if (!documento) throw new Error('Documento da pendência ausente.');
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
  };
}
