import {
  Body,
  Controller,
  Get,
  Module,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { criarAplicacao } from '../src/app';
import { PoliticaRota } from '../src/http/politica-rota';
import {
  validarCampoNormalizado,
  validarIdCaminho,
  validarPagina,
} from '../src/http/campos';
import { validarContrato } from './suporte/contrato';

@Controller()
class RotasContrato {
  @Post('clientes') cadastro() {
    return {};
  }
  @Put('solicitacoes/:id/risco')
  @PoliticaRota({
    sessao: (r) => r.get('X-Sessao-Teste'),
    acesso: (r) => {
      validarIdCaminho(r.params.id);
    },
  })
  risco(@Body() corpo: { justificativa?: unknown }) {
    validarCampoNormalizado(
      corpo.justificativa,
      { passos: ['APARAR'], schema: { type: 'string', minLength: 1 } },
      'justificativa',
    );
    return {};
  }
  @Get('solicitacoes') pagina(@Query('pagina') valor: string) {
    validarPagina(valor);
    return {};
  }
}
@Module({ controllers: [RotasContrato] })
class ModuloContrato {}

describe('precedência e contrato nas rotas documentadas', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        origens: ['http://localhost:3000'],
      },
      banco: { verificar: async () => {} },
      modulos: [ModuloContrato],
    });
  });
  afterAll(async () => app.close());
  it('sessão ausente precede CSRF', async () => {
    const r = await request(app.getHttpServer())
      .put('/api/v1/solicitacoes/123/risco')
      .send({})
      .expect(401);
    expect(r.body.codigo).toBe('SESSAO_INVALIDA');
    validarContrato('S10', r);
  });
  it('ID inválido precede campos inválidos', async () => {
    const r = await request(app.getHttpServer())
      .put('/api/v1/solicitacoes/abc/risco')
      .set('Origin', 'http://localhost:3000')
      .set('X-Sessao-Teste', 'token-ficticio')
      .set('X-CSRF-Token', 'token-ficticio')
      .send({ invalido: true })
      .expect(404);
    expect(r.body.codigo).toBe('NAO_ENCONTRADO');
    validarContrato('S10', r);
    const corpoInvalido = await request(app.getHttpServer())
      .put('/api/v1/solicitacoes/123/risco')
      .set('Origin', 'http://localhost:3000')
      .set('X-Sessao-Teste', 'token-ficticio')
      .set('X-CSRF-Token', 'token-ficticio')
      .send({ invalido: true })
      .expect(422);
    expect(corpoInvalido.body.codigo).toBe('CAMPO_INVALIDO');
    validarContrato('S10', corpoInvalido);
  });
  it('tipo não JSON retorna 415', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/v1/clientes')
      .set('Content-Type', 'text/plain')
      .send('teste')
      .expect(415);
    expect(r.body.codigo).toBe('TIPO_NAO_ACEITO');
    validarContrato('ID01', r);
  });
  it('pagina=0 retorna 422', async () => {
    const r = await request(app.getHttpServer())
      .get('/api/v1/solicitacoes?pagina=0')
      .expect(422);
    expect(r.body.codigo).toBe('CAMPO_INVALIDO');
    validarContrato('S04', r);
  });
  it('JSON ilegível retorna 400', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/v1/clientes')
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
        .post('/api/v1/clientes')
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
      .post('/api/v1/clientes')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', 'x')
      .send({})
      .expect(403);
    expect(r.body.codigo).toBe('CSRF_INVALIDO');
    validarContrato('ID01', r);
  });
  it('limite do leitor devolve 400 fora de S12', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/v1/clientes')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ dado: 'x'.repeat(2_000_000) }))
      .expect(400);
    expect(r.body.codigo).toBe('REQUISICAO_INVALIDA');
    validarContrato('ID01', r);
  });
});

@Controller()
class RotaLimitada {
  @Post('clientes')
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
        origens: ['http://localhost:3000'],
      },
      banco: { verificar: async () => {} },
      modulos: [ModuloLimitado],
    });
    try {
      await request(app.getHttpServer())
        .post('/api/v1/clientes')
        .send({})
        .expect(403);
      const r = await request(app.getHttpServer())
        .post('/api/v1/clientes')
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
          .post('/api/v1/clientes')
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
class RotasLimite {
  @Post('clientes')
  @PoliticaRota({ operacao: 'ID01', limite: { maximo: 1, janelaMs: 1000 } })
  clientes() {
    return {};
  }
  @Post('sessao')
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
        origens: ['http://localhost:3000'],
        saltosProxy: 1,
      },
      banco: { verificar: async () => {} },
      modulos: [ModuloLimites],
    });
    try {
      await request(app.getHttpServer())
        .post('/api/v1/clientes')
        .set('X-Forwarded-For', '192.0.2.1, 192.0.2.20')
        .send({})
        .expect(403);
      const bloqueado = await request(app.getHttpServer())
        .post('/api/v1/clientes')
        .set('X-Forwarded-For', '192.0.2.2, 192.0.2.20')
        .send({})
        .expect(429);
      validarContrato('ID01', bloqueado);
      await request(app.getHttpServer())
        .post('/api/v1/clientes')
        .set('X-Forwarded-For', '192.0.2.2, 192.0.2.21')
        .send({})
        .expect(403);
    } finally {
      await app.close();
    }
  });
  it('isola operação, ignora cabeçalho forjado e reabre na virada da janela', async () => {
    let agora = 0;
    const app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        origens: ['http://localhost:3000'],
      },
      relogio: { agora: () => agora, dataEmSaoPaulo: () => '1970-01-01' },
      banco: { verificar: async () => {} },
      modulos: [ModuloLimites],
    });
    try {
      await request(app.getHttpServer())
        .post('/api/v1/clientes')
        .set('X-Forwarded-For', '192.0.2.1')
        .send({})
        .expect(403);
      const bloqueado = await request(app.getHttpServer())
        .post('/api/v1/clientes')
        .set('X-Forwarded-For', '192.0.2.2')
        .send({})
        .expect(429);
      validarContrato('ID01', bloqueado);
      await request(app.getHttpServer())
        .post('/api/v1/sessao')
        .send({})
        .expect(403);
      agora = 999;
      await request(app.getHttpServer())
        .post('/api/v1/clientes')
        .send({})
        .expect(429);
      agora = 1000;
      await request(app.getHttpServer())
        .post('/api/v1/clientes')
        .send({})
        .expect(403);
    } finally {
      await app.close();
    }
  });
});
