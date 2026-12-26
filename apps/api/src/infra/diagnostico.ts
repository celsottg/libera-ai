export function codigoSeguro(erro: unknown): string | undefined {
  if (
    erro &&
    typeof erro === 'object' &&
    'code' in erro &&
    typeof erro.code === 'string' &&
    (/^[A-Z][A-Z0-9_]{1,39}$/.test(erro.code) ||
      /^[0-9A-Z]{5}$/.test(erro.code))
  )
    return erro.code;
}
