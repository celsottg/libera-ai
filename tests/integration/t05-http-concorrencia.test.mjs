import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { startPostgres } from '../support/postgres.mjs';

const apiRequire = createRequire(resolve('apps/api/package.json'));
process.env.TS_NODE_PROJECT = resolve('apps/api/tsconfig.json');
apiRequire('ts-node/register');
apiRequire('reflect-metadata');
const request = apiRequire('supertest');
const { hash } = apiRequire('@node-rs/argon2');
const { criarAplicacao } = apiRequire('./src/app.ts');
const { criarPrisma } = apiRequire('./src/modules/identidade/infra/prisma.ts');
const { RepositorioPrisma } = apiRequire(
  './src/modules/identidade/infra/repositorio-prisma.ts',
);
const origem = 'http://localhost:3000';
const senhaAntiga = 'Senha ficticia inicial 2020!';
const senhaNova = 'Senha ficticia trocada 2021!';
const resposta = 'planeta de papel';
let container, admin, prisma, app, repo;
const identidades = new Map();
let duranteTroca, duranteRenovacao;
const revogacoes = [];
const criacoes = [];
const trocas = [];

before(async () => {
  container = await startPostgres();
  execFileSync('pnpm', ['db:migrate'], {
    env: { ...process.env, MIGRATION_DATABASE_URL: container.migrationUrl },
    stdio: 'pipe',
  });
  admin = new pg.Client({ connectionString: container.adminUrl });
  await admin.connect();
  prisma = criarPrisma(container.apiUrl);
  repo = new RepositorioPrisma(prisma);
  const auth = {
    criarIdentidade: async ({ email, senha, cadastroRef }) => {
      criacoes.push(email);
      const authId = randomUUID();
      await admin.query('INSERT INTO auth.users(id) VALUES ($1)', [authId]);
      identidades.set(email, { authId, senha });
      return { tipo: 'sucesso', authId, cadastroRef };
    },
    autenticarNoProvedor: async ({ email, senha }) => {
      const conta = identidades.get(email);
      if (!conta || conta.senha !== senha) return { tipo: 'recusa' };
      return {
        tipo: 'sucesso',
        authId: conta.authId,
        tokens: {
          accessToken: `acesso-${randomUUID()}`,
          refreshToken: `refresh-${conta.authId}`,
          expiraEm: conta.expiraEm ?? Date.now() + 3600000,
        },
      };
    },
    alterarSenhaNoProvedor: async (id, senha) => {
      trocas.push(id);
      if (duranteTroca) {
        duranteTroca.iniciou();
        await duranteTroca.espera;
      }
      const conta = [...identidades.values()].find(
        (item) => item.authId === id,
      );
      conta.senha = senha;
      return { tipo: 'sucesso' };
    },
    renovarNoProvedor: async (refresh) => {
      const id = refresh.slice('refresh-'.length);
      if (duranteRenovacao) {
        duranteRenovacao.chamadas++;
        duranteRenovacao.iniciou();
        await duranteRenovacao.espera;
      }
      return {
        tipo: 'sucesso',
        authId: id,
        tokens: {
          accessToken: `renovado-${id}`,
          refreshToken: `refresh-${id}`,
          expiraEm: Date.now() + 3600000,
        },
      };
    },
    revogarNoProvedor: async (token) => {
      revogacoes.push(token);
      return { tipo: 'sucesso' };
    },
  };
  app = await criarAplicacao({
    configuracao: {
      segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
      segredoIdentidade: 'segredo-identidade-ficticio-1234567890',
      origens: [origem],
    },
    banco: { verificar: async () => {} },
    identidade: { repositorio: repo, auth },
  });
});
after(async () => {
  await app?.close();
  await prisma?.$disconnect();
  await admin?.end();
  await container?.stop();
});

async function criarConta(cpf, email) {
  const authId = randomUUID();
  identidades.set(email, { authId, senha: senhaAntiga });
  await admin.query('INSERT INTO auth.users(id) VALUES ($1)', [authId]);
  const r = await admin.query(
    `INSERT INTO app.usuario
    (nome,cpf,email_normalizado,perfil,situacao,auth_id,cadastro_ref,pergunta_codigo,resposta_hash,criado_em)
    VALUES ('Pessoa fictícia',$1,$2,'CLIENTE','ATIVA',$3,$4,'PRIMEIRO_ANIMAL',$5,now()) RETURNING id`,
    [cpf, email, authId, randomUUID(), await hash(resposta)],
  );
  return r.rows[0].id;
}
async function visitante() {
  const r = await request(app.getHttpServer())
    .get('/api/v1/contexto')
    .expect(200);
  return { cookie: r.headers['set-cookie'], csrf: r.body.csrfToken };
}
function enviar(v, rota, corpo) {
  return request(app.getHttpServer())
    .post(`/api/v1/${rota}`)
    .set('Origin', origem)
    .set('Cookie', v.cookie)
    .set('X-CSRF-Token', v.csrf)
    .send(corpo)
    .timeout({ deadline: 10000 });
}
async function autorizar(v, email) {
  const desafio = await enviar(v, 'recuperacao/tentativas', { email }).expect(
    200,
  );
  const validacao = await enviar(v, 'recuperacao/validacoes', {
    tentativa: desafio.body.tentativa,
    resposta,
  }).expect(200);
  return {
    tentativa: desafio.body.tentativa,
    autorizacao: validacao.body.autorizacao,
  };
}

test('duas respostas corretas disputam a mesma tentativa no PostgreSQL', async () => {
  const id = await criarConta('52998224725', 'duas-respostas@example.test');
  const v = await visitante();
  const desafio = await enviar(v, 'recuperacao/tentativas', {
    email: 'duas-respostas@example.test',
  }).expect(200);
  const resultados = await Promise.all(
    Array.from({ length: 2 }, () =>
      enviar(v, 'recuperacao/validacoes', {
        tentativa: desafio.body.tentativa,
        resposta,
      }),
    ),
  );
  assert.deepEqual(resultados.map((r) => r.status).sort(), [200, 422]);
  assert.equal(
    (
      await admin.query(
        'SELECT count(*)::int AS n FROM app.autorizacao_recuperacao WHERE usuario_id=$1',
        [id],
      )
    ).rows[0].n,
    1,
  );
});

test('duas requisições consomem autorização uma vez e revogam sessão local', async () => {
  const email = 'duas-trocas@example.test';
  const id = await criarConta('16899535009', email);
  const v = await visitante();
  const credenciais = await autorizar(v, email);
  const outraAba = await visitante();
  const login = await enviar(outraAba, 'sessao', {
    email,
    senha: senhaAntiga,
  }).expect(200);
  const cookie = login.headers['set-cookie'].find((c) =>
    c.startsWith('sessao='),
  );
  const corpo = {
    ...credenciais,
    novaSenha: senhaNova,
    confirmacaoSenha: senhaNova,
  };
  const resultados = await Promise.all([
    enviar(v, 'recuperacao/redefinicoes', corpo),
    enviar(v, 'recuperacao/redefinicoes', corpo),
  ]);
  assert.deepEqual(resultados.map((r) => r.status).sort(), [204, 422]);
  assert.equal(
    (
      await admin.query(
        'SELECT count(*)::int AS n FROM app.sessao WHERE usuario_id=$1 AND revogada_em IS NULL',
        [id],
      )
    ).rows[0].n,
    0,
  );
  const contexto = await request(app.getHttpServer())
    .get('/api/v1/contexto')
    .set('Cookie', cookie)
    .expect(200);
  assert.equal(contexto.body.usuario, null);
});

test('login com senha antiga durante redefinição não deixa sessão ativa', async () => {
  const email = 'login-troca@example.test';
  const id = await criarConta('11144477735', email);
  const v = await visitante();
  const credenciais = await autorizar(v, email);
  const outraAba = await visitante();
  let iniciou, liberar;
  const iniciada = new Promise((resolve) => {
    iniciou = resolve;
  });
  const espera = new Promise((resolve) => {
    liberar = resolve;
  });
  duranteTroca = { iniciou, espera };
  try {
    const troca = enviar(v, 'recuperacao/redefinicoes', {
      ...credenciais,
      novaSenha: senhaNova,
      confirmacaoSenha: senhaNova,
    }).then((r) => r);
    await iniciada;
    const login = enviar(outraAba, 'sessao', {
      email,
      senha: senhaAntiga,
    }).then((r) => r);
    const adiantou = await Promise.race([
      login.then(() => true),
      new Promise((resolve) => setTimeout(() => resolve(false), 100)),
    ]);
    assert.equal(adiantou, false, 'login aguarda a troca externa em andamento');
    liberar();
    assert.equal((await troca).status, 204);
    assert.equal((await login).status, 401);
    assert.equal(
      (
        await admin.query(
          'SELECT count(*)::int AS n FROM app.sessao WHERE usuario_id=$1 AND revogada_em IS NULL',
          [id],
        )
      ).rows[0].n,
      0,
    );
  } finally {
    liberar();
    duranteTroca = undefined;
  }
});

test('duas consultas simultâneas da mesma sessão compartilham uma renovação', async () => {
  const email = 'renovar-duas@example.test';
  await criarConta('39053344705', email);
  identidades.get(email).expiraEm = Date.now() + 1000;
  const v = await visitante();
  const login = await enviar(v, 'sessao', { email, senha: senhaAntiga }).expect(
    200,
  );
  const cookie = login.headers['set-cookie'].find((c) =>
    c.startsWith('sessao='),
  );
  let iniciou, liberar;
  const iniciada = new Promise((resolve) => {
    iniciou = resolve;
  });
  const espera = new Promise((resolve) => {
    liberar = resolve;
  });
  duranteRenovacao = { iniciou, espera, chamadas: 0 };
  const prazo = setTimeout(liberar, 1500);
  try {
    const primeira = request(app.getHttpServer())
      .get('/api/v1/contexto')
      .set('Cookie', cookie)
      .then((r) => r);
    await iniciada;
    const segunda = request(app.getHttpServer())
      .get('/api/v1/contexto')
      .set('Cookie', cookie)
      .then((r) => r);
    const adiantou = await Promise.race([
      segunda.then(() => true),
      new Promise((resolve) => setTimeout(() => resolve(false), 100)),
    ]);
    assert.equal(adiantou, false);
    liberar();
    const resultados = await Promise.all([primeira, segunda]);
    assert.deepEqual(
      resultados.map((r) => r.status),
      [200, 200],
    );
    assert.ok(
      resultados.every((r) => r.body.usuario?.nome === 'Pessoa fictícia'),
    );
    assert.equal(duranteRenovacao.chamadas, 1);
  } finally {
    clearTimeout(prazo);
    liberar();
    duranteRenovacao = undefined;
  }
});

test('saída durante renovação no PostgreSQL prevalece e revoga token tardio', async () => {
  const email = 'renovar-sair@example.test';
  const id = await criarConta('12345678909', email);
  const conta = identidades.get(email);
  conta.expiraEm = Date.now() + 1000;
  const v = await visitante();
  const login = await enviar(v, 'sessao', { email, senha: senhaAntiga }).expect(
    200,
  );
  const cookie = login.headers['set-cookie'].find((c) =>
    c.startsWith('sessao='),
  );
  let iniciou, liberar, revogouLocal;
  const iniciada = new Promise((resolve) => {
    iniciou = resolve;
  });
  const espera = new Promise((resolve) => {
    liberar = resolve;
  });
  const saiuLocalmente = new Promise((resolve) => {
    revogouLocal = resolve;
  });
  duranteRenovacao = { iniciou, espera, chamadas: 0 };
  const original = repo.revogarSessao.bind(repo);
  repo.revogarSessao = async (...args) => {
    const r = await original(...args);
    revogouLocal();
    return r;
  };
  const prazo = setTimeout(liberar, 1500);
  try {
    const consulta = request(app.getHttpServer())
      .get('/api/v1/contexto')
      .set('Cookie', cookie)
      .then((r) => r);
    await iniciada;
    const saida = request(app.getHttpServer())
      .delete('/api/v1/sessao')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', login.body.csrfToken)
      .then((r) => r);
    await saiuLocalmente;
    liberar();
    assert.equal((await saida).status, 204);
    await consulta;
    assert.equal(duranteRenovacao.chamadas, 1);
    assert.ok(revogacoes.includes(`renovado-${conta.authId}`));
    assert.equal(
      (
        await admin.query(
          'SELECT count(*)::int AS n FROM app.sessao WHERE usuario_id=$1 AND revogada_em IS NULL',
          [id],
        )
      ).rows[0].n,
      0,
    );
    const contexto = await request(app.getHttpServer())
      .get('/api/v1/contexto')
      .set('Cookie', cookie)
      .expect(200);
    assert.equal(contexto.body.usuario, null);
  } finally {
    clearTimeout(prazo);
    liberar();
    repo.revogarSessao = original;
    duranteRenovacao = undefined;
  }
});

for (const [campo, a, b] of [
  [
    'CPF',
    ['10120230364', 'cadastro-cpf-a@example.test'],
    ['10120230364', 'cadastro-cpf-b@example.test'],
  ],
  [
    'e-mail',
    ['20430540663', 'cadastro-email@example.test'],
    ['30740850962', 'cadastro-email@example.test'],
  ],
]) {
  test(`cadastros concorrentes disputam ${campo} e somente um alcança o Auth`, async () => {
    const v = await visitante();
    const corpo = ([cpf, email]) => ({
      nome: 'Pessoa fictícia',
      cpf,
      email,
      senha: senhaAntiga,
      pergunta: 'PRIMEIRO_ANIMAL',
      resposta,
    });
    const antes = criacoes.length;
    const resultados = await Promise.all([
      enviar(v, 'clientes', corpo(a)),
      enviar(v, 'clientes', corpo(b)),
    ]);
    assert.deepEqual(resultados.map((r) => r.status).sort(), [201, 409]);
    const recusada = resultados.find((r) => r.status === 409);
    assert.equal(recusada.body.codigo, 'CADASTRO_INDISPONIVEL');
    assert.equal(criacoes.length - antes, 1);
    const contas = await admin.query(
      'SELECT count(*)::int AS n FROM app.usuario WHERE cpf=$1 OR email_normalizado=$2 OR cpf=$3 OR email_normalizado=$4',
      [a[0], a[1], b[0], b[1]],
    );
    assert.equal(contas.rows[0].n, 1);
  });
}

test('duas autorizações da mesma conta disputam uma única troca no Auth', async () => {
  const email = 'duas-autorizacoes@example.test';
  const id = await criarConta('40850961092', email);
  const v = await visitante();
  const primeira = await autorizar(v, email);
  const segunda = await autorizar(v, email);
  const corpo = (credenciais) => ({
    ...credenciais,
    novaSenha: senhaNova,
    confirmacaoSenha: senhaNova,
  });
  const antes = trocas.length;
  const resultados = await Promise.all([
    enviar(v, 'recuperacao/redefinicoes', corpo(primeira)),
    enviar(v, 'recuperacao/redefinicoes', corpo(segunda)),
  ]);
  assert.deepEqual(resultados.map((r) => r.status).sort(), [204, 422]);
  assert.equal(trocas.length - antes, 1);
  const estado = await admin.query(
    `SELECT count(*) FILTER (WHERE consumida_em IS NOT NULL)::int AS consumidas,
    count(*) FILTER (WHERE invalidada_em IS NOT NULL)::int AS invalidadas
    FROM app.autorizacao_recuperacao WHERE usuario_id=$1`,
    [id],
  );
  assert.deepEqual(estado.rows[0], { consumidas: 1, invalidadas: 1 });
});
