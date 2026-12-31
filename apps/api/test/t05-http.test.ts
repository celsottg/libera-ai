import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { criarAplicacao } from '../src/app';
import { validarContrato } from './suporte/contrato';

const origem = 'http://localhost:3000';

describe('T05: contrato HTTP sem sessão', () => {
  let app: INestApplication;
  let cookie: string[];
  let csrf: string;

  beforeAll(async () => {
    app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        ...{ segredoIdentidade: 'segredo-identidade-ficticio-1234567890' },
        origens: [origem],
      },
      banco: { verificar: async () => {} },
    });
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    cookie = contexto.headers['set-cookie'] as unknown as string[];
    csrf = contexto.body.csrfToken;
  });

  afterAll(async () => {
    await app?.close();
  });

  it.each([
    ['ID01', '/clientes'],
    ['ID04', '/sessao'],
    ['ID09', '/recuperacao/tentativas'],
    ['ID11', '/recuperacao/redefinicoes'],
  ])(
    '%s recusa corpo vazio com erro de campo contratual',
    async (caso, rota) => {
      const resposta = await request(app.getHttpServer())
        .post(`/api/v1${rota}`)
        .set('Origin', origem)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrf)
        .send({})
        .expect(422);
      validarContrato(caso, resposta);
      expect(resposta.body.codigo).toBe('CAMPO_INVALIDO');
      expect(resposta.body.erros.length).toBeGreaterThan(0);
    },
  );

  it.each([
    ['nulo', 'null'],
    ['lista', '[]'],
    ['campos ausentes', '{}'],
    [
      'campo extra',
      '{"tentativa":"ficticia","resposta":"resposta","extra":true}',
    ],
    ['resposta vazia', '{"tentativa":"ficticia","resposta":""}'],
  ])(
    'ID10 com %s retorna tentativa inválida sem detalhes',
    async (_caso, corpo) => {
      const resposta = await request(app.getHttpServer())
        .post('/api/v1/recuperacao/validacoes')
        .set('Origin', origem)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrf)
        .set('Content-Type', 'application/json')
        .send(corpo)
        .expect(422);
      validarContrato('ID10', resposta);
      expect(resposta.body.codigo).toBe('TENTATIVA_INVALIDA');
      expect(resposta.body.erros).toBeUndefined();
    },
  );

  it.each([
    ['ID01', '/clientes'],
    ['ID04', '/sessao'],
    ['ID09', '/recuperacao/tentativas'],
    ['ID10', '/recuperacao/validacoes'],
    ['ID11', '/recuperacao/redefinicoes'],
  ])(
    '%s devolve 400 em JSON ilegível e 415 em conteúdo incompatível',
    async (caso, rota) => {
      const ilegivel = await request(app.getHttpServer())
        .post(`/api/v1${rota}`)
        .set('Origin', origem)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrf)
        .set('Content-Type', 'application/json')
        .send('{')
        .expect(400);
      validarContrato(caso, ilegivel);
      const tipo = await request(app.getHttpServer())
        .post(`/api/v1${rota}`)
        .set('Content-Type', 'text/plain')
        .send('ficticio')
        .expect(415);
      validarContrato(caso, tipo);
    },
  );

  it('ID05 exige sessão antes de validar CSRF e corpo', async () => {
    const resposta = await request(app.getHttpServer())
      .put('/api/v1/conta/pergunta')
      .send({})
      .expect(401);
    validarContrato('ID05', resposta);
    expect(resposta.body.codigo).toBe('SESSAO_INVALIDA');
  });

  it('AP2 exige sessão', async () => {
    const resposta = await request(app.getHttpServer())
      .get('/api/v1/analistas/ativos')
      .expect(401);
    validarContrato('AP2', resposta);
    expect(resposta.body.codigo).toBe('SESSAO_INVALIDA');
  });

  it('ID08 exige CSRF mesmo sem sessão', async () => {
    const resposta = await request(app.getHttpServer())
      .delete('/api/v1/sessao')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .expect(403);
    validarContrato('ID08', resposta);
    expect(resposta.body.codigo).toBe('CSRF_INVALIDO');
  });

  it('ID08 é idempotente para visitante com pré-sessão e CSRF válidos', async () => {
    for (let i = 0; i < 2; i++) {
      const resposta = await request(app.getHttpServer())
        .delete('/api/v1/sessao')
        .set('Origin', origem)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrf)
        .expect(204);
      validarContrato('ID08', resposta);
    }
  });

  it.each([
    ['ID01', '/clientes'],
    ['ID04', '/sessao'],
    ['ID09', '/recuperacao/tentativas'],
    ['ID10', '/recuperacao/validacoes'],
    ['ID11', '/recuperacao/redefinicoes'],
  ])('%s valida origem e CSRF antes de usar o corpo', async (caso, rota) => {
    const resposta = await request(app.getHttpServer())
      .post(`/api/v1${rota}`)
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'csrf-antigo-ficticio')
      .send({})
      .expect(403);
    validarContrato(caso, resposta);
    expect(resposta.body.codigo).toBe('CSRF_INVALIDO');
    expect(resposta.headers['set-cookie']).toBeUndefined();
  });

  it.each([
    ['JSON nulo', 'application/json', 'null'],
    ['JSON ilegível', 'application/json', '{'],
    ['outro conteúdo', 'text/plain', 'ignorado'],
  ])('ID08 ignora %s', async (_descricao, tipo, corpo) => {
    const resposta = await request(app.getHttpServer())
      .delete('/api/v1/sessao')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .set('Content-Type', tipo)
      .send(corpo)
      .expect(204);
    validarContrato('ID08', resposta);
  });
});
