import { parse } from 'yaml';
import * as vm from 'node:vm';
import {
  Body,
  Controller,
  Get,
  Module,
  Param,
  Post,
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

@Controller('exemplo')
@PoliticaRota({ acesso: 'contexto' })
class ExemploController {
  @Get() obter() {
    return { ok: true };
  }
  @Post() escrever(@Body() corpo: unknown) {
    return corpo;
  }
  @Get('id/:id') id(@Param('id') id: string) {
    return { id: validarIdCaminho(id) };
  }
  @Get('pagina') pagina(@Query('pagina') pagina: string) {
    return { pagina: validarPagina(pagina) };
  }
  @Post('normalizar') normalizar(
    @Body() corpo: { texto: string; email: string },
  ) {
    return {
      texto: validarCampoNormalizado(
        corpo.texto,
        { passos: ['NFC'], schema: { type: 'string', maxLength: 1000 } },
        'texto',
      ),
      email: validarCampoNormalizado(
        corpo.email,
        {
          passos: ['APARAR', 'MINUSCULAS'],
          schema: { type: 'string', format: 'email' },
        },
        'email',
      ),
    };
  }
  @Get('limitada')
  @PoliticaRota({ operacao: 'teste', limite: { maximo: 1, janelaMs: 60000 } })
  limitada() {
    return { ok: true };
  }
}
@Module({ controllers: [ExemploController] })
class ModuloTeste {}

describe('T03 HTTP', () => {
  let app: INestApplication;
  beforeAll(async () => {
    app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        segredoIdentidade: 'segredo-identidade-ficticio-somente-teste-12345',
        origens: ['http://localhost:3000'],
        docsLocal: true,
      },
      banco: { verificar: async () => {} },
      modulos: [ModuloTeste],
    });
  });
  afterAll(async () => {
    await app.close();
  });
  it('AP1 devolve contexto anônimo conforme contrato', async () => {
    const r = await request(app.getHttpServer())
      .get('/api/v1/contexto')
      .expect(200);
    expect(r.body.usuario).toBeNull();
    expect(r.body.csrfToken).toBeTruthy();
    expect(r.body.perguntas).toHaveLength(3);
    validarContrato('AP1', r);
  });
  it('GET não exige CSRF', async () => {
    await request(app.getHttpServer()).get('/api/v1/exemplo').expect(200);
  });
  it('POST sem token é 403', async () => {
    await request(app.getHttpServer())
      .post('/api/v1/exemplo')
      .set('Origin', 'http://localhost:3000')
      .send({})
      .expect(403)
      .expect(({ body }) => expect(body.codigo).toBe('CSRF_INVALIDO'));
  });
  it('JSON malformado é 400 com contexto válido', async () => {
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    await request(app.getHttpServer())
      .post('/api/v1/exemplo')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', contexto.body.csrfToken)
      .set('Content-Type', 'application/json')
      .send('{')
      .expect(400)
      .expect(({ body }) => expect(body.codigo).toBe('REQUISICAO_INVALIDA'));
  });
  it.each(['abc', '0', '01', '1234567890123456789'])(
    'ID inválido %s é 404',
    async (id) => {
      await request(app.getHttpServer())
        .get(`/api/v1/exemplo/id/${id}`)
        .expect(404)
        .expect(({ body }) => expect(body.codigo).toBe('NAO_ENCONTRADO'));
    },
  );
  it('ID de 18 dígitos é aceito', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/exemplo/id/123456789012345678')
      .expect(200);
  });
  it('pagina=0 é 422', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/exemplo/pagina?pagina=0')
      .expect(422)
      .expect(({ body }) => expect(body.codigo).toBe('CAMPO_INVALIDO'));
  });
  it('OP1 verifica banco e obedece contrato', async () => {
    const r = await request(app.getHttpServer()).get('/api/saude').expect(200);
    validarContrato('OP1', r);
  });
  it('limitador devolve 429 e Retry-After', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/exemplo/limitada')
      .expect(200);
    const r = await request(app.getHttpServer())
      .get('/api/v1/exemplo/limitada')
      .expect(429);
    expect(r.headers['retry-after']).toBeTruthy();
  });
  it('conta pontos de código após NFC no limite de texto', async () => {
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    const enviar = (texto: string) =>
      request(app.getHttpServer())
        .post('/api/v1/exemplo/normalizar')
        .set('Origin', 'http://localhost:3000')
        .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
        .set('X-CSRF-Token', contexto.body.csrfToken)
        .send({ texto, email: 'teste@example.com' });
    await enviar('😀'.repeat(1000)).expect(201);
    await enviar('e\u0301'.repeat(1001)).expect(422);
    await enviar('😀'.repeat(1001)).expect(422);
  });
  it('normaliza NFC e e-mail antes da validação', async () => {
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    const r = await request(app.getHttpServer())
      .post('/api/v1/exemplo/normalizar')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', contexto.body.csrfToken)
      .send({ texto: 'e\u0301'.repeat(1000), email: 'TESTE@example.com ' })
      .expect(201);
    expect(r.body.texto).toBe('é'.repeat(1000));
    expect(r.body.email).toBe('teste@example.com');
  });
});

describe('documentação OP2 a OP4', () => {
  it('fecha HTML, JSON, YAML e recursos auxiliares sem modo local', async () => {
    const app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        segredoIdentidade: 'segredo-identidade-ficticio-somente-teste-12345',
        origens: ['http://localhost:3000'],
      },
      banco: { verificar: async () => {} },
    });
    try {
      for (const caminho of [
        '/api/docs',
        '/api/docs/openapi.json',
        '/api/docs/openapi.yaml',
        '/api/docs/swagger-ui.css',
      ]) {
        const r = await request(app.getHttpServer()).get(caminho).expect(401);
        expect(r.body.codigo).toBe('SESSAO_INVALIDA');
        expect(r.headers['cache-control']).toBe('no-store');
      }
    } finally {
      await app.close();
    }
  });
  it('serve JSON e YAML equivalentes com 44 operações no modo local', async () => {
    const app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        segredoIdentidade: 'segredo-identidade-ficticio-somente-teste-12345',
        origens: ['http://localhost:3000'],
        docsLocal: true,
      },
      banco: { verificar: async () => {} },
    });
    try {
      const html = await request(app.getHttpServer())
        .get('/api/docs')
        .expect(200);
      validarContrato('OP2', html);
      const json = await request(app.getHttpServer())
        .get('/api/docs/openapi.json')
        .expect(200);
      validarContrato('OP3', json);
      const yaml = await request(app.getHttpServer())
        .get('/api/docs/openapi.yaml')
        .expect(200);
      validarContrato('OP4', yaml);
      expect(parse(yaml.text)).toEqual(json.body);
      const operacoes = Object.values(
        json.body.paths as Record<string, Record<string, unknown>>,
      ).reduce(
        (total, caminho) =>
          total +
          Object.keys(caminho).filter((metodo) =>
            [
              'get',
              'post',
              'put',
              'delete',
              'patch',
              'options',
              'head',
              'trace',
            ].includes(metodo),
          ).length,
        0,
      );
      expect(operacoes).toBe(44);
    } finally {
      await app.close();
    }
  });
});

describe('interceptador do Swagger', () => {
  it('obtém AP1 antes de cada escrita e não repete após 403', async () => {
    const app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        segredoIdentidade: 'segredo-identidade-ficticio-somente-teste-12345',
        origens: ['http://localhost:3000'],
        docsLocal: true,
      },
      banco: { verificar: async () => {} },
    });
    try {
      const script = await request(app.getHttpServer())
        .get('/api/docs/swagger-initializer.js')
        .expect(200);
      // A interface é fornecida pelo script da documentação, executado em VM.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let opcoes: any;
      const fetchContexto = jest.fn(async () => ({
        ok: true,
        json: async () => ({ csrfToken: 'token-ficticio' }),
      }));
      const window = {
        location: { origin: 'http://localhost:3000' },
        onload: undefined as undefined | (() => void),
      };
      vm.runInNewContext(script.text, {
        window,
        SwaggerUIBundle: Object.assign(
          (x: unknown) => {
            opcoes = x;
          },
          { presets: { apis: {} }, plugins: { DownloadUrl: {} } },
        ),
        SwaggerUIStandalonePreset: {},
        URL,
        fetch: fetchContexto,
      });
      window.onload?.();
      expect(opcoes.validatorUrl).toBeNull();
      for (const method of ['POST', 'PUT', 'DELETE']) {
        const req = {
          method,
          url: '/api/v1/exemplo',
          headers: {} as Record<string, string>,
        };
        const resultado = await opcoes.requestInterceptor(req);
        expect(resultado.headers['X-CSRF-Token']).toBe('token-ficticio');
      }
      expect(fetchContexto).toHaveBeenCalledTimes(3);
      expect(fetchContexto).toHaveBeenCalledWith('/api/v1/contexto', {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (opcoes.responseInterceptor)
        await opcoes.responseInterceptor({ status: 403 });
      expect(fetchContexto).toHaveBeenCalledTimes(3);
    } finally {
      await app.close();
    }
  });
});

describe('prontidão com falha e recuperação do banco', () => {
  it('responde 200, 503 genérico e 200 sem reiniciar a API', async () => {
    let disponivel = true;
    const app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        segredoIdentidade: 'segredo-identidade-ficticio-somente-teste-12345',
        origens: ['http://localhost:3000'],
      },
      banco: {
        verificar: async () => {
          if (!disponivel) throw new Error('detalhe-interno-ficticio');
        },
      },
    });
    try {
      const antes = await request(app.getHttpServer())
        .get('/api/saude')
        .expect(200);
      validarContrato('OP1', antes);
      disponivel = false;
      const falha = await request(app.getHttpServer())
        .get('/api/saude')
        .expect(503);
      validarContrato('OP1', falha);
      expect(falha.body.codigo).toBe('SERVICO_INDISPONIVEL');
      expect(JSON.stringify(falha.body)).not.toContain(
        'detalhe-interno-ficticio',
      );
      disponivel = true;
      const depois = await request(app.getHttpServer())
        .get('/api/saude')
        .expect(200);
      validarContrato('OP1', depois);
    } finally {
      await app.close();
    }
  });
});
