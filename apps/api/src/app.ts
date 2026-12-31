import { DiscoveryService, NestFactory } from '@nestjs/core';
import type { Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { AdaptadorHttp } from './http/adaptador-http';
import type { BancoProntidao } from './application/banco-prontidao';
import type { Limitador } from './application/limitador';
import type { Relogio } from './application/relogio';
import { ContextoController } from './http/contexto.controller';
import { COOKIE_SEGURO } from './http/cookies';
import { DOCS_LOCAL, DocsController } from './http/docs.controller';
import { FiltroErros } from './http/filtro-erros';
import { GuardaApi } from './http/guarda-api';
import { BANCO_PRONTIDAO, SaudeController } from './http/saude.controller';
import { LimitadorEmMemoria } from './infra/limitador-memoria';
import { PreSessao } from './infra/pre-sessao';
import { RelogioSistema } from './infra/relogio-sistema';

import { CadastroIdentidade } from './modules/identidade/application/cadastro';
import { ConsultasIdentidade } from './modules/identidade/application/consultas';
import { RecuperacaoIdentidade } from './modules/identidade/application/recuperacao';
import { SessoesIdentidade } from './modules/identidade/application/sessoes';
import {
  comporIdentidade,
  type ConfiguracaoIdentidade,
  type OpcoesIdentidade,
} from './modules/identidade/composicao';
import { IdentidadeController } from './modules/identidade/http/identidade.controller';

export interface ConfiguracaoApi extends ConfiguracaoIdentidade {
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
  identidade?: OpcoesIdentidade;
}

export async function criarAplicacao({
  configuracao,
  relogio = new RelogioSistema(),
  banco,
  limitador = new LimitadorEmMemoria(relogio),
  modulos,
  identidade,
}: OpcoesAplicacao) {
  const { origens, saltosProxy = 0 } = configuracao;
  if (!origens.length || origens.some((origem) => !origemValida(origem)))
    throw new Error('Configure API_ORIGINS com origens HTTP ou HTTPS exatas.');
  if (!Number.isSafeInteger(saltosProxy) || saltosProxy < 0)
    throw new Error(
      'Configure API_TRUST_PROXY_HOPS como um inteiro não negativo.',
    );

  const preSessao = new PreSessao(configuracao.segredoPreSessao, relogio);
  const identidadeComposta = comporIdentidade(
    configuracao,
    relogio,
    identidade,
  );
  const docsLocal = configuracao.docsLocal === true;
  const app = await NestFactory.create<NestExpressApplication>(
    {
      module: AppModule,
      imports: modulos,
      controllers: [
        ContextoController,
        DocsController,
        SaudeController,
        IdentidadeController,
      ],
      providers: [
        { provide: DOCS_LOCAL, useValue: docsLocal },
        { provide: CadastroIdentidade, useValue: identidadeComposta.cadastro },
        {
          provide: ConsultasIdentidade,
          useValue: identidadeComposta.consultas,
        },
        {
          provide: RecuperacaoIdentidade,
          useValue: identidadeComposta.recuperacao,
        },
        { provide: SessoesIdentidade, useValue: identidadeComposta.sessoes },
        {
          provide: 'BANCOS_IDENTIDADE',
          useValue: { onModuleDestroy: identidadeComposta.encerrar },
        },
        {
          provide: GuardaApi,
          inject: [SessoesIdentidade],
          useFactory: (sessoes: SessoesIdentidade) =>
            new GuardaApi(
              origens,
              docsLocal,
              preSessao,
              sessoes,
              limitador,
              identidadeComposta.tentativas,
            ),
        },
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
  const guarda = app.get(GuardaApi);
  try {
    guarda.conferirRotas(app.get(DiscoveryService));
    app.useGlobalFilters(new FiltroErros());
    app.useGlobalGuards(guarda);
    await app.init();
  } catch (erro) {
    await identidadeComposta.encerrar();
    throw erro;
  }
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
