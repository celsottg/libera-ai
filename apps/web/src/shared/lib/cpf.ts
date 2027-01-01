const formatoCpf = /^(?:[0-9]{11}|[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2})$/;

export function validarCpf(valor: string): string | undefined {
  if (!formatoCpf.test(valor)) return;

  const cpf = valor.replace(/[.-]/g, '');
  if (/^(\d)\1{10}$/.test(cpf)) return;

  const digitos = Array.from(cpf, Number);
  for (const tamanho of [9, 10]) {
    const soma = digitos
      .slice(0, tamanho)
      .reduce(
        (total, digito, indice) => total + digito * (tamanho + 1 - indice),
        0,
      );
    if (((soma * 10) % 11) % 10 !== digitos[tamanho]) return;
  }
  return cpf;
}

export function formatarCpf(valor: string): string {
  const cpf = validarCpf(valor);
  if (!cpf) return valor;
  return `${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}`;
}
