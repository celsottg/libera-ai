import { Controller, Get, Header, Inject, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { PreSessao } from '../infra/pre-sessao';

const perguntas = [
  { codigo: 'NOME_MAE', texto: 'Qual é o nome completo da sua mãe?' },
  {
    codigo: 'PRIMEIRO_ANIMAL',
    texto: 'Qual era o nome do seu primeiro animal de estimação?',
  },
  { codigo: 'FILME_FAVORITO', texto: 'Qual é o seu filme favorito?' },
];

export function lerCookiePreSessao(requisicao: Request): string | undefined {
  const cookies = requisicao.headers.cookie
    ?.split(';')
    .map((parte) => parte.trim())
    .filter((parte) => parte.startsWith('preSessao='));
  if (cookies?.length === 1) return cookies[0]?.slice('preSessao='.length);
}

export const COOKIE_SEGURO = Symbol('cookie seguro');

@Controller('contexto')
export class ContextoController {
  constructor(
    private readonly preSessao: PreSessao,
    @Inject(COOKIE_SEGURO) private readonly cookieSeguro: boolean,
  ) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  obter(
    @Req() requisicao: Request,
    @Res({ passthrough: true }) resposta: Response,
  ) {
    let csrfToken = this.preSessao.tokenDe(lerCookiePreSessao(requisicao));
    if (!csrfToken) {
      const novo = this.preSessao.emitir();
      resposta.cookie('preSessao', novo.cookie, {
        httpOnly: true,
        secure: this.cookieSeguro,
        sameSite: 'lax',
        path: '/api',
      });
      csrfToken = novo.token;
    }
    return { usuario: null, csrfToken, perguntas };
  }
}
