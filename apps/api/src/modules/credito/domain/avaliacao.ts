import { limitesCredito } from './catalogo';
import { calcularPrice, type Termos } from './price';

export function avaliarCondicoesCredito(termos: Termos, rendaCentavos: number) {
  if (
    !Number.isInteger(rendaCentavos) ||
    rendaCentavos < 1 ||
    rendaCentavos > 100_000_000
  )
    throw new RangeError('Renda mensal inválida.');

  const { valorMinCentavos, valorMaxCentavos, parcelasMin, parcelasMax } =
    limitesCredito;
  if (
    termos.valorCentavos < valorMinCentavos ||
    termos.valorCentavos > valorMaxCentavos ||
    termos.meses < parcelasMin ||
    termos.meses > parcelasMax
  )
    throw new RangeError('Termos fora dos limites do crédito.');

  const { parcelasCentavos, maiorParcelaCentavos, totalCentavos } =
    calcularPrice(termos);
  return {
    parcelasCentavos,
    maiorParcelaCentavos,
    totalCentavos,
    excedeLimite: excedeComprometimento(maiorParcelaCentavos, rendaCentavos),
  };
}

export function excedeComprometimento(
  maiorParcelaCentavos: number,
  rendaCentavos: number,
) {
  return BigInt(maiorParcelaCentavos) * 100n > BigInt(rendaCentavos) * 30n;
}
