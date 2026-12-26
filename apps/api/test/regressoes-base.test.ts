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
import { validarIdCaminho } from '../src/http/campos';
import { validarContrato } from './suporte/contrato';

const origem = 'http://localhost:3000';
const segredoPreSessao = 'segredo-ficticio-somente-teste-123456';

@Controller('solicitacoes')
@PoliticaRota({
  sessao: (req) => {
    if (req.get('X-Estado-Teste') === 'indisponivel')
      throw new Error('falha-ficticia-de-banco');
    return req.get('X-Sessao-Teste');
  },
  acesso: (req) => {
    if (req.get('X-Vinculo-Teste') === 'negado')
      throw new ErroApi('ACESSO_NEGADO');
    req.res?.set('X-Acesso-Classe-Teste', 'executado');
  },
})
class SolicitacoesTeste {
  @Get(':id')
  obter() {
    return {};
  }

  @Post(':id/envio')
  @PoliticaRota({ operacao: 'envio-teste', sessao: () => 'sessao-metodo' })
  enviar() {
    return {};
  }

  @Put(':id/risco')
  @PoliticaRota({
    acesso: (req) => {
      validarIdCaminho(req.params.id);
      req.res?.set('X-Acesso-Metodo-Teste', 'executado');
    },
  })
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

function criar(origens = [origem]) {
  return criarAplicacao({
    configuracao: { segredoPreSessao, origens },
    modulos: [ModuloRegressoes],
  });
}

describe('regressões da base HTTP', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await criar();
  });
  afterAll(async () => app.close());

  it('o método não apaga a exigência de sessão da classe, mesmo com outro resolvedor', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/solicitacoes/7/envio')
      .set('Origin', origem)
      .set('X-CSRF-Token', 'sessao-metodo')
      .send({})
      .expect(401);
  });

  it('prioriza o token da classe quando ambos os resolvedores são válidos', async () => {
    const enviar = (token: string) =>
      request(app.getHttpServer())
        .post('/api/v1/solicitacoes/7/envio')
        .set('Origin', origem)
        .set('X-Sessao-Teste', 'token-classe')
        .set('X-CSRF-Token', token)
        .send({});

    await enviar('token-classe').expect(201);
    const recusa = await enviar('sessao-metodo').expect(403);
    expect(recusa.body.codigo).toBe('CSRF_INVALIDO');
  });

  it('executa os acessos da classe e do método em sequência após CSRF', async () => {
    const risco = () =>
      request(app.getHttpServer())
        .put('/api/v1/solicitacoes/7/risco')
        .set('Origin', origem)
        .set('X-Sessao-Teste', 'token-valido');

    const csrf = await risco()
      .set('X-Vinculo-Teste', 'negado')
      .send({ risco: 'BAIXO' })
      .expect(403);
    expect(csrf.body.codigo).toBe('CSRF_INVALIDO');
    expect(csrf.headers['x-acesso-classe-teste']).toBeUndefined();
    expect(csrf.headers['x-acesso-metodo-teste']).toBeUndefined();

    const vinculo = await risco()
      .set('X-CSRF-Token', 'token-valido')
      .set('X-Vinculo-Teste', 'negado')
      .send({ risco: 'BAIXO' })
      .expect(403);
    expect(vinculo.body.codigo).toBe('ACESSO_NEGADO');
    expect(vinculo.headers['x-acesso-metodo-teste']).toBeUndefined();

    await risco()
      .set('X-CSRF-Token', 'token-valido')
      .send({ risco: 'BAIXO' })
      .expect(200)
      .expect('X-Acesso-Classe-Teste', 'executado')
      .expect('X-Acesso-Metodo-Teste', 'executado');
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
        .put('/api/v1/solicitacoes/7/risco')
        .set('Origin', origem)
        .set('X-Sessao-Teste', 'token-valido')
        .set('X-CSRF-Token', 'token-valido')
        .set('Content-Type', 'application/json')
        .send(corpo)
        .expect(422)
        .expect('X-Acesso-Metodo-Teste', 'executado');
      validarContrato('S10', resposta);
    },
  );

  it('normaliza corpo ausente para objeto vazio na escrita', async () => {
    const autenticada = (metodo: 'put' | 'delete', caminho: string) =>
      request(app.getHttpServer())
        [metodo](caminho)
        .set('Origin', origem)
        .set('X-Sessao-Teste', 'token-valido')
        .set('X-CSRF-Token', 'token-valido');
    const campos = await autenticada(
      'put',
      '/api/v1/solicitacoes/7/risco',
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

      const falha = await chamada()
        .set('X-Sessao-Teste', 'token-valido')
        .expect(500);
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
        .set('X-Sessao-Teste', 'token-valido')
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
    const resposta = await request(app.getHttpServer())
      .put('/api/v1/solicitacoes/7/risco')
      .set('X-Estado-Teste', 'indisponivel')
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
