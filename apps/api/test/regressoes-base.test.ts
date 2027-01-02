import { spawn } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';
import {
  Body,
  Controller,
  Delete,
  Get,
  Module,
  Post,
  Put,
  type INestApplication,
} from '@nestjs/common';
import request from 'supertest';
import { criarAplicacao } from '../src/app';
import { ErroApi } from '../src/http/erro-api';
import { PoliticaRota } from '../src/http/politica-rota';
import { RepositorioMemoria } from '../src/modules/identidade/application/repositorio-memoria.test-helper';
import { Segredos } from '../src/modules/identidade/infra/segredos';
import { validarContrato } from './suporte/contrato';

const origem = 'http://localhost:3000';
const segredoPreSessao = 'segredo-ficticio-somente-teste-123456';
const segredoIdentidade = 'identidade-ficticia-somente-teste-123456';
const segredos = new Segredos(segredoIdentidade);
const cookie = segredos.token();
const csrfToken = segredos.csrfDaSessao(cookie);
const sessao = 'sessao=' + cookie;

@Controller('solicitacoes')
@PoliticaRota({ acesso: 'sessao' })
class SolicitacoesTeste {
  @Get(':id')
  obter() {
    return {};
  }

  @Post(':id/envio')
  @PoliticaRota({ operacao: 'envio-teste', acesso: 'analista' })
  enviar() {
    return {};
  }

  @Put(':id/corpo-teste')
  @PoliticaRota({ parametrosId: ['id'] })
  risco(@Body() corpo: { risco?: string }) {
    if (Object.getPrototypeOf(corpo) !== Object.prototype) return {};
    if (!corpo.risco) throw new ErroApi('CAMPO_INVALIDO');
    return {};
  }

  @Delete(':id/sem-corpo')
  excluir(@Body() corpo: unknown) {
    return { corpo };
  }

  @Get(':id/falha')
  falha() {
    throw Object.assign(new Error('dados-internos-ficticios'), {
      code: 'E_TESTE',
    });
  }

  @Get(':id/falha-com-dados')
  falhaComDados() {
    throw Object.assign(new Error('falha da fixture'), {
      code: 'pessoa-ficticia@example.test',
      name: '00000000000',
    });
  }
}

@Controller('teste-visitante')
@PoliticaRota({ acesso: 'visitante' })
class VisitanteTeste {
  @Put()
  alterar() {
    return {};
  }
  @Delete()
  excluir() {
    return {};
  }
}

@Module({ controllers: [SolicitacoesTeste, VisitanteTeste] })
class ModuloRegressoes {}

async function criar(
  origens = [origem],
  repositorio = new RepositorioMemoria(),
) {
  repositorio.adicionarConta({
    id: 1n,
    authId: 'bed8d6ac-bdc7-4f4a-9282-40dcd4b198b4',
    nome: 'Pessoa Fictícia',
    emailNormalizado: 'pessoa@example.test',
    cpf: '01234567890',
    perfil: 'CLIENTE',
    situacao: 'ATIVA',
    cadastroRef: '01deef86-450e-45e1-b01b-3fabe6f024e8',
    perguntaCodigo: null,
    respostaHash: null,
    criadoEm: 0,
  });
  const identificadorHash = segredos.hashToken(cookie);
  const expiraEm = Date.now() + 86_400_000;
  await repositorio.criarSessao({
    usuarioId: 1n,
    criadaEm: 0,
    expiraEm,
    identificadorHash,
    tokensCifrados: segredos.cifrarTokens(
      { accessToken: 'teste', refreshToken: 'teste', expiraEm },
      identificadorHash,
    ),
  });
  return criarAplicacao({
    configuracao: { segredoPreSessao, segredoIdentidade, origens },
    modulos: [ModuloRegressoes],
    identidade: { repositorio },
  });
}

describe('regressões da base HTTP', () => {
  let app: INestApplication;
  const repositorio = new RepositorioMemoria();
  beforeAll(async () => {
    app = await criar([origem], repositorio);
  });
  afterAll(async () => app.close());

  it('uma política de método que exige analista mantém a exigência de sessão', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/solicitacoes/7/envio')
      .set('Origin', origem)
      .send({})
      .expect(401);
  });

  it('confere CSRF antes do perfil e perfil antes do corpo', async () => {
    const enviar = (token: string) =>
      request(app.getHttpServer())
        .post('/api/v1/solicitacoes/7/envio')
        .set('Origin', origem)
        .set('Cookie', sessao)
        .set('X-CSRF-Token', token)
        .set('Content-Type', 'application/json')
        .send('{');

    expect((await enviar('token-incorreto').expect(403)).body.codigo).toBe(
      'CSRF_INVALIDO',
    );
    expect((await enviar(csrfToken).expect(403)).body.codigo).toBe(
      'ACESSO_NEGADO',
    );
  });

  it.each(['get', 'put'] as const)(
    '%s com ID de codificação inválida responde 404',
    async (metodo) => {
      const caminho =
        metodo === 'put'
          ? '/api/v1/solicitacoes/%ff/risco'
          : '/api/v1/solicitacoes/%ff';
      const resposta = await request(app.getHttpServer())
        [metodo](caminho)
        .expect(404);
      validarContrato(metodo === 'put' ? 'S10' : 'S03', resposta);
    },
  );

  it.each(['null', '7', '"texto"', '[]'])(
    'JSON %s legível e sem objeto dá 422 depois de conferir acesso',
    async (corpo) => {
      const resposta = await request(app.getHttpServer())
        .put('/api/v1/solicitacoes/7/corpo-teste')
        .set('Origin', origem)
        .set('Cookie', sessao)
        .set('X-CSRF-Token', csrfToken)
        .set('Content-Type', 'application/json')
        .send(corpo)
        .expect(422);
      validarContrato('S10', resposta);
    },
  );

  it('normaliza corpo ausente para objeto vazio na escrita', async () => {
    const autenticada = (metodo: 'put' | 'delete', caminho: string) =>
      request(app.getHttpServer())
        [metodo](caminho)
        .set('Origin', origem)
        .set('Cookie', sessao)
        .set('X-CSRF-Token', csrfToken);
    const campos = await autenticada(
      'put',
      '/api/v1/solicitacoes/7/corpo-teste',
    ).expect(422);
    validarContrato('S10', campos);
    await autenticada('delete', '/api/v1/solicitacoes/7/sem-corpo').expect(
      200,
      { corpo: {} },
    );
  });

  it('ignora JSON ilegível em GET e não anuncia Express', async () => {
    const resposta = await request(app.getHttpServer())
      .get('/api/v1/contexto')
      .set('Content-Type', 'application/json')
      .send('{')
      .expect(200);
    validarContrato('AP1', resposta);
    expect(resposta.headers['x-powered-by']).toBeUndefined();
  });

  it('AP1 não anuncia Express em GET sem corpo', async () => {
    const resposta = await request(app.getHttpServer())
      .get('/api/v1/contexto')
      .expect(200);
    expect(resposta.headers['x-powered-by']).toBeUndefined();
  });

  it('registra somente método, rota-modelo e código em 500, sem mensagem no log ou na resposta', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const chamada = () =>
        request(app.getHttpServer())
          .get('/api/v1/solicitacoes/id-ficticio/falha?consulta=privada')
          .set('Cookie', 'cookie=privado');
      await chamada().expect(401);
      expect(log).not.toHaveBeenCalled();

      const falha = await chamada().set('Cookie', sessao).expect(500);
      expect(falha.body).toEqual({
        codigo: 'ERRO_INTERNO',
        mensagem: 'Não foi possível concluir a operação.',
      });
      expect(log.mock.calls).toEqual([
        [
          'Falha HTTP 500',
          {
            metodo: 'GET',
            rota: '/api/v1/solicitacoes/:id/falha',
            erro: 'E_TESTE',
          },
        ],
      ]);
    } finally {
      log.mockRestore();
    }
  });

  it('descarta campos code e name com dados pessoais fictícios no registro 500', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await request(app.getHttpServer())
        .get('/api/v1/solicitacoes/7/falha-com-dados')
        .set('Cookie', sessao)
        .expect(500);

      expect(log.mock.calls).toEqual([
        [
          'Falha HTTP 500',
          {
            metodo: 'GET',
            rota: '/api/v1/solicitacoes/:id/falha-com-dados',
            erro: 'Erro',
          },
        ],
      ]);
    } finally {
      log.mockRestore();
    }
  });

  it.each(['put', 'delete'] as const)(
    '%s exige CSRF para visitante',
    async (metodo) => {
      const resposta = await request(app.getHttpServer())
        [metodo]('/api/v1/teste-visitante')
        .set('Origin', origem)
        .expect(403);
      expect(resposta.body.codigo).toBe('CSRF_INVALIDO');
    },
  );

  it('sessão temporariamente indisponível dá 503 antes de CSRF', async () => {
    jest
      .spyOn(repositorio, 'buscarSessaoComConta')
      .mockRejectedValueOnce(new Error('falha de banco fictícia'));
    const resposta = await request(app.getHttpServer())
      .put('/api/v1/solicitacoes/7/risco')
      .set('Cookie', sessao)
      .send({})
      .expect(503);
    validarContrato('S10', resposta);
  });

  it('AP1 reutiliza a pré-sessão sem renovar o cookie e aplica suas flags', async () => {
    const agente = request.agent(app.getHttpServer());
    const primeira = await agente.get('/api/v1/contexto').expect(200);
    const cookies = primeira.headers['set-cookie'] as unknown as string[];
    expect(cookies).toHaveLength(1);
    expect(/; HttpOnly(?:;|$)/.test(cookies[0] ?? '')).toBe(true);
    expect(/; SameSite=Lax(?:;|$)/.test(cookies[0] ?? '')).toBe(true);
    expect(/; Path=\/api(?:;|$)/.test(cookies[0] ?? '')).toBe(true);
    expect(/; Secure(?:;|$)|; Max-Age=/.test(cookies[0] ?? '')).toBe(false);
    const segunda = await agente.get('/api/v1/contexto').expect(200);
    expect(segunda.body.csrfToken === primeira.body.csrfToken).toBe(true);
    expect(segunda.headers['set-cookie']).toBeUndefined();
  });

  it.each([
    '/',
    '/openapi.json',
    '/openapi.yaml',
    '/swagger-ui.css',
    '/swagger-ui-bundle.js',
    '/swagger-initializer.js',
    '/recurso-inexistente',
  ])(
    'documentação e recursos ficam fechados por padrão em %s',
    async (caminho) => {
      const resposta = await request(app.getHttpServer())
        .get('/api/docs' + (caminho === '/' ? '' : caminho))
        .expect(401)
        .expect('Cache-Control', 'no-store');
      expect(resposta.body.codigo).toBe('SESSAO_INVALIDA');
    },
  );
});

it('origem HTTPS marca o cookie Secure mesmo sem cabeçalho do proxy', async () => {
  const app = await criar(['https://example.test']);
  try {
    const resposta = await request(app.getHttpServer())
      .get('/api/v1/contexto')
      .expect(200);
    const cookies = resposta.headers['set-cookie'] as unknown as string[];
    expect(/; Secure(?:;|$)/.test(cookies[0] ?? '')).toBe(true);
  } finally {
    await app.close();
  }
});

it.each([
  { origens: [] },
  { origens: ['http://*'] },
  { origens: ['https://example.test/rota'] },
])('recusa lista de origens inválida %j', async ({ origens }) => {
  await expect(criar(origens)).rejects.toThrow('Configure API_ORIGINS');
});

it('falha de inicialização informa EADDRINUSE sem detalhes do sistema', async () => {
  const servidor = createServer();
  await new Promise<void>((resolver) => servidor.listen(0, resolver));
  try {
    const { port } = servidor.address() as AddressInfo;
    const filho = spawn(
      process.execPath,
      ['--require', 'ts-node/register', 'src/main.ts'],
      {
        env: {
          ...process.env,
          PORT: String(port),
          API_DATABASE_URL: '',
          API_ORIGINS: origem,
          PRE_SESSAO_SECRET: segredoPreSessao,
          IDENTIDADE_SECRET: segredoIdentidade,
        },
        stdio: ['ignore', 'ignore', 'pipe'],
        timeout: 8000,
      },
    );
    let stderr = '';
    filho.stderr.setEncoding('utf8').on('data', (texto: string) => {
      stderr += texto;
    });
    const codigo = await new Promise((resolver) =>
      filho.once('close', resolver),
    );
    expect(codigo).toBe(1);
    expect(stderr.trim()).toBe('Não foi possível iniciar a API (EADDRINUSE).');
  } finally {
    servidor.close();
  }
}, 10000);

it('recusa iniciar com uma rota sem política declarada', async () => {
  @Controller('sem-politica')
  class SemPolitica {
    @Get()
    obter() {
      return {};
    }
  }
  @Module({ controllers: [SemPolitica] })
  class ModuloSemPolitica {}

  const resultado = await criarAplicacao({
    configuracao: { segredoPreSessao, segredoIdentidade, origens: [origem] },
    modulos: [ModuloSemPolitica],
  }).then(
    async (app) => {
      await app.close();
      return 'iniciada';
    },
    (erro: Error) => erro.message,
  );
  expect(resultado).toBe('Declare a política de acesso de SemPolitica.obter.');
});

it('recusa iniciar com uma política pública aplicada a uma escrita', async () => {
  @Controller('politica-publica')
  @PoliticaRota({ acesso: 'analista' })
  class EscritaPublica {
    @Post()
    @PoliticaRota({ acesso: 'publica' })
    alterar() {
      return {};
    }
  }
  @Module({ controllers: [EscritaPublica] })
  class ModuloEscritaPublica {}

  const resultado = await criarAplicacao({
    configuracao: { segredoPreSessao, segredoIdentidade, origens: [origem] },
    modulos: [ModuloEscritaPublica],
  }).then(
    async (app) => {
      await app.close();
      return 'iniciada';
    },
    (erro: Error) => erro.message,
  );
  expect(resultado).toBe(
    'Declare uma política com CSRF em EscritaPublica.alterar.',
  );
});
