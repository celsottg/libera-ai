import type { components } from '@libera-ai/api-client';

type Status = components['schemas']['DetalheTitular']['status'];
type Modalidade = components['schemas']['DetalheTitular']['modalidade'];
type Visao = 'TITULAR' | 'RESPONSAVEL';

export const nomesModalidades: Record<Modalidade, string> = {
  PESSOAL: 'Crédito pessoal',
  CONSIGNADO: 'Consignado',
  VEICULOS: 'Financiamento de veículos',
};

export const statusPedido = {
  SOLICITADA: { rotulo: 'Solicitada', variante: 'neutro' },
  EM_ANALISE: { rotulo: 'Em análise', variante: 'info' },
  PENDENTE_DOCUMENTACAO: {
    rotulo: 'Pendente Documentação',
    variante: 'atencao',
  },
  APROVADA: { rotulo: 'Aprovada', variante: 'sucesso' },
  REPROVADA: { rotulo: 'Reprovada', variante: 'perigo' },
  CONTRATADA: { rotulo: 'Contratada', variante: 'contratada' },
  CANCELADA: { rotulo: 'Cancelada', variante: 'encerrado' },
} as const satisfies Record<Status, { rotulo: string; variante: string }>;

const acoesTitular = {
  SOLICITADA: ['desistir'],
  EM_ANALISE: ['desistir'],
  PENDENTE_DOCUMENTACAO: ['entregar', 'desistir'],
  APROVADA: ['aceitar', 'recusar'],
  REPROVADA: [],
  CONTRATADA: [],
  CANCELADA: [],
} as const satisfies Record<Status, readonly string[]>;

const acoesResponsavel = {
  SOLICITADA: ['iniciar', 'transferir'],
  EM_ANALISE: ['classificar', 'conferir', 'transferir'],
  PENDENTE_DOCUMENTACAO: ['transferir'],
  APROVADA: ['transferir'],
  REPROVADA: [],
  CONTRATADA: [],
  CANCELADA: [],
} as const satisfies Record<Status, readonly string[]>;

export function acoesDoPedido(
  visao: Visao,
  status: Status,
  vencida: boolean,
  intervalo?: { encerradoEm: string | null } | null,
): readonly string[] {
  if (visao === 'RESPONSAVEL') {
    const acoes = acoesResponsavel[status];
    if (status === 'EM_ANALISE' && intervalo)
      return [intervalo.encerradoEm === null ? 'pausar' : 'retomar', ...acoes];
    return acoes;
  }
  if (status === 'APROVADA' && vencida) return [];
  return acoesTitular[status];
}

export const tiposMime = [
  'application/pdf',
  'image/jpeg',
  'image/png',
] as const;
export type TipoMime = (typeof tiposMime)[number];
const formatos: Record<string, TipoMime> = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
};
export const nomeFormato: Record<TipoMime, string> = {
  'application/pdf': 'PDF',
  'image/jpeg': 'JPG',
  'image/png': 'PNG',
};
export const maximoArquivos = 3;
export const maximoBytes = 5_000_000;

export function validarArquivo(
  arquivo: Pick<File, 'name' | 'type' | 'size'>,
  quantidade: number,
) {
  if (arquivo.size > maximoBytes) return 'Acima de 5 MB';
  if (arquivo.size === 0) return 'O arquivo está vazio.';
  const extensao = /\.([^.]+)$/.exec(arquivo.name)?.[1]?.toLowerCase();
  if (
    !extensao ||
    !Object.hasOwn(formatos, extensao) ||
    formatos[extensao] !== arquivo.type
  )
    return 'Formato não aceito. Use PDF, JPG ou PNG.';
  if (quantidade >= maximoArquivos)
    return 'Envie até 3 arquivos por documento.';
}

const decimal = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

export function formatarTamanho(bytes: number) {
  if (bytes >= 1_000_000) return decimal.format(bytes / 1_000_000) + ' MB';
  if (bytes >= 1_000) return decimal.format(bytes / 1_000) + ' KB';
  return decimal.format(bytes) + ' B';
}

export function paginaDaUrl(search: string) {
  const [pagina, outra] = new URLSearchParams(search).getAll('pagina');
  if (!pagina || outra !== undefined || !/^\d+$/.test(pagina)) return 1;
  const numero = Number(pagina);
  return Number.isSafeInteger(numero) && numero > 0 ? numero : 1;
}

export type GrupoInicial = 'identidade' | 'renda';

export function indicesParaReenvio(
  campos: readonly string[],
  ids: Record<GrupoInicial, readonly number[]>,
) {
  const encontrados = new Set<number>();
  for (const campo of campos) {
    const partes = /^(identidade|renda)\.referencias(?:\[(\d+)\])?$/.exec(
      campo,
    );
    if (!partes) continue;
    const arquivos = ids[partes[1] as GrupoInicial];
    const posicao = partes[2];
    for (const id of posicao === undefined
      ? arquivos
      : arquivos.slice(Number(posicao), Number(posicao) + 1))
      encontrados.add(id);
  }
  return encontrados.size
    ? [...encontrados]
    : [...ids.identidade, ...ids.renda];
}
