import { statusDoPedido, type StatusPedido } from '../domain/pedido';
import { lerNumero, type LinhaPedido } from './acompanhamento';
import { campoInvalido, FalhaSolicitacoes } from './falha';
import type { AnalistaDaEquipe } from './responsabilidade';

const riscos = ['BAIXO', 'MEDIO', 'ALTO', 'SEM_CLASSIFICACAO'] as const;
type Risco = Exclude<(typeof riscos)[number], 'SEM_CLASSIFICACAO'>;

export interface FiltrosFila {
  pagina: number;
  tamanho: number;
  modalidade?: string;
  status?: StatusPedido;
  risco?: Risco | null;
  valorMinCentavos?: bigint;
  valorMaxCentavos?: bigint;
}

interface LinhaFila extends LinhaPedido {
  risco: Risco | null;
  alertaInicial: boolean;
  responsavel: AnalistaDaEquipe | null;
}

export interface LeituraFila {
  lerFila(
    filtros: FiltrosFila,
  ): Promise<{ itens: readonly LinhaFila[]; total: number }>;
}

export class ConsultarFila {
  constructor(
    private readonly pedidos: LeituraFila,
    private readonly modalidades: readonly string[],
  ) {}

  async executar(consulta: Record<string, unknown>) {
    const pagina = lerNumero(consulta.pagina, 1, Number.MAX_VALUE);
    const tamanho = lerNumero(consulta.tamanho, 20, 100);
    const modalidade = lerOpcao(consulta.modalidade, this.modalidades);
    const status = lerOpcao(consulta.status, statusDoPedido);
    const risco = lerOpcao(consulta.risco, riscos);
    const valorMinCentavos = lerLimite(consulta.valorMinCentavos);
    const valorMaxCentavos = lerLimite(consulta.valorMaxCentavos);

    if (
      pagina === undefined ||
      tamanho === undefined ||
      modalidade === null ||
      status === null ||
      risco === null ||
      valorMinCentavos === null ||
      valorMaxCentavos === null
    )
      throw new FalhaSolicitacoes('CAMPO_INVALIDO', [
        ...(pagina === undefined ? [campoInvalido('pagina')] : []),
        ...(tamanho === undefined ? [campoInvalido('tamanho')] : []),
        ...(modalidade === null ? [campoInvalido('modalidade')] : []),
        ...(status === null ? [campoInvalido('status')] : []),
        ...(risco === null ? [campoInvalido('risco')] : []),
        ...(valorMinCentavos === null
          ? [campoInvalido('valorMinCentavos')]
          : []),
        ...(valorMaxCentavos === null
          ? [campoInvalido('valorMaxCentavos')]
          : []),
      ]);

    if (
      valorMinCentavos !== undefined &&
      valorMaxCentavos !== undefined &&
      valorMinCentavos > valorMaxCentavos
    )
      throw new FalhaSolicitacoes('FAIXA_INVALIDA');

    const { itens, total } = await this.pedidos.lerFila({
      pagina,
      tamanho,
      modalidade,
      status,
      risco: risco === 'SEM_CLASSIFICACAO' ? null : risco,
      valorMinCentavos,
      valorMaxCentavos,
    });
    return { itens, pagina, tamanho, total };
  }
}

function lerOpcao<T extends string>(valor: unknown, opcoes: readonly T[]) {
  if (valor === undefined) return undefined;
  return opcoes.find((opcao) => opcao === valor) ?? null;
}

function lerLimite(valor: unknown) {
  if (valor === undefined) return undefined;
  return typeof valor === 'string' && /^[0-9]+$/.test(valor)
    ? BigInt(valor)
    : null;
}
