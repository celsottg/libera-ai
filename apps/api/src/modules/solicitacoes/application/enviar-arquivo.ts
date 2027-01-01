import {
  conferirFormato,
  idLocal,
  maximoBytes,
  nomeDoArquivo,
  uuid,
  type Destino,
} from '../domain/arquivo';
import { campoInvalido, FalhaSolicitacoes, type ErroCampo } from './falha';
import type { Referencias, StorageComprovantes } from './portas';

type Pendencia = Extract<Destino, { tipo: 'PENDENCIA' }>;
type ArquivoRecebido = { nome: string; mime: string; bytes: Uint8Array };

export interface DestinoPendente {
  destinoPendente(
    titularId: string,
    destino: Pendencia,
  ): Promise<'ausente' | 'fechado' | 'aberto'>;
}

export class EnviarArquivo {
  constructor(
    private readonly pedidos: DestinoPendente,
    private readonly storage: Pick<StorageComprovantes, 'guardar'>,
    private readonly referencias: Pick<Referencias, 'emitir'>,
    private readonly agora: () => number,
    private readonly validadeMs: number,
    private readonly novoObjeto: () => string,
    private readonly resumir: (bytes: Uint8Array) => string,
  ) {}

  async executar(
    titularId: string,
    entrada: Record<string, unknown>,
    arquivo?: ArquivoRecebido,
  ) {
    const enviadoEm = this.agora();
    const erros: ErroCampo[] = [];
    const destino = lerDestino(entrada, erros);
    const nomeOriginal = arquivo ? nomeDoArquivo(arquivo.nome) : '';
    if (!nomeOriginal) erros.push(campoInvalido('arquivo'));
    else if ([...nomeOriginal].length > 255)
      erros.push({
        ...campoInvalido('arquivo'),
        mensagem: 'Use um nome de arquivo com até 255 caracteres.',
      });
    if (erros.length || !destino || !arquivo)
      throw new FalhaSolicitacoes('CAMPO_INVALIDO', erros);
    const tamanhoBytes = arquivo.bytes.byteLength;
    if (tamanhoBytes > maximoBytes)
      throw new FalhaSolicitacoes('ARQUIVO_GRANDE');
    if (tamanhoBytes === 0) throw new FalhaSolicitacoes('CONTEUDO_INVALIDO');
    const tipoMime = conferirFormato(nomeOriginal, arquivo.mime, arquivo.bytes);
    if (tipoMime === 'TIPO_NAO_ACEITO' || tipoMime === 'CONTEUDO_INVALIDO')
      throw new FalhaSolicitacoes(tipoMime);
    if (destino.tipo === 'PENDENCIA') {
      const estado = await this.pedidos.destinoPendente(titularId, destino);
      if (estado !== 'aberto')
        throw new FalhaSolicitacoes(
          estado === 'ausente' ? 'NAO_ENCONTRADO' : 'ESTADO_INVALIDO',
        );
    }
    const objeto = this.novoObjeto();
    const expiraEm = enviadoEm + this.validadeMs;
    const referencia = this.referencias.emitir({
      titularId,
      destino,
      objeto,
      sha256: this.resumir(arquivo.bytes),
      tipoMime,
      tamanhoBytes,
      nomeOriginal,
      enviadoEm,
      expiraEm,
    });
    await this.storage.guardar(objeto, tipoMime, arquivo.bytes);
    return {
      referencia,
      expiraEm: new Date(expiraEm).toISOString(),
      tipoMime,
      tamanhoBytes,
    };
  }
}

function lerDestino(
  entrada: Record<string, unknown>,
  erros: ErroCampo[],
): Destino | undefined {
  if (entrada.destino === 'INICIAL') {
    const { chaveEnvio, categoria } = entrada;
    if (!uuid(chaveEnvio)) erros.push(campoInvalido('chaveEnvio'));
    if (categoria !== 'IDENTIDADE' && categoria !== 'RENDA')
      erros.push(campoInvalido('categoria'));
    if (
      uuid(chaveEnvio) &&
      (categoria === 'IDENTIDADE' || categoria === 'RENDA')
    )
      return {
        tipo: 'INICIAL',
        chaveEnvio: chaveEnvio.toLowerCase(),
        categoria,
      };
  } else if (entrada.destino === 'PENDENCIA') {
    const { solicitacaoId, pendenciaId, itemId } = entrada;
    if (!idLocal(solicitacaoId)) erros.push(campoInvalido('solicitacaoId'));
    if (!idLocal(pendenciaId)) erros.push(campoInvalido('pendenciaId'));
    if (!idLocal(itemId)) erros.push(campoInvalido('itemId'));
    if (idLocal(solicitacaoId) && idLocal(pendenciaId) && idLocal(itemId))
      return { tipo: 'PENDENCIA', solicitacaoId, pendenciaId, itemId };
  } else {
    erros.push(campoInvalido('destino'));
  }
}
