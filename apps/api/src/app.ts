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
import { criarPrisma } from './infra/prisma';
import { CatalogoVigente } from './modules/credito/application/catalogo';
import { SimulacaoCredito } from './modules/credito/application/simulacao';
import {
  comporCredito,
  type OpcoesCredito,
} from './modules/credito/composicao';
import { CreditoController } from './modules/credito/http/credito.controller';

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

import { AcessosPedido } from './modules/solicitacoes/application/acessos';
import { Acompanhamento } from './modules/solicitacoes/application/acompanhamento';
import { Analise } from './modules/solicitacoes/application/analise';
import { EnviarArquivo } from './modules/solicitacoes/application/enviar-arquivo';
import { ConsultarFila } from './modules/solicitacoes/application/fila';
import { LimpezaTemporarios } from './modules/solicitacoes/application/limpeza';
import { RegistroSolicitacao } from './modules/solicitacoes/application/registro';
import { Responsabilidade } from './modules/solicitacoes/application/responsabilidade';
import {
  comporSolicitacoes,
  type ConfiguracaoSolicitacoes,
  type OpcoesSolicitacoes,
} from './modules/solicitacoes/composicao';
import { SolicitacoesController } from './modules/solicitacoes/http/solicitacoes.controller';

export interface ConfiguracaoApi
  extends ConfiguracaoIdentidade, ConfiguracaoSolicitacoes {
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
  credito?: OpcoesCredito;
  solicitacoes?: OpcoesSolicitacoes;
}

export async function criarAplicacao({
  configuracao,
  relogio = new RelogioSistema(),
  banco,
  limitador = new LimitadorEmMemoria(relogio),
  modulos,
  identidade,
  credito,
  solicitacoes,
}: OpcoesAplicacao) {
  const { origens, saltosProxy = 0 } = configuracao;
  if (!origens.length || origens.some((origem) => !origemValida(origem)))
    throw new Error('Configure API_ORIGINS com origens HTTP ou HTTPS exatas.');
  if (!Number.isSafeInteger(saltosProxy) || saltosProxy < 0)
    throw new Error(
      'Configure API_TRUST_PROXY_HOPS como um inteiro não negativo.',
    );

  const preSessao = new PreSessao(configuracao.segredoPreSessao, relogio);
  const url = configuracao.bancoIdentidadeUrl;
  const prisma =
    url &&
    (!identidade?.repositorio ||
      !credito?.catalogo ||
      !solicitacoes?.registro ||
      !solicitacoes?.consultas ||
      !solicitacoes?.acessos ||
      !solicitacoes?.responsabilidade ||
      !solicitacoes?.fila ||
      !solicitacoes?.analise)
      ? criarPrisma(url)
      : undefined;
  let encerramento: Promise<void> | undefined;
  const encerrar = () => (encerramento ??= prisma?.$disconnect());

  try {
    const identidadeComposta = comporIdentidade(
      configuracao,
      relogio,
      prisma,
      identidade,
    );
    const creditoComposto = comporCredito(prisma, relogio, credito);
    const solicitacoesCompostas = comporSolicitacoes(
      configuracao,
      prisma,
      relogio,
      (entrada, instante) =>
        creditoComposto.simulacao.conferirCondicoesDoEnvio(entrada, instante),
      solicitacoes,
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
          CreditoController,
          SolicitacoesController,
        ],
        providers: [
          { provide: DOCS_LOCAL, useValue: docsLocal },
          {
            provide: CadastroIdentidade,
            useValue: identidadeComposta.cadastro,
          },
          {
            provide: ConsultasIdentidade,
            useValue: identidadeComposta.consultas,
          },
          {
            provide: RecuperacaoIdentidade,
            useValue: identidadeComposta.recuperacao,
          },
          { provide: SessoesIdentidade, useValue: identidadeComposta.sessoes },
          { provide: CatalogoVigente, useValue: creditoComposto.catalogo },
          { provide: SimulacaoCredito, useValue: creditoComposto.simulacao },
          { provide: EnviarArquivo, useValue: solicitacoesCompostas.envio },
          {
            provide: RegistroSolicitacao,
            useValue: solicitacoesCompostas.registro,
          },
          {
            provide: Acompanhamento,
            useValue: solicitacoesCompostas.acompanhamento,
          },
          { provide: AcessosPedido, useValue: solicitacoesCompostas.acessos },
          { provide: Analise, useValue: solicitacoesCompostas.analise },
          { provide: ConsultarFila, useValue: solicitacoesCompostas.fila },
          {
            provide: Responsabilidade,
            useValue: solicitacoesCompostas.responsabilidade,
          },
          {
            provide: LimpezaTemporarios,
            useValue: solicitacoesCompostas.limpeza,
          },
          {
            provide: 'CICLO_LIMPEZA',
            useValue: solicitacoesCompostas.cicloLimpeza,
          },
          {
            provide: 'PRISMA',
            useValue: { onModuleDestroy: encerrar },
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
    guarda.conferirRotas(app.get(DiscoveryService));
    app.useGlobalFilters(new FiltroErros());
    app.useGlobalGuards(guarda);
    await app.init();
    return app;
  } catch (erro) {
    await encerrar();
    throw erro;
  }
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
