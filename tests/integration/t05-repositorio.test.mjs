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
const { criarPrisma } = apiRequire('./src/modules/identidade/infra/prisma.ts');
const { RepositorioPrisma } = apiRequire(
  './src/modules/identidade/infra/repositorio-prisma.ts',
);
let container, admin, prisma1, prisma2, repo1, repo2, cliente, analista;
const agora = Date.now();
const authId = '00000000-0000-4000-8000-000000000051';

before(async () => {
  container = await startPostgres();
  execFileSync('pnpm', ['db:migrate'], {
    env: { ...process.env, MIGRATION_DATABASE_URL: container.migrationUrl },
    stdio: 'pipe',
  });
  admin = new pg.Client({ connectionString: container.adminUrl });
  await admin.connect();
  await admin.query('INSERT INTO auth.users(id) VALUES ($1),($2)', [
    authId,
    '00000000-0000-4000-8000-000000000052',
  ]);
  const usuarios = await admin.query(
    `INSERT INTO app.usuario
    (nome,cpf,email_normalizado,perfil,situacao,auth_id,cadastro_ref,pergunta_codigo,resposta_hash,criado_em)
    VALUES ('Cliente fictício','52998224725','repo-cliente@example.test','CLIENTE','ATIVA',$1,'00000000-0000-4000-8000-000000000053','PRIMEIRO_ANIMAL','hash-ficticio',now()),
    ('Analista fictício','16899535009','repo-analista@example.test','ANALISTA','ATIVA',$2,'00000000-0000-4000-8000-000000000054',NULL,NULL,now()) RETURNING id,perfil`,
    [authId, '00000000-0000-4000-8000-000000000052'],
  );
  cliente = BigInt(usuarios.rows.find((u) => u.perfil === 'CLIENTE').id);
  analista = BigInt(usuarios.rows.find((u) => u.perfil === 'ANALISTA').id);
  prisma1 = criarPrisma(container.apiUrl);
  prisma2 = criarPrisma(container.apiUrl);
  repo1 = new RepositorioPrisma(prisma1);
  repo2 = new RepositorioPrisma(prisma2);
});
after(async () => {
  await Promise.all([
    prisma1?.$disconnect(),
    prisma2?.$disconnect(),
    admin?.end(),
  ]);
  await container?.stop();
});

test('duas configurações simultâneas da pergunta têm um único vencedor', async () => {
  const resultados = await Promise.all([
    repo1.definirPrimeiraPergunta(analista, 'PRIMEIRO_ANIMAL', 'hash-primeiro'),
    repo2.definirPrimeiraPergunta(analista, 'FILME_FAVORITO', 'hash-segundo'),
  ]);
  assert.deepEqual(resultados.sort(), [false, true]);
  const registro = (
    await admin.query(
      'SELECT pergunta_codigo,resposta_hash FROM app.usuario WHERE id=$1',
      [String(analista)],
    )
  ).rows[0];
  assert.ok(
    (registro.pergunta_codigo === 'PRIMEIRO_ANIMAL' &&
      registro.resposta_hash === 'hash-primeiro') ||
      (registro.pergunta_codigo === 'FILME_FAVORITO' &&
        registro.resposta_hash === 'hash-segundo'),
  );
});

test('uma tentativa concorrente emite apenas uma autorização e ela é consumida uma vez', async () => {
  const tentativaId = '00000000-0000-4000-8000-000000000055';
  const registro = {
    usuarioId: cliente,
    tentativaId,
    tokenHash: 'hash-autorizacao-um',
    emitidaEm: agora,
    expiraEm: agora + 300000,
  };
  const emitidas = await Promise.all([
    repo1.emitirAutorizacao(registro),
    repo2.emitirAutorizacao(registro),
  ]);
  assert.deepEqual(emitidas.sort(), [false, true]);
  await repo1.criarSessao({
    usuarioId: cliente,
    identificadorHash: 'hash-sessao-um',
    tokensCifrados: new Uint8Array([1]),
    criadaEm: agora,
    expiraEm: agora + 600000,
  });
  const entrada = {
    usuarioId: cliente,
    tentativaId,
    tokenHash: registro.tokenHash,
    agora: agora + 1000,
  };
  const resultados = await Promise.all([
    repo1.consumirAutorizacaoERevogarAcessos(entrada),
    repo2.consumirAutorizacaoERevogarAcessos(entrada),
  ]);
  assert.equal(resultados.filter((r) => r === authId).length, 1);
  assert.equal(resultados.filter((r) => r === null).length, 1);
  const sessao = await admin.query(
    "SELECT revogada_em FROM app.sessao WHERE identificador_hash='hash-sessao-um'",
  );
  assert.ok(sessao.rows[0].revogada_em);
});

test('segunda recuperação da mesma conta consome nova autorização', async () => {
  const tentativaId = '00000000-0000-4000-8000-000000000056';
  const registro = {
    usuarioId: cliente,
    tentativaId,
    tokenHash: 'hash-autorizacao-dois',
    emitidaEm: agora,
    expiraEm: agora + 300000,
  };
  assert.equal(await repo1.emitirAutorizacao(registro), true);
  assert.equal(
    await repo1.consumirAutorizacaoERevogarAcessos({
      usuarioId: cliente,
      tentativaId,
      tokenHash: registro.tokenHash,
      agora: agora + 2000,
    }),
    authId,
  );
});

test('revogação impede gravação tardia da renovação de sessão', async () => {
  const hash = 'hash-sessao-dois';
  const tokens = new Uint8Array([2]);
  await repo1.criarSessao({
    usuarioId: cliente,
    identificadorHash: hash,
    tokensCifrados: tokens,
    criadaEm: agora,
    expiraEm: agora + 600000,
  });
  assert.ok(await repo1.revogarSessao(hash, agora + 1000));
  assert.equal(
    await repo2.substituirTokensSeAtiva(
      hash,
      tokens,
      new Uint8Array([3]),
      agora + 2000,
      agora + 900000,
    ),
    false,
  );
  const linha = (
    await admin.query(
      'SELECT revogada_em,tokens_cifrados FROM app.sessao WHERE identificador_hash=$1',
      [hash],
    )
  ).rows[0];
  assert.ok(linha.revogada_em);
  assert.deepEqual(linha.tokens_cifrados, Buffer.from([2]));
});
