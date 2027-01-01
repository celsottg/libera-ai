import { FalhaSolicitacoes } from '../application/falha';
import type { StorageComprovantes } from '../application/portas';
import type { TipoMime } from '../domain/arquivo';

const prefixo = 'envios/';
const limitePagina = 100;
const codigosStorage = new Set([
  'NoSuchBucket',
  'NoSuchKey',
  'AccessDenied',
  'KeyAlreadyExists',
  'EntityTooLarge',
  'InvalidJWT',
  'InternalError',
]);

export class StorageSupabase implements StorageComprovantes {
  private readonly base: string;
  private readonly headers: Record<string, string>;

  constructor(
    url: string,
    credencial: string,
    private readonly requisitar = fetch,
  ) {
    this.base = url.replace(/\/+$/, '') + '/storage/v1/object';
    this.headers = {
      Authorization: 'Bearer ' + credencial,
      apikey: credencial,
    };
  }

  async guardar(objeto: string, tipo: TipoMime, bytes: Uint8Array) {
    const resposta = await this.enviar('/comprovantes/' + caminho(objeto), {
      method: 'POST',
      headers: { 'Content-Type': tipo, 'x-upsert': 'false' },
      body: Buffer.from(bytes),
    });
    await resposta!.body?.cancel().catch(() => {});
  }

  async tamanho(objeto: string) {
    const resposta = await this.enviar(
      '/info/comprovantes/' + caminho(objeto),
      {},
      true,
    );
    if (!resposta) return null;
    const metadados = await this.json<{ size?: unknown }>(resposta);
    if (
      typeof metadados?.size !== 'number' ||
      !Number.isSafeInteger(metadados.size) ||
      metadados.size < 0
    )
      return indisponivel();
    return metadados.size;
  }

  async ler(objeto: string, tamanhoEsperado: number) {
    const resposta = await this.enviar(
      '/authenticated/comprovantes/' + caminho(objeto),
      {},
      true,
    );
    if (!resposta) return null;
    const reader = resposta.body?.getReader();
    if (!reader) return new Uint8Array(0);
    const bytes = new Uint8Array(tamanhoEsperado);
    let posicao = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return bytes.subarray(0, posicao);
        if (value.length > bytes.length - posicao) {
          await reader.cancel().catch(() => {});
          return null;
        }
        bytes.set(value, posicao);
        posicao += value.length;
      }
    } catch {
      return indisponivel();
    } finally {
      reader.releaseLock();
    }
  }

  async *listar() {
    for (let offset = 0; ; offset += limitePagina) {
      const resposta = await this.enviar('/list/comprovantes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prefix: prefixo,
          limit: limitePagina,
          offset,
          sortBy: { column: 'name', order: 'asc' },
        }),
      });
      const itens = await this.json<
        { name?: unknown; created_at?: unknown; id?: unknown }[]
      >(resposta!);
      if (!Array.isArray(itens)) return indisponivel();
      for (const item of itens) {
        if (!item || typeof item.name !== 'string' || !item.name)
          return indisponivel();
        if (item.id === null) continue;
        if (typeof item.created_at !== 'string') return indisponivel();
        const criadoEm = Date.parse(item.created_at);
        if (!Number.isFinite(criadoEm)) return indisponivel();
        yield { objeto: prefixo + item.name, criadoEm };
      }
      if (itens.length < limitePagina) return;
    }
  }

  async remover(objetos: string[]) {
    const resposta = await this.enviar('/comprovantes', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefixes: objetos }),
    });
    await resposta!.body?.cancel().catch(() => {});
  }

  private async enviar(
    caminho: string,
    opcoes: RequestInit,
    admitirAusente?: true,
  ): Promise<Response | null>;
  private async enviar(caminho: string, opcoes: RequestInit): Promise<Response>;
  private async enviar(
    caminho: string,
    opcoes: RequestInit,
    admitirAusente = false,
  ) {
    let resposta: Response;
    try {
      resposta = await this.requisitar(this.base + caminho, {
        ...opcoes,
        headers: { ...this.headers, ...opcoes.headers },
        signal: AbortSignal.timeout(8_000),
        redirect: 'error',
      });
    } catch {
      return indisponivel();
    }
    if (resposta.ok) return resposta;
    const erro = await this.json<{ code?: unknown }>(resposta);
    if (admitirAusente && erro?.code === 'NoSuchKey') return null;
    return indisponivel(
      typeof erro?.code === 'string' && codigosStorage.has(erro.code)
        ? erro.code
        : undefined,
    );
  }

  private async json<T>(resposta: Response): Promise<T> {
    try {
      return (await resposta.json()) as T;
    } catch {
      return indisponivel();
    }
  }
}

function caminho(objeto: string) {
  return objeto.split('/').map(encodeURIComponent).join('/');
}

function indisponivel(codigo = 'SERVICO_INDISPONIVEL'): never {
  console.warn('Ocorrência no Storage de comprovantes', codigo);
  throw new FalhaSolicitacoes('SERVICO_INDISPONIVEL');
}
