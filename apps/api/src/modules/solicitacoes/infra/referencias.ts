import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'node:crypto';
import type { ArquivoTemporario, Referencias } from '../application/portas';

const finalidade = 'libera-ai/solicitacoes/v1/referencia-arquivo';
const associados = Buffer.from(finalidade);
const bytesNonce = 12;
const bytesTag = 16;

export class ReferenciasCifradas implements Referencias {
  private readonly chave: Buffer;

  constructor(segredo: string) {
    this.chave = Buffer.from(hkdfSync('sha256', segredo, '', finalidade, 32));
  }

  emitir(arquivo: ArquivoTemporario) {
    const nonce = randomBytes(bytesNonce);
    const cifra = createCipheriv('aes-256-gcm', this.chave, nonce, {
      authTagLength: bytesTag,
    });
    cifra.setAAD(associados);
    const conteudo = Buffer.concat([
      cifra.update(JSON.stringify(arquivo), 'utf8'),
      cifra.final(),
    ]);
    return Buffer.concat([nonce, cifra.getAuthTag(), conteudo]).toString(
      'base64url',
    );
  }

  abrir(referencia: string): ArquivoTemporario | null {
    if (referencia.length > 4096 || !/^[A-Za-z0-9_-]+$/.test(referencia))
      return null;
    const bytes = Buffer.from(referencia, 'base64url');
    if (
      bytes.length <= bytesNonce + bytesTag ||
      bytes.toString('base64url') !== referencia
    )
      return null;
    try {
      const cifra = createDecipheriv(
        'aes-256-gcm',
        this.chave,
        bytes.subarray(0, bytesNonce),
        { authTagLength: bytesTag },
      );
      cifra.setAAD(associados);
      cifra.setAuthTag(bytes.subarray(bytesNonce, bytesNonce + bytesTag));
      const texto = Buffer.concat([
        cifra.update(bytes.subarray(bytesNonce + bytesTag)),
        cifra.final(),
      ]).toString('utf8');
      return JSON.parse(texto) as ArquivoTemporario;
    } catch {
      return null;
    }
  }
}
