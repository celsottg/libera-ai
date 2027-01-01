import type { paths } from '@libera-ai/api-client';
import { lerCentavos } from '../../../shared/lib/centavos';
import { modalidadesCredito } from '../../../shared/lib/simulacao-credito';
import { paginaDaUrl, statusPedido } from './pedido';

type Consulta = NonNullable<
  paths['/solicitacoes']['get']['parameters']['query']
>;
export type FiltrosFila = Omit<Consulta, 'tamanho'> & { pagina: number };
type CampoValor = 'valorMinCentavos' | 'valorMaxCentavos';
type Valores = Pick<FiltrosFila, CampoValor>;

export const riscoPedido = {
  BAIXO: { rotulo: 'Risco baixo', variante: 'sucesso' },
  MEDIO: { rotulo: 'Risco médio', variante: 'atencao' },
  ALTO: { rotulo: 'Risco alto', variante: 'perigo' },
  SEM_CLASSIFICACAO: {
    rotulo: 'Sem classificação',
    variante: 'sem-classificacao',
  },
} as const;

const riscos = Object.keys(riscoPedido) as (keyof typeof riscoPedido)[];
const status = Object.keys(statusPedido) as (keyof typeof statusPedido)[];
const nomesFiltros = [
  'modalidade',
  'status',
  'risco',
  'valorMinCentavos',
  'valorMaxCentavos',
] as const;

export const erroFaixa = 'O valor mínimo não pode superar o máximo.';

function valorUnico(params: URLSearchParams, nome: string) {
  const [valor, repetido] = params.getAll(nome);
  return repetido === undefined ? valor : undefined;
}

function limite(valor: string | undefined) {
  if (!valor || !/^[0-9]+$/.test(valor)) return;
  const numero = Number(valor);
  if (Number.isSafeInteger(numero)) return numero;
}

function invertida(minimo: number | undefined, maximo: number | undefined) {
  return minimo !== undefined && maximo !== undefined && minimo > maximo;
}

export function filtrosDaUrl(search: string): FiltrosFila {
  const params = new URLSearchParams(search);
  const filtros: FiltrosFila = { pagina: paginaDaUrl(search) };
  const modalidade = modalidadesCredito.find(
    (opcao) => opcao === valorUnico(params, 'modalidade'),
  );
  const situacao = status.find(
    (opcao) => opcao === valorUnico(params, 'status'),
  );
  const risco = riscos.find((opcao) => opcao === valorUnico(params, 'risco'));
  const minimo = limite(valorUnico(params, 'valorMinCentavos'));
  const maximo = limite(valorUnico(params, 'valorMaxCentavos'));
  if (modalidade) filtros.modalidade = modalidade;
  if (situacao) filtros.status = situacao;
  if (risco) filtros.risco = risco;
  if (!invertida(minimo, maximo)) {
    if (minimo !== undefined) filtros.valorMinCentavos = minimo;
    if (maximo !== undefined) filtros.valorMaxCentavos = maximo;
  }
  return filtros;
}

export function contarFiltros(filtros: FiltrosFila) {
  return nomesFiltros.filter((nome) => filtros[nome] !== undefined).length;
}

export function buscaDaFila(filtros: FiltrosFila) {
  const params = new URLSearchParams();
  for (const nome of nomesFiltros) {
    const valor = filtros[nome];
    if (valor !== undefined) params.set(nome, String(valor));
  }
  if (filtros.pagina !== 1) params.set('pagina', String(filtros.pagina));
  const search = params.toString();
  return search ? '?' + search : '';
}

export function validarFaixa(
  minimo: string,
  maximo: string,
):
  | { valores: Valores; erros?: never }
  | { valores?: never; erros: Partial<Record<CampoValor, string>> } {
  const valorMinCentavos = lerCentavos(minimo);
  const valorMaxCentavos = lerCentavos(maximo);
  const erros: Partial<Record<CampoValor, string>> = {};
  if (minimo.trim() && valorMinCentavos === undefined)
    erros.valorMinCentavos = 'Informe um valor válido.';
  if (maximo.trim() && valorMaxCentavos === undefined)
    erros.valorMaxCentavos = 'Informe um valor válido.';
  if (invertida(valorMinCentavos, valorMaxCentavos))
    return {
      erros: { valorMinCentavos: erroFaixa, valorMaxCentavos: erroFaixa },
    };
  if (Object.keys(erros).length) return { erros };
  return {
    valores: {
      ...(valorMinCentavos === undefined ? {} : { valorMinCentavos }),
      ...(valorMaxCentavos === undefined ? {} : { valorMaxCentavos }),
    },
  };
}
