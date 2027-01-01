const reais = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

export function lerCentavos(texto: string): number | undefined {
  const valor =
    /^(?:R\$[ \u00a0\u202f]?)?([0-9]+|[0-9]{1,3}(?:\.[0-9]{3})+)(?:,([0-9]{1,2}))?$/.exec(
      texto.trim(),
    );
  if (!valor) return;
  const [, inteiro = '', fracao = ''] = valor;
  const centavos = Number(inteiro.replaceAll('.', '') + fracao.padEnd(2, '0'));
  if (Number.isSafeInteger(centavos)) return centavos;
}

export function formatarCentavos(centavos: number): string {
  const digitos = String(Math.abs(centavos)).padStart(3, '0');
  const parteInteira = BigInt(digitos.slice(0, -2));
  const parteFracionaria = digitos.slice(-2);
  const sinal = centavos < 0 ? '-' : '';
  return (
    sinal +
    reais
      .formatToParts(parteInteira)
      .map(({ type, value }) =>
        type === 'fraction' ? parteFracionaria : value,
      )
      .join('')
  );
}
