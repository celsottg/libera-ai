const maxTaxaMensalBps = 1_000;

export function validarTaxaMensalBps(taxaMensalBps: number): void {
  if (
    !Number.isInteger(taxaMensalBps) ||
    taxaMensalBps < 0 ||
    taxaMensalBps > maxTaxaMensalBps
  )
    throw new RangeError('Taxa mensal inválida.');
}

export function lerTaxaMensal(valor: unknown): number {
  if (typeof valor !== 'string' || !/^0(?:\.[0-9]{1,4})?$/.test(valor))
    throw new RangeError('Taxa mensal inválida.');

  const [, fracao = ''] = valor.split('.');
  const taxaMensalBps = Number(fracao.padEnd(4, '0'));
  validarTaxaMensalBps(taxaMensalBps);
  return taxaMensalBps;
}

export function escreverTaxaMensal(taxaMensalBps: number): string {
  validarTaxaMensalBps(taxaMensalBps);
  if (taxaMensalBps === 0) return '0';
  const digitos = String(taxaMensalBps).padStart(4, '0').replace(/0+$/, '');
  return `0.${digitos}`;
}
