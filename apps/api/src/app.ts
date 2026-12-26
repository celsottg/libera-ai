import { NestFactory } from '@nestjs/core';
import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module';
import { AdaptadorHttp } from './http/adaptador-http';
import type { BancoProntidao } from './application/banco-prontidao';
import type { Limitador } from './application/limitador';
import type { Relogio } from './application/relogio';
import { ContextoController, COOKIE_SEGURO } from './http/contexto.controller';
import { DocsController } from './http/docs.controller';
import { ErroApi } from './http/erro-api';
import { FiltroErros } from './http/filtro-erros';
import { GuardaApi, METODOS_ESCRITA } from './http/guarda-api';
import { BANCO_PRONTIDAO, SaudeController } from './http/saude.controller';
import { LimitadorEmMemoria } from './infra/limitador-memoria';
import { PreSessao } from './infra/pre-sessao';
import { RelogioSistema } from './infra/relogio-sistema';

export interface ConfiguracaoApi {
  segredoPreSessao: string;
  origens: readonly string[];
  docsLocal?: boolean;
  saltosProxy?: number;
}

export interface OpcoesAplicacao {
  configuracao: ConfiguracaoApi;
  relogio?: Relogio;
  banco?: BancoProntidao;
  limitador?: Limitador;
  modulos?: Type<unknown>[];
}

export async function criarAplicacao({
  configuracao,
  relogio = new RelogioSistema(),
  banco,
  limitador = new LimitadorEmMemoria(relogio),
  modulos,
}: OpcoesAplicacao) {
  const { origens, saltosProxy = 0 } = configuracao;
  if (!origens.length || origens.some((origem) => !origemValida(origem)))
    throw new Error('Configure API_ORIGINS com origens HTTP ou HTTPS exatas.');
  if (!Number.isSafeInteger(saltosProxy) || saltosProxy < 0)
    throw new Error(
      'Configure API_TRUST_PROXY_HOPS como um inteiro não negativo.',
    );

  const preSessao = new PreSessao(configuracao.segredoPreSessao, relogio);
  const app = await NestFactory.create<NestExpressApplication>(
    {
      module: AppModule,
      imports: modulos,
      controllers: [ContextoController, DocsController, SaudeController],
      providers: [
        { provide: PreSessao, useValue: preSessao },
        {
          provide: COOKIE_SEGURO,
          useValue: origens.some((origem) => origem.startsWith('https://')),
        },
        { provide: BANCO_PRONTIDAO, useValue: banco ?? bancoNaoConfigurado },
      ],
    },
    new AdaptadorHttp(),
    { logger: false, bodyParser: false, abortOnError: false },
  );
  app.set('trust proxy', saltosProxy);
  app.disable('x-powered-by');
  app.setGlobalPrefix('api/v1', {
    exclude: ['api/saude', 'api/docs', 'api/docs/{*recurso}'],
  });
  app.use(
    '/api/docs',
    (_req: Request, resposta: Response, proximo: NextFunction) => {
      resposta.set('Cache-Control', 'no-store');
      if (configuracao.docsLocal === true) return proximo();
      const erro = new ErroApi('SESSAO_INVALIDA');
      return resposta.status(erro.status).json(erro.corpo());
    },
  );
  app.useBodyParser('json', {
    strict: false,
    type: (requisicao: Request) =>
      METODOS_ESCRITA.has(requisicao.method) &&
      Boolean(requisicao.is('application/json')),
  });
  app.useGlobalFilters(new FiltroErros());
  app.useGlobalGuards(new GuardaApi(origens, preSessao, limitador));
  await app.init();
  return app;
}

function origemValida(origem: string): boolean {
  try {
    const url = new URL(origem);
    return (
      ['http:', 'https:'].includes(url.protocol) &&
      url.origin === origem &&
      !url.hostname.includes('*')
    );
  } catch {
    return false;
  }
}

const bancoNaoConfigurado: BancoProntidao = {
  async verificar() {
    throw new Error('API_DATABASE_URL ausente.');
  },
};
