import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { startPostgres } from '../support/postgres.mjs';

const apiRequire = createRequire(resolve('apps/api/package.json'));
process.env.TS_NODE_PROJECT = resolve('apps/api/tsconfig.json');
apiRequire('ts-node/register');
const request = apiRequire('supertest');
const { criarAplicacao } = apiRequire('./src/app.ts');
const { RepositorioMemoria } = apiRequire(
  './src/modules/identidade/application/repositorio-memoria.test-helper.ts',
);
const origem = 'http://localhost:3000';
const authId = '00000000-0000-4000-8000-000000000071';
let container, admin, app, cookie, csrf;
let instante = Date.parse('2026-01-01T00:00:00.000Z');

before(async () => {
  container = await startPostgres();
  execFileSync('pnpm', ['db:migrate'], {
    env: { ...process.env, MIGRATION_DATABASE_URL: container.migrationUrl },
    stdio: 'pipe',
  });
  admin = new pg.Client({ connectionString: container.adminUrl });
  await admin.connect();
  await admin.query(`INSERT INTO app.modalidade_versao (codigo,nome,versao,taxa_mensal_bps,vigente_desde) VALUES
    ('PESSOAL','Crédito pessoal',2,200,'2026-01-01T00:00:00Z'),
    ('OUTRO','Desconhecido',1,100,'2020-01-01T00:00:00Z'),
    ('PESSOAL','Crédito pessoal',1,100,'2020-01-01T00:00:00Z')`);
  const repositorio = new RepositorioMemoria([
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
      criadoEm: instante,
    },
  ]);
  app = await criarAplicacao({
    configuracao: {
      segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
      segredoIdentidade: 'segredo-identidade-ficticio-1234567890',
      origens: [origem],
      bancoIdentidadeUrl: container.apiUrl,
    },
    banco: { verificar: async () => {} },
    relogio: { agora: () => instante, dataEmSaoPaulo: () => '2026-01-01' },
    identidade: {
      repositorio,
      auth: {
        autenticarNoProvedor: async () => ({
          tipo: 'sucesso',
          authId,
          tokens: {
            accessToken: 'acesso-ficticio',
            refreshToken: 'refresh-ficticio',
            expiraEm: instante + 3600000,
          },
        }),
      },
    },
  });
  const ctx = await request(app.getHttpServer()).get('/api/v1/contexto');
  const login = await request(app.getHttpServer())
    .post('/api/v1/sessao')
    .set('Origin', origem)
    .set('Cookie', ctx.headers['set-cookie'])
    .set('X-CSRF-Token', ctx.body.csrfToken)
    .send({ email: 'qa@example.test', senha: 'Senha ficticia protegida 1901!' })
    .expect(200);
  cookie = login.headers['set-cookie'].find((c) => c.startsWith('sessao='));
  csrf = login.body.csrfToken;
});
after(async () => {
  await app?.close();
  await admin?.end();
  await container?.stop();
});

const listar = () =>
  request(app.getHttpServer()).get('/api/v1/modalidades').set('Cookie', cookie);
const simular = () =>
  request(app.getHttpServer())
    .post('/api/v1/simulacoes')
    .set('Cookie', cookie)
    .set('Origin', origem)
    .set('X-CSRF-Token', csrf)
    .send({
      modalidade: 'PESSOAL',
      valorCentavos: 3000000,
      parcelas: 24,
      finalidade: 'Reforma fictícia',
    });

test('vigência exata e código desconhecido na tabela', async () => {
  instante = Date.parse('2025-12-31T23:59:59.999Z');
  const antes = await listar().expect(200);
  assert.deepEqual(
    antes.body.itens.map((item) => [item.modalidade, item.versaoModalidade]),
    [['PESSOAL', 1]],
  );
  instante++;
  const exato = await listar().expect(200);
  assert.deepEqual(
    exato.body.itens.map((item) => [item.modalidade, item.versaoModalidade]),
    [['PESSOAL', 2]],
  );
  assert.equal((await simular().expect(200)).body.versaoModalidade, 2);
});

test('tabela inacessível resulta em 503 com identidade funcionando', async () => {
  await admin.query('REVOKE SELECT ON app.modalidade_versao FROM libera_api');
  try {
    for (const resposta of [
      await listar().expect(503),
      await simular().expect(503),
    ]) {
      assert.equal(resposta.body.codigo, 'SERVICO_INDISPONIVEL');
      assert.ok(!JSON.stringify(resposta.body).includes('permission denied'));
    }
  } finally {
    await admin.query('GRANT SELECT ON app.modalidade_versao TO libera_api');
  }
});

test('banco realmente desligado retorna 503 em CR01 e CR02', async () => {
  await admin.end();
  admin = undefined;
  await container.stop();
  container = undefined;
  for (const resposta of [
    await listar().expect(503),
    await simular().expect(503),
  ]) {
    assert.equal(resposta.body.codigo, 'SERVICO_INDISPONIVEL');
  }
});
