import {
  conversaAberta,
  propostaVencida,
  type AtorPedido,
  type StatusPedido,
} from '../domain/pedido';
import { campoInvalido, FalhaSolicitacoes } from './falha';
import type { CreditoDoPedido } from './portas';

export interface TermosPublicos {
  valorCentavos: number;
  taxaMensal: string;
  parcelas: number;
}

export interface LinhaPedido {
  id: string;
  status: StatusPedido;
  versao: number;
  modalidade: string;
  valorCentavos: number;
  parcelas: number;
  enviadaEm: string;
}

export interface DadosComuns extends LinhaPedido {
  finalidade: string;
  versaoModalidade: number;
  taxaMensal: string;
  documentos: readonly {
    documentoId: string;
    categoria: string;
    descricao: string;
    versoes: readonly {
      versaoDocumentoId: string;
      numero: number;
      tipo: string;
      confirmadaEm: string;
      arquivos: readonly {
        arquivoId: string;
        nomeOriginal: string;
        tipoMime: string;
        tamanhoBytes: number;
        disponivel: boolean;
      }[];
    }[];
  }[];
  pendencia: {
    pendenciaId: string;
    itens: readonly {
      itemId: string;
      documentoId: string;
      categoria: string;
      descricao: string;
      instrucao: string;
      entregue: boolean;
    }[];
  } | null;
  proposta:
    | (TermosPublicos & {
        parcelaRegularCentavos: number;
        ultimaParcelaCentavos: number;
        totalCentavos: number;
        venceEm: string;
      })
    | null;
}

export interface DadosTitular extends DadosComuns {
  temRendaComprovada: boolean;
  cronologia: readonly {
    status: StatusPedido;
    ocorridoEm: string;
    mensagemAoCliente: string | null;
  }[];
}

export interface DadosResponsavel extends DadosComuns {
  nomeCliente: string;
  risco: 'BAIXO' | 'MEDIO' | 'ALTO' | null;
  alertaInicial: boolean;
  conferida: {
    versaoDocumentoId: string;
    conferidaEm: string;
    rendaCentavos: number;
  } | null;
  maiorParcelaCentavos: number;
  intervalos: readonly {
    intervaloId: string;
    iniciadoEm: Date;
    encerradoEm: Date | null;
  }[];
  minuta: TermosPublicos | null;
}

export interface ConsultasPedido {
  listar(
    titularId: string,
    pagina: number,
    tamanho: number,
  ): Promise<{ itens: readonly LinhaPedido[]; total: number }>;
  detalhe(
    id: string,
    titularId: string,
  ): Promise<{ clienteId: string; dados?: DadosTitular } | null>;
  detalheResponsavel(
    id: string,
    responsavelId: string,
  ): Promise<{ responsavelId: string | null; dados?: DadosResponsavel } | null>;
}

export class Acompanhamento {
  constructor(
    private readonly pedidos: ConsultasPedido,
    private readonly agora: () => number,
    private readonly excedeLimite: CreditoDoPedido['excedeLimite'],
  ) {}

  async listar(titularId: string, consulta: Record<string, unknown>) {
    const pagina = lerNumero(consulta.pagina, 1, Number.MAX_VALUE);
    const tamanho = lerNumero(consulta.tamanho, 20, 100);
    if (pagina === undefined || tamanho === undefined)
      throw new FalhaSolicitacoes('CAMPO_INVALIDO', [
        ...(pagina === undefined ? [campoInvalido('pagina')] : []),
        ...(tamanho === undefined ? [campoInvalido('tamanho')] : []),
      ]);
    const { itens, total } = await this.pedidos.listar(
      titularId,
      pagina,
      tamanho,
    );
    return { itens, pagina, tamanho, total };
  }

  async detalhe(ator: AtorPedido, id: string) {
    const instante = this.agora();
    if (ator.perfil === 'ANALISTA')
      return this.detalheResponsavel(ator.id, id, instante);
    const pedido = await this.pedidos.detalhe(id, ator.id);
    if (!pedido || pedido.clienteId !== ator.id)
      throw new FalhaSolicitacoes('NAO_ENCONTRADO');
    if (!pedido.dados) throw new Error('Detalhe indisponível.');
    const { temRendaComprovada, ...dados } = pedido.dados;
    return {
      ...detalheComum(dados, temRendaComprovada, instante),
      visao: 'TITULAR' as const,
    };
  }

  private async detalheResponsavel(
    responsavelId: string,
    id: string,
    instante: number,
  ) {
    const pedido = await this.pedidos.detalheResponsavel(id, responsavelId);
    if (!pedido) throw new FalhaSolicitacoes('NAO_ENCONTRADO');
    if (pedido.responsavelId !== responsavelId)
      throw new FalhaSolicitacoes('ACESSO_NEGADO');
    if (!pedido.dados) throw new Error('Detalhe indisponível.');
    const { conferida, maiorParcelaCentavos, intervalos, ...dados } =
      pedido.dados;
    const [ultimo] = intervalos;
    return {
      ...detalheComum(dados, conferida !== null, instante),
      visao: 'RESPONSAVEL' as const,
      conferencia: conferida && {
        versaoDocumentoId: conferida.versaoDocumentoId,
        conferidaEm: conferida.conferidaEm,
        excedeLimite: this.excedeLimite(
          maiorParcelaCentavos,
          conferida.rendaCentavos,
        ),
      },
      relogio: {
        ultimoIntervalo: ultimo
          ? {
              intervaloId: ultimo.intervaloId,
              iniciadoEm: ultimo.iniciadoEm.toISOString(),
              encerradoEm: ultimo.encerradoEm?.toISOString() ?? null,
            }
          : null,
        tempoAtivoMs: intervalos.reduce(
          (total, intervalo) =>
            total +
            Math.max(
              0,
              (intervalo.encerradoEm?.getTime() ?? instante) -
                intervalo.iniciadoEm.getTime(),
            ),
          0,
        ),
      },
    };
  }
}

function detalheComum<T extends DadosComuns>(
  dados: T,
  temRendaComprovada: boolean,
  instante: number,
) {
  const { proposta } = dados;
  const vencida = proposta
    ? propostaVencida(dados.status, Date.parse(proposta.venceEm), instante)
    : false;
  return {
    ...dados,
    cpfMascarado: '•••.•••.•••-••',
    rendaDeclaradaMascarada: 'R$ ••••,••',
    rendaComprovadaMascarada: temRendaComprovada ? 'R$ ••••,••' : null,
    proposta: proposta && {
      ...proposta,
      maiorParcelaCentavos: Math.max(
        proposta.parcelaRegularCentavos,
        proposta.ultimaParcelaCentavos,
      ),
      jurosCentavos: proposta.totalCentavos - proposta.valorCentavos,
      vencida,
    },
    podeComentar: conversaAberta(dados.status, vencida),
  };
}

export function lerNumero(valor: unknown, padrao: number, maximo: number) {
  if (valor === undefined) return padrao;
  if (typeof valor !== 'string' || !/^\d+$/.test(valor)) return;
  const numero = Number(valor);
  if (Number.isInteger(numero) && numero >= 1 && numero <= maximo)
    return numero;
}
