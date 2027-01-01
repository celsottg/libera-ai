import { RequestMethod } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { METHOD_METADATA } from '@nestjs/common/constants';
import { DiscoveryService, MetadataScanner } from '@nestjs/core';
import { json, type Request, type Response } from 'express';
import type { Limitador } from '../application/limitador';
import type { PreSessao } from '../infra/pre-sessao';
import type { ControleTentativas } from '../modules/identidade/application/limites';
import type {
  ContextoSessao,
  SessoesIdentidade,
} from '../modules/identidade/application/sessoes';
import type { Perfil } from '../modules/identidade/domain/modelo';
import { lerCookie } from './cookies';
import { validarIdCaminho } from './campos';
import { ErroApi } from './erro-api';
import { CHAVE_POLITICA_ROTA, type OpcoesPoliticaRota } from './politica-rota';

const METODOS_ESCRITA = new Set(['POST', 'PUT', 'DELETE', 'PATCH']);
const lerJson = json({ strict: false });
const contextoDaRequisicao = new WeakMap<Request, ContextoSessao>();

export function contextoSessao(req: Request) {
  return contextoDaRequisicao.get(req) ?? null;
}

export function identificarAtor(req: Request, perfil?: Perfil) {
  const ator = contextoSessao(req)?.ator;
  if (!ator) throw new ErroApi('SESSAO_INVALIDA');
  if (perfil && ator.perfil !== perfil) throw new ErroApi('ACESSO_NEGADO');
  return ator;
}

export function origemDaRequisicao(req: Request) {
  return req.ip ?? req.socket.remoteAddress ?? '';
}

export class GuardaApi implements CanActivate {
  constructor(
    private readonly origens: readonly string[],
    private readonly docsLocal: boolean,
    private readonly preSessao: PreSessao,
    private readonly sessoes: Pick<SessoesIdentidade, 'identificar'>,
    private readonly limitador: Limitador,
    private readonly tentativas: ControleTentativas,
  ) {}

  conferirRotas(descoberta: DiscoveryService) {
    const scanner = new MetadataScanner();
    for (const { metatype } of descoberta.getControllers()) {
      if (!metatype) continue;
      const prototipo = metatype.prototype as Record<string, object>;
      for (const nome of scanner.getAllMethodNames(prototipo)) {
        const metodo = prototipo[nome];
        if (!metodo || !Reflect.hasMetadata(METHOD_METADATA, metodo)) continue;
        const politica = this.politica(metatype, metodo);
        const rota = `${metatype.name}.${nome}`;
        if (!politica.acesso)
          throw new Error(`Declare a política de acesso de ${rota}.`);
        const verbo = Reflect.getMetadata(
          METHOD_METADATA,
          metodo,
        ) as RequestMethod;
        if (
          (politica.acesso === 'publica' || politica.docs) &&
          ![
            RequestMethod.GET,
            RequestMethod.HEAD,
            RequestMethod.OPTIONS,
          ].includes(verbo)
        )
          throw new Error(`Declare uma política com CSRF em ${rota}.`);
      }
    }
  }

  private politica(classe: object, metodo: object): OpcoesPoliticaRota {
    return {
      ...(Reflect.getMetadata(CHAVE_POLITICA_ROTA, classe) as
        OpcoesPoliticaRota | undefined),
      ...(Reflect.getMetadata(CHAVE_POLITICA_ROTA, metodo) as
        OpcoesPoliticaRota | undefined),
    };
  }

  async canActivate(contexto: ExecutionContext): Promise<boolean> {
    const politica = this.politica(contexto.getClass(), contexto.getHandler());
    const acesso =
      politica.docs && this.docsLocal ? 'publica' : politica.acesso;
    if (!acesso) throw new Error('Política de acesso ausente.');
    const http = contexto.switchToHttp();
    const requisicao = http.getRequest<Request>();
    const resposta = http.getResponse<Response>();
    const escrita = METODOS_ESCRITA.has(requisicao.method);
    const tipo = politica.tipoCorpo ?? 'application/json';
    const temCorpo =
      Number(requisicao.headers['content-length']) > 0 ||
      requisicao.headers['transfer-encoding'] !== undefined;

    const tipoInvalido =
      escrita && tipo !== 'ignorar' && temCorpo && !requisicao.is(tipo);
    if (tipoInvalido && !politica.limitePorCliente)
      throw new ErroApi('TIPO_NAO_ACEITO');

    const protegida =
      acesso === 'sessao' || acesso === 'cliente' || acesso === 'analista';
    const sessao =
      acesso === 'publica'
        ? null
        : await this.sessoes.identificar(
            lerCookie(requisicao, 'sessao'),
            protegida || (acesso === 'contexto' && !escrita),
          );
    if (sessao) contextoDaRequisicao.set(requisicao, sessao);
    if (protegida && !sessao) throw new ErroApi('SESSAO_INVALIDA');

    if (escrita && acesso !== 'publica') {
      const origem = requisicao.headers.origin;
      const csrf =
        sessao?.csrfToken ??
        this.preSessao.tokenDe(lerCookie(requisicao, 'preSessao'));
      if (
        !origem ||
        !this.origens.includes(origem) ||
        !this.preSessao.conferir(csrf, requisicao.get('X-CSRF-Token'))
      )
        throw new ErroApi('CSRF_INVALIDO');
      if (acesso === 'visitante' && sessao) throw new ErroApi('SESSAO_ATIVA');
    }

    if (acesso === 'cliente') identificarAtor(requisicao, 'CLIENTE');
    if (acesso === 'analista') identificarAtor(requisicao, 'ANALISTA');

    if (politica.limitePorCliente) {
      const chave = JSON.stringify([
        politica.operacao,
        'cliente',
        identificarAtor(requisicao, 'CLIENTE').id.toString(),
      ]);
      const espera = this.limitador.consumir(chave, politica.limitePorCliente);
      if (espera !== undefined) {
        resposta.set('Retry-After', String(Math.max(1, Math.ceil(espera))));
        throw new ErroApi('LIMITE_ENVIOS');
      }
      if (tipoInvalido) throw new ErroApi('TIPO_NAO_ACEITO');
    }

    if (politica.cadastro)
      this.tentativas.contarCadastro(origemDaRequisicao(requisicao));
    if (politica.limite) {
      const operacao =
        politica.operacao ?? requisicao.method + ' ' + requisicao.route.path;
      const espera = this.limitador.consumir(
        JSON.stringify([operacao, origemDaRequisicao(requisicao)]),
        politica.limite,
      );
      if (espera !== undefined) {
        resposta.set('Retry-After', String(Math.max(1, Math.ceil(espera))));
        throw new ErroApi('LIMITE_TENTATIVAS');
      }
    }

    for (const parametro of politica.parametrosId ?? [])
      validarIdCaminho(requisicao.params[parametro]);
    if (escrita && tipo === 'application/json') {
      await new Promise<void>((resolve, reject) => {
        lerJson(requisicao, resposta, (erro: unknown) =>
          erro ? reject(erro) : resolve(),
        );
      });
      const corpo: unknown = requisicao.body;
      if (corpo === undefined) requisicao.body = {};
      else if (
        !politica.validarCorpoNaOperacao &&
        (corpo === null || typeof corpo !== 'object' || Array.isArray(corpo))
      )
        throw new ErroApi(
          politica.operacao === 'ID10'
            ? 'TENTATIVA_INVALIDA'
            : 'CAMPO_INVALIDO',
        );
    }
    return true;
  }
}
