export const formatoTaxaMensal = /^0(?:\.(?:0[0-9]{0,3}|10{0,3}))?$/;

export function formatarTaxaMensal(taxa: string): string {
  const [, fracao = ''] = taxa.split('.');
  const percentual = fracao.padEnd(4, '0');
  return `${percentual.slice(0, 2).replace(/^0(?=\d)/, '')},${percentual.slice(2)}% a.m.`;
}
