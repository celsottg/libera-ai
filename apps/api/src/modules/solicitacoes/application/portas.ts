import type { CategoriaInicial, Destino, TipoMime } from '../domain/arquivo';
import type { ErroCampo } from './falha';

export interface ArquivoTemporario {
  titularId: string;
  destino: Destino;
  objeto: string;
  sha256: string;
  tipoMime: TipoMime;
  tamanhoBytes: number;
  nomeOriginal: string;
  enviadoEm: number;
  expiraEm: number;
}

export interface Referencias {
  emitir(arquivo: ArquivoTemporario): string;
  abrir(referencia: string): ArquivoTemporario | null;
}

export interface StorageComprovantes {
  guardar(objeto: string, tipo: TipoMime, bytes: Uint8Array): Promise<void>;
  tamanho(objeto: string): Promise<number | null>;
  ler(objeto: string, tamanhoEsperado: number): Promise<Uint8Array | null>;
  listar(): AsyncIterable<{ objeto: string; criadoEm: number }>;
  remover(objetos: string[]): Promise<void>;
}

export interface TermosEnvio {
  modalidade: string;
  valorCentavos: number;
  parcelas: number;
  finalidade: string;
  versaoModalidade: number;
}

export interface CreditoDoPedido {
  validar(entrada: Record<string, unknown>): {
    termos?: TermosEnvio;
    erros: readonly ErroCampo[];
  };
  conferir(
    termos: TermosEnvio,
    instante: number,
  ): Promise<
    | {
        tipo: 'confirmada';
        modalidadeVersaoId: string;
        maiorParcelaCentavos: number;
      }
    | { tipo: 'reconfirmar'; novaSimulacao: object }
  >;
  excedeLimite(maiorParcelaCentavos: number, rendaCentavos: number): boolean;
}

export interface DocumentoInicial {
  categoria: CategoriaInicial;
  tipo: string;
  arquivos: ArquivoTemporario[];
  resumo: string;
}

export interface NovoPedido {
  titularId: string;
  chaveEnvio: string;
  termos: TermosEnvio;
  modalidadeVersaoId: string;
  rendaDeclaradaCentavos: number;
  maiorParcelaCentavos: number;
  alertaInicial: boolean;
  documentos: readonly DocumentoInicial[];
  resumo: string;
  instante: number;
}

export interface EnvioSalvo {
  id: string;
  resumo: string;
  enviadaEm: Date;
}

export interface RegistroPedidos {
  buscarEnvio(
    titularId: string,
    chaveEnvio: string,
  ): Promise<EnvioSalvo | null>;
  gravar(pedido: NovoPedido): Promise<{ criado: boolean; envio: EnvioSalvo }>;
}
