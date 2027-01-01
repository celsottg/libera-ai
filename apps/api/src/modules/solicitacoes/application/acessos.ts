import { tipoMime } from '../domain/arquivo';
import type { AtorPedido } from '../domain/pedido';
import { campoInvalido, FalhaSolicitacoes } from './falha';
import type { StorageComprovantes } from './portas';

export type CampoProtegido = 'CPF' | 'RENDA_DECLARADA' | 'RENDA_COMPROVADA';
export type Revelacao =
  | { campo: 'CPF'; cpf: string }
  | { campo: Exclude<CampoProtegido, 'CPF'>; valorCentavos: number };

export interface RegistroAcessos {
  revelar(
    ator: AtorPedido,
    id: string,
    campo: unknown,
    instante: number,
  ): Promise<Revelacao>;
  autorizarArquivo(
    ator: AtorPedido,
    id: string,
    arquivoId: string,
    instante: number,
  ): Promise<{ objeto: string; tipoMime: string; tamanhoBytes: number }>;
}

export function lerCampo(valor: unknown): CampoProtegido {
  if (
    valor !== 'CPF' &&
    valor !== 'RENDA_DECLARADA' &&
    valor !== 'RENDA_COMPROVADA'
  )
    throw new FalhaSolicitacoes('CAMPO_INVALIDO', [campoInvalido('campo')]);
  return valor;
}

export class AcessosPedido {
  constructor(
    private readonly registros: RegistroAcessos,
    private readonly storage: Pick<StorageComprovantes, 'ler'>,
    private readonly agora: () => number,
  ) {}

  revelar(ator: AtorPedido, id: string, campo: unknown) {
    return this.registros.revelar(ator, id, campo, this.agora());
  }

  async abrir(ator: AtorPedido, id: string, arquivoId: string) {
    const arquivo = await this.registros.autorizarArquivo(
      ator,
      id,
      arquivoId,
      this.agora(),
    );
    if (!tipoMime(arquivo.tipoMime))
      throw new Error('Tipo confirmado inválido.');
    const bytes = await this.storage.ler(arquivo.objeto, arquivo.tamanhoBytes);
    if (!bytes || bytes.byteLength !== arquivo.tamanhoBytes)
      throw new Error('Objeto confirmado inconsistente.');
    return { bytes, tipoMime: arquivo.tipoMime };
  }
}
