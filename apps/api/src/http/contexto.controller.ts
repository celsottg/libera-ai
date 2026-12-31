import { Controller, Get, Header, Inject, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { PreSessao } from '../infra/pre-sessao';
import { PERGUNTAS } from '../modules/identidade/domain/modelo';
import { COOKIE_SEGURO, cookieDeContexto, lerCookie } from './cookies';
import { contextoSessao } from './guarda-api';
import { PoliticaRota } from './politica-rota';

@Controller('contexto')
@PoliticaRota({ acesso: 'contexto' })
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
    const sessao = contextoSessao(requisicao);
    if (sessao)
      return {
        usuario: sessao.usuario,
        csrfToken: sessao.csrfToken,
        perguntas: PERGUNTAS,
      };

    let csrfToken = this.preSessao.tokenDe(lerCookie(requisicao, 'preSessao'));
    if (!csrfToken) {
      const novo = this.preSessao.emitir();
      resposta.cookie(
        'preSessao',
        novo.cookie,
        cookieDeContexto(this.cookieSeguro),
      );
      csrfToken = novo.token;
    }
    return { usuario: null, csrfToken, perguntas: PERGUNTAS };
  }
}
