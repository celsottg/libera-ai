import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  hkdfSync,
  randomBytes,
  randomUUID,
} from 'node:crypto';
import type { SegredosIdentidade } from '../application/portas';
import { PERGUNTAS, type Tentativa, type Tokens } from '../domain/modelo';

const PREFIXO = 'libera-ai/identidade/v1/';
const NONCE = 12;
const TAG = 16;
const DESAFIO_BYTES = 65;
const DESAFIO_AD = PREFIXO + 'desafio';
const BASE64URL = /^[a-zA-Z0-9_-]+$/;

export class Segredos implements SegredosIdentidade {
  private readonly chaves;

  constructor(segredo: string) {
    if ([...segredo].length < 32)
      throw new Error(
        'Configure IDENTIDADE_SECRET com pelo menos 32 caracteres.',
      );
    const derivar = (finalidade: string) =>
      Buffer.from(hkdfSync('sha256', segredo, '', PREFIXO + finalidade, 32));
    this.chaves = {
      tokens: derivar('tokens-sessao'),
      desafio: derivar('referencia-recuperacao'),
      csrf: derivar('csrf-sessao'),
      pergunta: derivar('email-desconhecido'),
      limite: derivar('chave-limite'),
    };
  }

  uuid() {
    return randomUUID();
  }
  token() {
    return randomBytes(32).toString('base64url');
  }
  hashToken(token: string) {
    return createHash('sha256').update(token).digest('hex');
  }

  csrfDaSessao(cookie: string) {
    return createHmac('sha256', this.chaves.csrf)
      .update(cookie)
      .digest('base64url');
  }

  chaveLimite(valor: string) {
    return createHmac('sha256', this.chaves.limite).update(valor).digest('hex');
  }

  perguntaFicticia(email: string) {
    const indice =
      createHmac('sha256', this.chaves.pergunta)
        .update(email)
        .digest()
        .readUInt32BE() % PERGUNTAS.length;
    return (PERGUNTAS[indice] ?? PERGUNTAS[0]).codigo;
  }

  cifrarTokens(tokens: Tokens, identificadorHash: string) {
    return cifrar(
      this.chaves.tokens,
      Buffer.from(JSON.stringify(tokens)),
      PREFIXO + 'sessao/' + identificadorHash,
    );
  }

  decifrarTokens(dados: Uint8Array, identificadorHash: string): Tokens {
    const texto = decifrar(
      this.chaves.tokens,
      dados,
      PREFIXO + 'sessao/' + identificadorHash,
    ).toString('utf8');
    const tokens: Partial<Tokens> | null = JSON.parse(texto);
    if (
      !tokens ||
      typeof tokens.accessToken !== 'string' ||
      !tokens.accessToken ||
      typeof tokens.refreshToken !== 'string' ||
      !tokens.refreshToken ||
      typeof tokens.expiraEm !== 'number' ||
      !Number.isSafeInteger(tokens.expiraEm) ||
      tokens.expiraEm <= 0
    )
      throw new Error('Tokens de sessão inválidos.');
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiraEm: tokens.expiraEm,
    };
  }

  emitirDesafio(tentativa: Tentativa) {
    const dados = Buffer.alloc(DESAFIO_BYTES);
    Buffer.from(tentativa.id.replace(/-/g, ''), 'hex').copy(dados, 0);
    dados.writeUInt8(
      PERGUNTAS.findIndex((p) => p.codigo === tentativa.pergunta),
      16,
    );
    dados.writeBigInt64BE(tentativa.usuarioId ?? 0n, 17);
    Buffer.from(tentativa.chaveConta, 'hex').copy(dados, 25);
    dados.writeBigUInt64BE(BigInt(tentativa.expiraEm), 57);
    return cifrar(this.chaves.desafio, dados, DESAFIO_AD).toString('base64url');
  }

  validarDesafio(referencia: string): Tentativa | null {
    if (
      referencia.length !==
        Math.ceil(((DESAFIO_BYTES + NONCE + TAG) * 4) / 3) ||
      !BASE64URL.test(referencia)
    )
      return null;
    const cifra = Buffer.from(referencia, 'base64url');
    if (cifra.toString('base64url') !== referencia) return null;
    try {
      const dados = decifrar(this.chaves.desafio, cifra, DESAFIO_AD);
      const pergunta = PERGUNTAS[dados.readUInt8(16)];
      const usuarioId = dados.readBigInt64BE(17);
      const expiraEm = Number(dados.readBigUInt64BE(57));
      if (!pergunta || usuarioId < 0n || !Number.isSafeInteger(expiraEm))
        return null;
      const hex = dados.toString('hex', 0, 16);
      const id = [
        hex.slice(0, 8),
        hex.slice(8, 12),
        hex.slice(12, 16),
        hex.slice(16, 20),
        hex.slice(20),
      ].join('-');
      return {
        id,
        pergunta: pergunta.codigo,
        usuarioId: usuarioId || null,
        chaveConta: dados.toString('hex', 25, 57),
        expiraEm,
      };
    } catch {
      return null;
    }
  }
}

function cifrar(chave: Uint8Array, dados: Uint8Array, associados: string) {
  const nonce = randomBytes(NONCE);
  const cifra = createCipheriv('aes-256-gcm', chave, nonce, {
    authTagLength: TAG,
  });
  cifra.setAAD(Buffer.from(associados));
  const conteudo = Buffer.concat([cifra.update(dados), cifra.final()]);
  return Buffer.concat([nonce, cifra.getAuthTag(), conteudo]);
}

function decifrar(chave: Uint8Array, dados: Uint8Array, associados: string) {
  const cifra = createDecipheriv(
    'aes-256-gcm',
    chave,
    dados.subarray(0, NONCE),
    { authTagLength: TAG },
  );
  cifra.setAAD(Buffer.from(associados));
  cifra.setAuthTag(dados.subarray(NONCE, NONCE + TAG));
  return Buffer.concat([
    cifra.update(dados.subarray(NONCE + TAG)),
    cifra.final(),
  ]);
}
