import type { CookieOptions, Request } from 'express';

export const COOKIE_SEGURO = Symbol('cookie seguro');

export function lerCookie(
  requisicao: Request,
  nome: string,
): string | undefined {
  const prefixo = nome + '=';
  const cookies = requisicao.headers.cookie
    ?.split(';')
    .map((parte) => parte.trim())
    .filter((parte) => parte.startsWith(prefixo));
  if (cookies?.length === 1) return cookies[0]?.slice(prefixo.length);
}

export function cookieDeContexto(secure: boolean): CookieOptions {
  return { httpOnly: true, secure, sameSite: 'lax', path: '/api' };
}
