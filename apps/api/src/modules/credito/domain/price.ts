import { validarTaxaMensalBps } from './taxa';

export interface Termos {
  valorCentavos: number;
  taxaMensalBps: number;
  meses: number;
}

interface Cronograma {
  parcelasCentavos: readonly number[];
  maiorParcelaCentavos: number;
  totalCentavos: number;
  jurosCentavos: number;
}

export function calcularPrice({
  valorCentavos,
  taxaMensalBps,
  meses,
}: Termos): Cronograma {
  if (!Number.isSafeInteger(valorCentavos) || valorCentavos < 1)
    throw new RangeError('Principal inválido.');
  if (!Number.isSafeInteger(meses) || meses < 1)
    throw new RangeError('Prazo inválido.');
  validarTaxaMensalBps(taxaMensalBps);

  const principal = BigInt(valorCentavos);
  const base = 10_000n;
  const taxa = BigInt(taxaMensalBps);
  const fator = base + taxa;
  const prazo = BigInt(meses);
  const regular = prestacaoRegular(principal, taxa, base, prazo);

  // O saldo conserva a fração exata a cada mês.
  let saldo = principal;
  let denominador = 1n;
  const parcelasCentavos: number[] = [];
  for (let mes = 1; mes < meses; mes++) {
    denominador *= base;
    saldo = saldo * fator - regular * denominador;
    parcelasCentavos.push(Number(regular));
  }
  const ultima = arredondar(saldo * fator, denominador * base);
  if (ultima < 1n)
    throw new RangeError('Última parcela inferior a um centavo.');
  parcelasCentavos.push(Number(ultima));

  const total = regular * BigInt(meses - 1) + ultima;
  const maior = ultima > regular ? ultima : regular;
  return {
    parcelasCentavos,
    maiorParcelaCentavos: Number(maior),
    totalCentavos: Number(total),
    jurosCentavos: Number(total - principal),
  };
}

function prestacaoRegular(
  principal: bigint,
  taxa: bigint,
  base: bigint,
  prazo: bigint,
): bigint {
  if (taxa === 0n) return arredondar(principal, prazo);
  const potencia = (base + taxa) ** prazo;
  return arredondar(
    principal * taxa * potencia,
    base * (potencia - base ** prazo),
  );
}

function arredondar(numerador: bigint, denominador: bigint): bigint {
  return (2n * numerador + denominador) / (2n * denominador);
}
