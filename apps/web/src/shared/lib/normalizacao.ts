export function normalizarEmail(texto: string): string {
  return texto.trim().toLowerCase();
}

export function normalizarNome(texto: string): string {
  return texto.replace(/\r\n?/g, '\n').normalize('NFC').trim();
}

export function normalizarResposta(texto: string): string {
  return texto.normalize('NFC').trim().toLowerCase().replace(/\s+/gu, ' ');
}
