import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import type { Limitador } from '../application/limitador';
import type { PreSessao } from '../infra/pre-sessao';
import { lerCookiePreSessao } from './contexto.controller';
import { ErroApi } from './erro-api';
import { CHAVE_POLITICA_ROTA, type OpcoesPoliticaRota } from './politica-rota';

export const METODOS_ESCRITA = new Set(['POST', 'PUT', 'DELETE']);

export class GuardaApi implements CanActivate {
  private readonly metadados = new Reflector();

  constructor(
    private readonly origens: readonly string[],
    private readonly preSessao: PreSessao,
    private readonly limitador: Limitador,
  ) {}

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const classe = this.metadados.get<OpcoesPoliticaRota>(
      CHAVE_POLITICA_ROTA,
      contexto.getClass(),
    );
    const metodo = this.metadados.get<OpcoesPoliticaRota>(
      CHAVE_POLITICA_ROTA,
      contexto.getHandler(),
    );
    const tipoCorpo =
      metodo?.tipoCorpo ?? classe?.tipoCorpo ?? 'application/json';
    const limite = metodo?.limite ?? classe?.limite;
    const http = contexto.switchToHttp();
    const requisicao = http.getRequest<Request>();
    const escrita = METODOS_ESCRITA.has(requisicao.method);
    const temCorpo =
      Number(requisicao.headers['content-length']) > 0 ||
      requisicao.headers['transfer-encoding'] !== undefined;

    if (escrita && temCorpo && !requisicao.is(tipoCorpo))
      throw new ErroApi('TIPO_NAO_ACEITO');

    if (limite) {
      const operacao =
        metodo?.operacao ??
        classe?.operacao ??
        `${requisicao.method} ${requisicao.route.path}`;
      const origem = requisicao.ip ?? requisicao.socket.remoteAddress ?? '';
      const espera = this.limitador.consumir(
        JSON.stringify([operacao, origem]),
        limite,
      );
      if (espera !== undefined) {
        http
          .getResponse<Response>()
          .set('Retry-After', String(Math.max(1, Math.ceil(espera))));
        throw new ErroApi('LIMITE_TENTATIVAS');
      }
    }

    let tokenSessao: string | undefined;
    for (const resolver of [classe?.sessao, metodo?.sessao]) {
      if (!resolver) continue;
      let token: string | undefined;
      try {
        token = await resolver(requisicao);
      } catch {
        throw new ErroApi('SERVICO_INDISPONIVEL');
      }
      if (!token) throw new ErroApi('SESSAO_INVALIDA');
      tokenSessao ??= token;
    }
    if (escrita) {
      const origem = requisicao.headers.origin;
      const esperado =
        tokenSessao ?? this.preSessao.tokenDe(lerCookiePreSessao(requisicao));
      if (
        !origem ||
        !this.origens.includes(origem) ||
        !this.preSessao.conferir(esperado, requisicao.get('X-CSRF-Token'))
      )
        throw new ErroApi('CSRF_INVALIDO');
    }

    await classe?.acesso?.(requisicao);
    await metodo?.acesso?.(requisicao);

    if (escrita && tipoCorpo === 'application/json') {
      const corpo: unknown = requisicao.body;
      if (corpo === undefined) requisicao.body = {};
      else if (
        corpo === null ||
        typeof corpo !== 'object' ||
        Array.isArray(corpo)
      )
        throw new ErroApi('CAMPO_INVALIDO');
    }
    return true;
  }
}
