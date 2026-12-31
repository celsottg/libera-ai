import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { criarAplicacao } from '../src/app';
import { PoliticaRota } from '../src/http/politica-rota';
import type { OpcoesPoliticaRota } from '../src/http/politica-rota';
import { RepositorioMemoria } from '../src/modules/identidade/application/repositorio-memoria.test-helper';
import {
  validarCampoNormalizado,
  validarIdCaminho,
  validarPagina,
} from '../src/http/campos';
import { validarContrato } from './suporte/contrato';

@Controller()
@PoliticaRota({ acesso: 'visitante' } as unknown as OpcoesPoliticaRota)
class RotasContrato {
  @Post('fixture/clientes') cadastro() {
    return {};
  }
  @Put('fixture/solicitacoes/:id/risco')
  @PoliticaRota({ acesso: 'sessao' } as unknown as OpcoesPoliticaRota)
  risco(@Param('id') id: string, @Body() corpo: { justificativa?: unknown }) {
    validarIdCaminho(id);
    validarCampoNormalizado(
      corpo.justificativa,
      { passos: ['APARAR'], schema: { type: 'string', minLength: 1 } },
      'justificativa',
    );
    return {};
  }
  @Get('fixture/solicitacoes') pagina(@Query('pagina') valor: string) {
    validarPagina(valor);
    return {};
  }
}
@Module({ controllers: [RotasContrato] })
class ModuloContrato {}

describe('precedência e contrato nas rotas documentadas', () => {
  let app: INestApplication;
  let cookieSessao: string;
  let csrfSessao: string;
  beforeAll(async () => {
    const authId = '00000000-0000-4000-8000-000000000071';
    const repositorio = new RepositorioMemoria([
      {
        id: 1n,
        authId,
        nome: 'Pessoa fictícia',
        cpf: '52998224725',
        emailNormalizado: 'precedencia@example.test',
        perfil: 'CLIENTE',
        situacao: 'ATIVA',
        cadastroRef: '00000000-0000-4000-8000-000000000072',
        perguntaCodigo: 'PRIMEIRO_ANIMAL',
        respostaHash: 'hash-ficticio',
        criadoEm: Date.now(),
      },
    ]);
    app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        ...{ segredoIdentidade: 'segredo-identidade-ficticio-1234567890' },
        origens: ['http://localhost:3000'],
      },
      banco: { verificar: async () => {} },
      modulos: [ModuloContrato],
      identidade: {
        repositorio,
        auth: {
          autenticarNoProvedor: async () => ({
            tipo: 'sucesso',
            authId,
            tokens: {
              accessToken: 'acesso-ficticio',
              refreshToken: 'refresh-ficticio',
              expiraEm: Date.now() + 3600000,
            },
          }),
        },
      },
    } as Parameters<typeof criarAplicacao>[0]);
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    const login = await request(app.getHttpServer())
      .post('/api/v1/sessao')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', contexto.body.csrfToken)
      .send({ email: 'precedencia@example.test', senha: 'Senha fictícia 123!' })
      .expect(200);
    cookieSessao = (login.headers['set-cookie'] as unknown as string[]).find(
      (cookie) => cookie.startsWith('sessao='),
    )!;
    csrfSessao = login.body.csrfToken;
  });
  afterAll(async () => app.close());
  it('sessão ausente precede CSRF', async () => {
    const r = await request(app.getHttpServer())
      .put('/api/v1/fixture/solicitacoes/123/risco')
      .send({})
      .expect(401);
    expect(r.body.codigo).toBe('SESSAO_INVALIDA');
    validarContrato('S10', r);
  });
  it('ID inválido precede campos inválidos', async () => {
    const r = await request(app.getHttpServer())
      .put('/api/v1/fixture/solicitacoes/abc/risco')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', cookieSessao)
      .set('X-CSRF-Token', csrfSessao)
      .send({ invalido: true })
      .expect(404);
    expect(r.body.codigo).toBe('NAO_ENCONTRADO');
    validarContrato('S10', r);
    const corpoInvalido = await request(app.getHttpServer())
      .put('/api/v1/fixture/solicitacoes/123/risco')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', cookieSessao)
      .set('X-CSRF-Token', csrfSessao)
      .send({ invalido: true })
      .expect(422);
    expect(corpoInvalido.body.codigo).toBe('CAMPO_INVALIDO');
    validarContrato('S10', corpoInvalido);
  });
  it('tipo não JSON retorna 415', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/v1/fixture/clientes')
      .set('Content-Type', 'text/plain')
      .send('teste')
      .expect(415);
    expect(r.body.codigo).toBe('TIPO_NAO_ACEITO');
    validarContrato('ID01', r);
  });
  it('pagina=0 retorna 422', async () => {
    const r = await request(app.getHttpServer())
      .get('/api/v1/fixture/solicitacoes?pagina=0')
      .expect(422);
    expect(r.body.codigo).toBe('CAMPO_INVALIDO');
    validarContrato('S04', r);
  });
  it('JSON ilegível retorna 400', async () => {
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    const r = await request(app.getHttpServer())
      .post('/api/v1/fixture/clientes')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', contexto.body.csrfToken)
      .set('Content-Type', 'application/json')
      .send('{')
      .expect(400);
    expect(r.body.codigo).toBe('REQUISICAO_INVALIDA');
    validarContrato('ID01', r);
  });
  it.each([undefined, 'null', 'http://malicioso.invalid'])(
    'recusa Origin %s',
    async (origin) => {
      const contexto = await request(app.getHttpServer()).get(
        '/api/v1/contexto',
      );
      const chamada = request(app.getHttpServer())
        .post('/api/v1/fixture/clientes')
        .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
        .set('X-CSRF-Token', contexto.body.csrfToken)
        .send({});
      if (origin !== undefined) chamada.set('Origin', origin);
      const r = await chamada.expect(403);
      expect(r.body.codigo).toBe('CSRF_INVALIDO');
      validarContrato('ID01', r);
    },
  );
  it('rejeita token de tamanho diferente', async () => {
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    const r = await request(app.getHttpServer())
      .post('/api/v1/fixture/clientes')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', 'x')
      .send({})
      .expect(403);
    expect(r.body.codigo).toBe('CSRF_INVALIDO');
    validarContrato('ID01', r);
  });
  it('limite do leitor devolve 400 fora de S12', async () => {
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    const r = await request(app.getHttpServer())
      .post('/api/v1/fixture/clientes')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', contexto.body.csrfToken)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ dado: 'x'.repeat(2_000_000) }))
      .expect(400);
    expect(r.body.codigo).toBe('REQUISICAO_INVALIDA');
    validarContrato('ID01', r);
  });
});

@Controller()
@PoliticaRota({ acesso: 'visitante' } as unknown as OpcoesPoliticaRota)
class RotaLimitada {
  @Post('fixture/clientes')
  @PoliticaRota({ operacao: 'ID01', limite: { maximo: 1, janelaMs: 60000 } })
  cadastro() {
    return {};
  }
}
@Module({ controllers: [RotaLimitada] })
class ModuloLimitado {}

describe('contrato do limitador', () => {
  it('ID01 devolve 429 com Retry-After válido', async () => {
    const app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        ...{ segredoIdentidade: 'segredo-identidade-ficticio-1234567890' },
        origens: ['http://localhost:3000'],
      },
      banco: { verificar: async () => {} },
      modulos: [ModuloLimitado],
    });
    try {
      const contexto = await request(app.getHttpServer()).get(
        '/api/v1/contexto',
      );
      await request(app.getHttpServer())
        .post('/api/v1/fixture/clientes')
        .send({})
        .expect(403);
      await request(app.getHttpServer())
        .post('/api/v1/fixture/clientes')
        .send({})
        .expect(403);
      await request(app.getHttpServer())
        .post('/api/v1/fixture/clientes')
        .set('Origin', 'http://localhost:3000')
        .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
        .set('X-CSRF-Token', contexto.body.csrfToken)
        .send({})
        .expect(201);
      const r = await request(app.getHttpServer())
        .post('/api/v1/fixture/clientes')
        .set('Origin', 'http://localhost:3000')
        .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
        .set('X-CSRF-Token', contexto.body.csrfToken)
        .send({})
        .expect(429);
      expect(r.body.codigo).toBe('LIMITE_TENTATIVAS');
      validarContrato('ID01', r);
      expect(Number(r.headers['retry-after'])).toBeGreaterThan(0);
    } finally {
      await app.close();
    }
  });
});

describe('isolamento e validade de pré-sessões', () => {
  it('recusa token de outra pré-sessão, cookie adulterado, expirado e de outro segredo', async () => {
    let agora = 1_000_000;
    const relogio = { agora: () => agora, dataEmSaoPaulo: () => '1970-01-01' };
    const configuracao = {
      segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
      ...{ segredoIdentidade: 'segredo-identidade-ficticio-1234567890' },
      origens: ['http://localhost:3000'],
    };
    const opcoes = {
      configuracao,
      relogio,
      banco: { verificar: async () => {} },
      modulos: [ModuloContrato],
    };
    const app = await criarAplicacao(opcoes);
    const outraApp = await criarAplicacao({
      ...opcoes,
      configuracao: {
        ...configuracao,
        segredoPreSessao: 'outro-segredo-ficticio-somente-teste',
      },
    });
    try {
      const a = await request(app.getHttpServer()).get('/api/v1/contexto');
      const b = await request(app.getHttpServer()).get('/api/v1/contexto');
      const estrangeira = await request(outraApp.getHttpServer()).get(
        '/api/v1/contexto',
      );
      const cookieA = (
        a.headers['set-cookie'] as unknown as string[]
      )[0]!.split(';')[0]!;
      const cookieB = (
        b.headers['set-cookie'] as unknown as string[]
      )[0]!.split(';')[0]!;
      const cookieOutro = (
        estrangeira.headers['set-cookie'] as unknown as string[]
      )[0]!.split(';')[0]!;
      async function rejeitar(cookie: string, token: string) {
        const r = await request(app.getHttpServer())
          .post('/api/v1/fixture/clientes')
          .set('Origin', 'http://localhost:3000')
          .set('Cookie', cookie)
          .set('X-CSRF-Token', token)
          .send({})
          .expect(403);
        expect(r.body.codigo).toBe('CSRF_INVALIDO');
        validarContrato('ID01', r);
      }
      await rejeitar(cookieA, b.body.csrfToken);
      await rejeitar(cookieA + 'x', a.body.csrfToken);
      await rejeitar(cookieOutro, estrangeira.body.csrfToken);
      agora += 12 * 60 * 60 * 1000;
      await rejeitar(cookieB, b.body.csrfToken);
    } finally {
      await outraApp.close();
      await app.close();
    }
  });
});

@Controller()
@PoliticaRota({ acesso: 'visitante' } as unknown as OpcoesPoliticaRota)
class RotasLimite {
  @Post('fixture/clientes')
  @PoliticaRota({ operacao: 'ID01', limite: { maximo: 1, janelaMs: 1000 } })
  clientes() {
    return {};
  }
  @Post('fixture/sessao')
  @PoliticaRota({ operacao: 'ID04', limite: { maximo: 1, janelaMs: 1000 } })
  sessao() {
    return {};
  }
}
@Module({ controllers: [RotasLimite] })
class ModuloLimites {}

describe('janelas e chaves do limitador HTTP', () => {
  it('com um salto usa o endereço mais próximo como origem', async () => {
    const app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        ...{ segredoIdentidade: 'segredo-identidade-ficticio-1234567890' },
        origens: ['http://localhost:3000'],
        saltosProxy: 1,
      },
      banco: { verificar: async () => {} },
      modulos: [ModuloLimites],
    });
    try {
      const contexto = await request(app.getHttpServer()).get(
        '/api/v1/contexto',
      );
      const enviar = (origem: string) =>
        request(app.getHttpServer())
          .post('/api/v1/fixture/clientes')
          .set('Origin', 'http://localhost:3000')
          .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
          .set('X-CSRF-Token', contexto.body.csrfToken)
          .set('X-Forwarded-For', origem)
          .send({});
      await request(app.getHttpServer())
        .post('/api/v1/fixture/clientes')
        .set('X-Forwarded-For', '192.0.2.1, 192.0.2.20')
        .send({})
        .expect(403);
      await enviar('192.0.2.1, 192.0.2.20').expect(201);
      const bloqueado = await enviar('192.0.2.2, 192.0.2.20').expect(429);
      validarContrato('ID01', bloqueado);
      await enviar('192.0.2.2, 192.0.2.21').expect(201);
    } finally {
      await app.close();
    }
  });
  it('isola operação, ignora cabeçalho forjado e reabre na virada da janela', async () => {
    let agora = 0;
    const app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        ...{ segredoIdentidade: 'segredo-identidade-ficticio-1234567890' },
        origens: ['http://localhost:3000'],
      },
      relogio: { agora: () => agora, dataEmSaoPaulo: () => '1970-01-01' },
      banco: { verificar: async () => {} },
      modulos: [ModuloLimites],
    });
    try {
      const contexto = await request(app.getHttpServer()).get(
        '/api/v1/contexto',
      );
      const enviar = (rota: string, encaminhado?: string) => {
        const chamada = request(app.getHttpServer())
          .post(`/api/v1/fixture/${rota}`)
          .set('Origin', 'http://localhost:3000')
          .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
          .set('X-CSRF-Token', contexto.body.csrfToken);
        if (encaminhado) chamada.set('X-Forwarded-For', encaminhado);
        return chamada.send({});
      };
      await request(app.getHttpServer())
        .post('/api/v1/fixture/clientes')
        .set('X-Forwarded-For', '192.0.2.1')
        .send({})
        .expect(403);
      await enviar('clientes', '192.0.2.1').expect(201);
      const bloqueado = await enviar('clientes', '192.0.2.2').expect(429);
      validarContrato('ID01', bloqueado);
      await enviar('sessao').expect(201);
      agora = 999;
      await enviar('clientes').expect(429);
      agora = 1000;
      await enviar('clientes').expect(201);
    } finally {
      await app.close();
    }
  });
});
