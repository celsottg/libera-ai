export const maximoBytes = 5_000_000;

export const extensoesMime = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
} as const;

export type TipoMime = keyof typeof extensoesMime;
export type CategoriaInicial = 'IDENTIDADE' | 'RENDA';

export type Destino =
  | { tipo: 'INICIAL'; chaveEnvio: string; categoria: CategoriaInicial }
  | {
      tipo: 'PENDENCIA';
      solicitacaoId: string;
      pendenciaId: string;
      itemId: string;
    };

export function uuid(valor: unknown): valor is string {
  return (
    typeof valor === 'string' &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(valor)
  );
}

export function idLocal(valor: unknown): valor is string {
  return typeof valor === 'string' && /^[1-9][0-9]{0,17}$/.test(valor);
}

export function tipoMime(valor: string): valor is TipoMime {
  return Object.hasOwn(extensoesMime, valor);
}

export function nomeDoArquivo(valor: string) {
  return (valor.split(/[/\\]/).at(-1) ?? '')
    .replace(/\p{Cc}/gu, '')
    .trim()
    .normalize('NFC');
}

const assinaturas: Record<TipoMime, readonly number[]> = {
  'application/pdf': [37, 80, 68, 70, 45],
  'image/jpeg': [255, 216, 255],
  'image/png': [137, 80, 78, 71, 13, 10, 26, 10],
};

export function conferirFormato(
  nome: string,
  declarado: string,
  bytes: Uint8Array,
) {
  const extensao =
    nome.split('.').length > 1
      ? nome.split('.').at(-1)?.toLowerCase()
      : undefined;
  const inferido =
    extensao === 'jpeg'
      ? 'image/jpeg'
      : (Object.keys(extensoesMime) as TipoMime[]).find(
          (mime) => extensoesMime[mime] === extensao,
        );
  if (!inferido || !tipoMime(declarado)) return 'TIPO_NAO_ACEITO';
  if (
    inferido !== declarado ||
    !assinaturas[declarado].every((byte, i) => bytes[i] === byte)
  )
    return 'CONTEUDO_INVALIDO';
  return declarado;
}
