export type CodigoCampo =
  'CAMPO_INVALIDO' | 'FORA_DA_FAIXA' | 'SENHA_EXCEDE_BYTES';

export class CampoInvalido extends Error {
  constructor(
    readonly campo: string,
    readonly codigo: CodigoCampo = 'CAMPO_INVALIDO',
  ) {
    super(codigo);
  }
}

export function validarCpf(valor: unknown): string {
  if (
    typeof valor !== 'string' ||
    !/^(?:[0-9]{11}|[0-9]{3}\.[0-9]{3}\.[0-9]{3}-[0-9]{2})$/.test(valor)
  )
    throw new CampoInvalido('cpf');

  const cpf = valor.replace(/[.-]/g, '');
  const digitos = [...cpf].map(Number);
  if (/^(\d)\1{10}$/.test(cpf)) throw new CampoInvalido('cpf');
  for (const tamanho of [9, 10]) {
    const soma = digitos
      .slice(0, tamanho)
      .reduce(
        (total, digito, indice) => total + digito * (tamanho + 1 - indice),
        0,
      );
    if (((soma * 10) % 11) % 10 !== digitos[tamanho])
      throw new CampoInvalido('cpf');
  }
  return cpf;
}

export function normalizarResposta(texto: string): string {
  return texto.normalize('NFC').trim().toLowerCase().replace(/\s+/gu, ' ');
}

export function validarSenha(
  valor: unknown,
  campo: string,
  minimo: number,
): string {
  const senha = exigirTexto(valor, campo);
  if ([...senha].length < minimo) throw new CampoInvalido(campo);
  if (new TextEncoder().encode(senha).byteLength > 72)
    throw new CampoInvalido(campo, 'SENHA_EXCEDE_BYTES');
  return senha;
}

export function exigirTexto(valor: unknown, campo: string): string {
  if (typeof valor !== 'string' || !valor.length)
    throw new CampoInvalido(campo);
  return valor;
}

export function validarNome(valor: unknown): string {
  const nome = exigirTexto(valor, 'nome')
    .replace(/\r\n?/g, '\n')
    .normalize('NFC')
    .trim();
  if (!nome || [...nome].length > 150 || nome.includes('\0'))
    throw new CampoInvalido('nome');
  return nome;
}

export function validarEmail(valor: unknown): string {
  const email = exigirTexto(valor, 'email').trim().toLowerCase();
  // Mesmo formato email (modo completo) adotado pelo validador da API.
  const formato =
    /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i;
  if ([...email].length > 254 || !formato.test(email))
    throw new CampoInvalido('email');
  return email;
}

export function validarResposta(valor: unknown): string {
  const resposta = normalizarResposta(exigirTexto(valor, 'resposta'));
  if (!resposta || [...resposta].length > 200)
    throw new CampoInvalido('resposta');
  return resposta;
}

export function verificarCampos(
  entrada: Record<string, unknown>,
  campos: readonly string[],
): void {
  // A chave enviada pelo navegador pode conter dados privados.
  if (Object.keys(entrada).some((campo) => !campos.includes(campo)))
    throw new CampoInvalido('');
}
