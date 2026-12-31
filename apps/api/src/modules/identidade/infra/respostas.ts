import { randomBytes } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { HashResposta } from '../application/portas';

export class RespostasArgon2 implements HashResposta {
  private ficticio?: Promise<string>;

  gerar(resposta: string) {
    return hash(resposta);
  }

  async verificar(resposta: string, hashReal: string | null) {
    this.ficticio ??= hash(randomBytes(32)).catch((erro: unknown) => {
      this.ficticio = undefined;
      throw erro;
    });
    const ficticio = await this.ficticio;
    const confere = await verify(hashReal ?? ficticio, resposta);
    return hashReal !== null && confere;
  }
}
