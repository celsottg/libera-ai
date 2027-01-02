import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { criarAplicacao } from '../src/app';
import { RepositorioMemoria } from '../src/modules/identidade/application/repositorio-memoria.test-helper';
import { validarContrato } from './suporte/contrato';

const origem = 'http://localhost:3000';
const authId = '00000000-0000-4000-8000-000000000071';
const analistaAuthId = '00000000-0000-4000-8000-000000000073';
const versao = {
  id: '1',
  codigo: 'PESSOAL',
  nome: 'Crédito pessoal',
  versao: 1,
  taxaMensalBps: 100,
  vigenteDesde: new Date('2020-01-01T00:00:00Z'),
};

describe('T10 QA · contrato HTTP da análise', () => {
  let app: INestApplication;
  let cookie: string;
  let csrf: string;
  let analistaCookie: string;
  let analistaCsrf: string;
  const listarVersoes = jest.fn(async (): Promise<(typeof versao)[]> => [
    versao,
  ]);
  beforeAll(async () => {
    const repo = new RepositorioMemoria([
      {
        id: 1n,
        authId,
        nome: 'Cliente fictício',
        cpf: '52998224725',
        emailNormalizado: 'qa@example.test',
        perfil: 'CLIENTE',
        situacao: 'ATIVA',
        cadastroRef: '00000000-0000-4000-8000-000000000072',
        perguntaCodigo: 'PRIMEIRO_ANIMAL',
        respostaHash: 'hash-ficticio',
        criadoEm: Date.now(),
      },
      {
        id: 2n,
        authId: analistaAuthId,
        nome: 'Analista fictício',
        cpf: '16899535009',
        emailNormalizado: 'analista@example.test',
        perfil: 'ANALISTA',
        situacao: 'ATIVA',
        cadastroRef: '00000000-0000-4000-8000-000000000074',
        perguntaCodigo: 'PRIMEIRO_ANIMAL',
        respostaHash: 'hash-ficticio',
        criadoEm: Date.now(),
      },
    ]);
    app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        segredoIdentidade: 'segredo-identidade-ficticio-1234567890',
        origens: [origem],
      },
      banco: { verificar: async () => {} },
      identidade: {
        repositorio: repo,
        auth: {
          autenticarNoProvedor: async ({ email }: { email: string }) => ({
            tipo: 'sucesso',
            authId: email === 'analista@example.test' ? analistaAuthId : authId,
            tokens: {
              accessToken: 'acesso-ficticio',
              refreshToken: 'refresh-ficticio',
              expiraEm: Date.now() + 3600000,
            },
          }),
        },
      },
      credito: { catalogo: { listarVersoes } },
    } as Parameters<typeof criarAplicacao>[0]);
    const ctx = await request(app.getHttpServer()).get('/api/v1/contexto');
    const login = await request(app.getHttpServer())
      .post('/api/v1/sessao')
      .set('Origin', origem)
      .set('Cookie', ctx.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', ctx.body.csrfToken)
      .send({
        email: 'qa@example.test',
        senha: 'Senha ficticia protegida 1901!',
      })
      .expect(200);
    cookie = (login.headers['set-cookie'] as unknown as string[]).find((c) =>
      c.startsWith('sessao='),
    )!;
    csrf = login.body.csrfToken;
    const ctxAnalista = await request(app.getHttpServer()).get(
      '/api/v1/contexto',
    );
    const loginAnalista = await request(app.getHttpServer())
      .post('/api/v1/sessao')
      .set('Origin', origem)
      .set('Cookie', ctxAnalista.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', ctxAnalista.body.csrfToken)
      .send({
        email: 'analista@example.test',
        senha: 'Senha ficticia protegida 1901!',
      })
      .expect(200);
    analistaCookie = (
      loginAnalista.headers['set-cookie'] as unknown as string[]
    ).find((c) => c.startsWith('sessao='))!;
    analistaCsrf = loginAnalista.body.csrfToken;
  });
  afterAll(async () => app?.close());
  const operacoes = [
    ['S07', 'post', 'analise/inicio'],
    ['S08', 'post', 'analise/pausas'],
    ['S09', 'post', 'analise/retomadas'],
    ['S10', 'put', 'risco'],
    ['S11', 'post', 'conferencias-renda'],
  ] as const;

  it.each(operacoes)(
    '%s exige sessão antes do corpo',
    async (caso, metodo, rota) => {
      const r = await request(app.getHttpServer())
        [metodo](`/api/v1/solicitacoes/1/${rota}`)
        .send({})
        .expect(401);
      validarContrato(caso, r);
      expect(r.body.codigo).toBe('SESSAO_INVALIDA');
      expect(r.headers['cache-control']).toContain('no-store');
    },
  );

  it.each(operacoes)(
    '%s valida CSRF antes do perfil e do corpo',
    async (caso, metodo, rota) => {
      const r = await request(app.getHttpServer())
        [metodo](`/api/v1/solicitacoes/1/${rota}`)
        .set('Origin', origem)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', 'invalido')
        .send({})
        .expect(403);
      validarContrato(caso, r);
      expect(r.body.codigo).toBe('CSRF_INVALIDO');
      expect(r.headers['cache-control']).toContain('no-store');
    },
  );

  it.each(operacoes)(
    '%s nega cliente antes do corpo',
    async (caso, metodo, rota) => {
      const r = await request(app.getHttpServer())
        [metodo](`/api/v1/solicitacoes/1/${rota}`)
        .set('Origin', origem)
        .set('Cookie', cookie)
        .set('X-CSRF-Token', csrf)
        .send({})
        .expect(403);
      validarContrato(caso, r);
      expect(r.body.codigo).toBe('ACESSO_NEGADO');
      expect(r.headers['cache-control']).toContain('no-store');
    },
  );

  it.each(operacoes)(
    '%s rejeita CSRF inválido do analista',
    async (caso, metodo, rota) => {
      const r = await request(app.getHttpServer())
        [metodo](`/api/v1/solicitacoes/1/${rota}`)
        .set('Origin', origem)
        .set('Cookie', analistaCookie)
        .set('X-CSRF-Token', `${analistaCsrf}invalido`)
        .send({})
        .expect(403);
      validarContrato(caso, r);
      expect(r.body.codigo).toBe('CSRF_INVALIDO');
    },
  );
  it.each(operacoes)(
    '%s rejeita JSON malformado e mídia indevida',
    async (caso, metodo, rota) => {
      const iniciar = () =>
        request(app.getHttpServer())
          [metodo](`/api/v1/solicitacoes/999999999/${rota}`)
          .set('Origin', origem)
          .set('Cookie', analistaCookie)
          .set('X-CSRF-Token', analistaCsrf);
      const json = await iniciar()
        .set('Content-Type', 'application/json')
        .send('{')
        .expect(400);
      validarContrato(caso, json);
      expect(json.body.codigo).toBe('REQUISICAO_INVALIDA');
      expect(json.headers['cache-control']).toContain('no-store');
      const texto = await iniciar()
        .set('Content-Type', 'text/plain')
        .send('texto')
        .expect(415);
      validarContrato(caso, texto);
      expect(texto.body.codigo).toBe('TIPO_NAO_ACEITO');
      expect(texto.headers['cache-control']).toContain('no-store');
    },
  );
});
