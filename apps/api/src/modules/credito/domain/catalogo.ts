export const modalidades = ['PESSOAL', 'CONSIGNADO', 'VEICULOS'] as const;
export type Modalidade = (typeof modalidades)[number];

export interface VersaoModalidade {
  readonly id: bigint | string;
  readonly codigo: string;
  readonly nome: string;
  readonly versao: number;
  readonly taxaMensalBps: number;
  readonly vigenteDesde: Date;
}

export const limitesCredito = {
  valorMinCentavos: 100_000,
  valorMaxCentavos: 5_000_000,
  parcelasMin: 6,
  parcelasMax: 48,
} as const;

export function modalidadesVigentes(
  versoes: readonly VersaoModalidade[],
  instante: number,
): ReadonlyMap<string, VersaoModalidade> {
  const vigentes = new Map<string, VersaoModalidade>();
  for (const versao of versoes) {
    const inicio = versao.vigenteDesde.getTime();
    if (inicio > instante) continue;
    const anterior = vigentes.get(versao.codigo);
    if (!anterior || inicio > anterior.vigenteDesde.getTime())
      vigentes.set(versao.codigo, versao);
  }
  return vigentes;
}
