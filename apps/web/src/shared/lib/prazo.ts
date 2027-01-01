export function formatarPrazo(meses: number): string {
  return `${meses} ${meses === 1 ? 'mês' : 'meses'}`;
}

export function lerPrazo(texto: string): number | undefined {
  if (!/^[0-9]+$/.test(texto)) return;
  const meses = Number(texto);
  if (Number.isSafeInteger(meses)) return meses;
}
