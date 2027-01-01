import {
  conversaAberta,
  propostaVencida,
  type AtorPedido,
  type StatusPedido,
} from '../domain/pedido';
import { campoInvalido, FalhaSolicitacoes } from './falha';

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

export interface DadosTitular extends LinhaPedido {
  finalidade: string;
  versaoModalidade: number;
  taxaMensal: string;
  temRendaComprovada: boolean;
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
  cronologia: readonly {
    status: StatusPedido;
    ocorridoEm: string;
    mensagemAoCliente: string | null;
  }[];
}

export interface ConsultasPedido {
  listar(
    titularId: string,
    pagina: number,
    tamanho: number,
  ): Promise<{ itens: readonly LinhaPedido[]; total: number }>;
  detalhe(
    id: string,
    titularId?: string,
  ): Promise<{ clienteId: string; dados?: DadosTitular } | null>;
}

export class Acompanhamento {
  constructor(
    private readonly pedidos: ConsultasPedido,
    private readonly agora: () => number,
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
    const pedido = await this.pedidos.detalhe(
      id,
      ator.perfil === 'CLIENTE' ? ator.id : undefined,
    );
    if (!pedido || (ator.perfil === 'CLIENTE' && pedido.clienteId !== ator.id))
      throw new FalhaSolicitacoes('NAO_ENCONTRADO');
    if (ator.perfil === 'ANALISTA')
      throw new FalhaSolicitacoes('ACESSO_NEGADO');
    if (!pedido.dados) throw new Error('Detalhe indisponível.');
    const { temRendaComprovada, proposta, ...dados } = pedido.dados;
    const vencida = proposta
      ? propostaVencida(dados.status, Date.parse(proposta.venceEm), instante)
      : false;
    return {
      ...dados,
      visao: 'TITULAR',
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
}

function lerNumero(valor: unknown, padrao: number, maximo: number) {
  if (valor === undefined) return padrao;
  if (typeof valor !== 'string' || !/^\d+$/.test(valor)) return;
  const numero = Number(valor);
  if (Number.isInteger(numero) && numero >= 1 && numero <= maximo)
    return numero;
}
