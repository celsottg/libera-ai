import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Relogio } from '../application/relogio';

export const DURACAO_PRE_SESSAO_MS = 12 * 60 * 60_000;

export class PreSessao {
  constructor(
    private readonly segredo: string,
    private readonly relogio: Pick<Relogio, 'agora'>,
  ) {
    if (segredo.trim().length < 32)
      throw new Error(
        'Configure PRE_SESSAO_SECRET com pelo menos 32 caracteres para iniciar a API.',
      );
  }

  emitir(): { cookie: string; token: string } {
    const id = randomBytes(24).toString('base64url');
    const valor = `${id}.${this.relogio.agora() + DURACAO_PRE_SESSAO_MS}`;
    return {
      cookie: `${valor}.${this.assinar('cookie', valor)}`,
      token: this.assinar('csrf', id),
    };
  }

  tokenDe(cookie: string | undefined): string | undefined {
    if (!cookie || !/^[\w-]{32}\.\d{1,16}\.[\w-]{43}$/.test(cookie)) return;
    const [id, expira, assinatura] = cookie.split('.');
    if (
      id === undefined ||
      expira === undefined ||
      Number(expira) <= this.relogio.agora()
    )
      return;
    if (!this.conferir(this.assinar('cookie', `${id}.${expira}`), assinatura))
      return;
    return this.assinar('csrf', id);
  }

  conferir(
    esperado: string | undefined,
    recebido: string | undefined,
  ): boolean {
    if (!esperado || !recebido) return false;
    const a = Buffer.from(esperado);
    const b = Buffer.from(recebido);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private assinar(uso: 'cookie' | 'csrf', valor: string): string {
    return createHmac('sha256', this.segredo)
      .update(`libera-ai/preSessao/v1/${uso}:${valor}`)
      .digest('base64url');
  }
}
