const encoder = new TextEncoder();

export function senhaExcedeBytes(senha: string): boolean {
  return encoder.encode(senha).byteLength > 72;
}
