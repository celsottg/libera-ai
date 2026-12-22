import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { startPostgres } from '../support/postgres.mjs';

let container, admin, api, cliente, analista, pedido;

before(async () => {
  container = await startPostgres();
  execFileSync('pnpm', ['db:migrate'], {
    env: { ...process.env, MIGRATION_DATABASE_URL: container.migrationUrl },
    stdio: 'pipe',
  });
  admin = new pg.Client({ connectionString: container.adminUrl });
  api = new pg.Client({ connectionString: container.apiUrl });
  await admin.connect();
  await api.connect();
  const users = await admin.query(`INSERT INTO app.usuario
    (nome, cpf, email_normalizado, perfil, cadastro_ref, pergunta_codigo, resposta_hash, criado_em)
    VALUES ('Cliente teste', '11111111111', 'fixture-cliente@example.test', 'CLIENTE', '00000000-0000-4000-8000-000000000001', 'p', 'hash', now()),
           ('Analista teste', '22222222222', 'fixture-analista@example.test', 'ANALISTA', '00000000-0000-4000-8000-000000000002', NULL, NULL, now()) RETURNING id, perfil`);
  cliente = users.rows.find((row) => row.perfil === 'CLIENTE').id;
  analista = users.rows.find((row) => row.perfil === 'ANALISTA').id;
  const modalidade = await admin.query(
    `INSERT INTO app.modalidade_versao (codigo,nome,versao,taxa_mensal_bps,vigente_desde) VALUES ('FIXTURE','Fixture',1,100,now()) RETURNING id`,
  );
  const result = await admin.query(
    `INSERT INTO app.solicitacao
    (cliente_id, modalidade_versao_id, valor_centavos, prazo_meses, finalidade, renda_declarada_centavos, maior_parcela_centavos, alerta_inicial, chave_envio_inicial, resumo_envio_inicial, enviada_em)
    VALUES ($1,$2,100000,6,'Teste',100000,10000,false,'00000000-0000-4000-8000-000000000003','fixture',now()) RETURNING id`,
    [cliente, modalidade.rows[0].id],
  );
  pedido = result.rows[0].id;
});

after(async () => {
  await api?.end();
  await admin?.end();
  await container?.stop();
});

test('catálogo real contém exatamente as 19 tabelas mapeadas no Prisma', async () => {
  const schema = readFileSync('apps/api/prisma/schema.prisma', 'utf8');
  const expected = [...schema.matchAll(/model\s+\w+\s*\{([\s\S]*?)\n\}/g)]
    .map((match) => match[1].match(/@@map\("([^"]+)"\)/)?.[1])
    .sort();
  assert.equal(expected.length, 19);
  assert.ok(expected.every(Boolean));
  const actual = await admin.query(
    `SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname = 'app' AND tablename <> '_prisma_migrations' ORDER BY tablename`,
  );
  assert.deepEqual(
    actual.rows.map((row) => row.tablename),
    expected,
  );
  const scalars = new Set([
    'String',
    'BigInt',
    'Int',
    'Boolean',
    'DateTime',
    'Bytes',
    'Json',
    ...[...schema.matchAll(/enum\s+(\w+)\s*\{/g)].map((m) => m[1]),
  ]);
  const columns = [];
  for (const model of schema.matchAll(/model\s+\w+\s*\{([\s\S]*?)\n\}/g)) {
    const table = model[1].match(/@@map\("([^"]+)"\)/)?.[1];
    for (const line of model[1].split('\n')) {
      const field = line.match(/^\s*(\w+)\s+(\w+)(\?)?(?:\s|$)(.*)$/);
      if (field && scalars.has(field[2]))
        columns.push(
          `${table}.${field[4].match(/@map\("([^"]+)"\)/)?.[1] ?? field[1]}`,
        );
    }
  }
  columns.sort();
  assert.equal(columns.length, 156);
  const actualColumns = await admin.query(
    `SELECT table_name || '.' || column_name AS name FROM information_schema.columns WHERE table_schema='app' AND table_name <> '_prisma_migrations' ORDER BY 1`,
  );
  assert.deepEqual(
    actualColumns.rows.map((row) => row.name),
    columns,
  );
  const fks = await admin.query(
    `SELECT count(*)::int AS total, count(*) FILTER (WHERE confrelid = 'auth.users'::regclass)::int AS auth FROM pg_constraint WHERE connamespace = 'app'::regnamespace AND contype = 'f'`,
  );
  assert.deepEqual(fks.rows[0], { total: 38, auth: 1 });
  const expectedFks = [
    ...schema.matchAll(/@relation\([^\n]*?map:\s*"([^"]+)"\)/g),
  ].map((m) => m[1]);
  expectedFks.push('fk_usuario_auth');
  assert.equal(expectedFks.length, 38);
  const actualFks = await admin.query(
    `SELECT conname FROM pg_constraint WHERE connamespace='app'::regnamespace AND contype='f' ORDER BY conname`,
  );
  assert.deepEqual(
    actualFks.rows.map((row) => row.conname),
    expectedFks.sort(),
  );
});

test('API insere e consulta auditoria, mas UPDATE, DELETE e TRUNCATE falham com 42501', async () => {
  const inserted = await api.query(
    `INSERT INTO app.evento_auditoria (solicitacao_id,autor_id,sequencia,tipo,novo_status,ocorrido_em,tipo_autor,perfil_autor,versao_pedido) VALUES ($1,$2,1,'CRIACAO','SOLICITADA',now(),'USUARIO','CLIENTE',1) RETURNING id`,
    [pedido, cliente],
  );
  const id = inserted.rows[0].id;
  assert.equal(
    (await api.query('SELECT id FROM app.evento_auditoria WHERE id=$1', [id]))
      .rowCount,
    1,
  );
  for (const sql of [
    'UPDATE app.evento_auditoria SET sequencia=sequencia WHERE id=$1',
    'DELETE FROM app.evento_auditoria WHERE id=$1',
    'TRUNCATE app.evento_auditoria',
  ]) {
    await assert.rejects(api.query(sql, sql.includes('$1') ? [id] : []), {
      code: '42501',
    });
  }
  assert.equal(
    (await admin.query('SELECT id FROM app.evento_auditoria WHERE id=$1', [id]))
      .rowCount,
    1,
  );
});

test('privilégios por coluna permitem atualizar sessão e rejeitam coluna protegida', async () => {
  const row = await admin.query(
    `INSERT INTO app.sessao (usuario_id,identificador_hash,tokens_cifrados,criada_em,expira_em) VALUES ($1,'fixture-session',decode('01','hex'),now(),now()+interval '1 hour') RETURNING id`,
    [cliente],
  );
  const id = row.rows[0].id;
  assert.equal(
    (
      await api.query(
        "UPDATE app.sessao SET tokens_cifrados=decode('02','hex') WHERE id=$1",
        [id],
      )
    ).rowCount,
    1,
  );
  await assert.rejects(
    api.query(
      "UPDATE app.sessao SET identificador_hash='alterado' WHERE id=$1",
      [id],
    ),
    { code: '42501' },
  );
  assert.equal(
    (
      await admin.query(
        'SELECT identificador_hash FROM app.sessao WHERE id=$1',
        [id],
      )
    ).rows[0].identificador_hash,
    'fixture-session',
  );
});

test('intervalos adjacentes são aceitos e sobreposição no mesmo pedido falha com 23P01', async () => {
  const sql = `INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em,encerrado_em,motivo_fim) VALUES ($1,$2,$3,$4,'fim')`;
  await admin.query(sql, [
    pedido,
    analista,
    '2025-01-01T10:00:00Z',
    '2025-01-01T11:00:00Z',
  ]);
  await admin.query(sql, [
    pedido,
    analista,
    '2025-01-01T11:00:00Z',
    '2025-01-01T12:00:00Z',
  ]);
  await assert.rejects(
    admin.query(sql, [
      pedido,
      analista,
      '2025-01-01T10:30:00Z',
      '2025-01-01T11:30:00Z',
    ]),
    { code: '23P01' },
  );
  assert.equal(
    (
      await admin.query(
        'SELECT count(*)::int AS n FROM app.intervalo_analise WHERE solicitacao_id=$1',
        [pedido],
      )
    ).rows[0].n,
    2,
  );
});

test('API não acessa Auth ou migrações nem cria objetos em app', async () => {
  assert.equal(
    (await api.query('SELECT count(*) FROM app.modalidade_versao')).rowCount,
    1,
  );
  for (const sql of [
    'SELECT * FROM app._prisma_migrations',
    'SELECT * FROM auth.users',
    'CREATE TABLE app.fixture_nao_permitido (id int)',
  ])
    await assert.rejects(api.query(sql), { code: '42501' });
});

test('seed insere usuário ativo vinculado e respeita RLS e privilégios de escrita', async () => {
  const seed = new pg.Client({ connectionString: container.seedUrl });
  await seed.connect();
  try {
    const authId = '00000000-0000-4000-8000-000000000011';
    await admin.query('INSERT INTO auth.users(id) VALUES ($1)', [authId]);
    const inserted = await seed.query(
      `INSERT INTO app.usuario (nome,cpf,email_normalizado,perfil,situacao,auth_id,cadastro_ref,criado_em)
      VALUES ('Analista seed','33333333333','seed@example.test','ANALISTA','ATIVA',$1,'00000000-0000-4000-8000-000000000012',now()) RETURNING id`,
      [authId],
    );
    assert.equal(inserted.rowCount, 1);
    await assert.rejects(
      seed.query(`INSERT INTO app.usuario (nome,cpf,email_normalizado,perfil,situacao,cadastro_ref,criado_em)
      VALUES ('Não permitido','44444444444','seed-negado@example.test','ANALISTA','PENDENTE','00000000-0000-4000-8000-000000000013',now())`),
      { code: '42501' },
    );
    for (const sql of [
      'UPDATE app.usuario SET nome=nome WHERE id=$1',
      'DELETE FROM app.usuario WHERE id=$1',
    ])
      await assert.rejects(seed.query(sql, [inserted.rows[0].id]), {
        code: '42501',
      });
  } finally {
    await seed.end();
  }
});

test('API cria reserva de cliente mas RLS rejeita analista e reserva ativa', async () => {
  const sql = `INSERT INTO app.usuario (nome,cpf,email_normalizado,perfil,situacao,cadastro_ref,pergunta_codigo,resposta_hash,criado_em)
    VALUES ('Reserva',$1,$2,$3,$4,$5,'p','h',now()) RETURNING id`;
  const reserved = await api.query(sql, [
    '55555555555',
    'reserva@example.test',
    'CLIENTE',
    'PENDENTE',
    '00000000-0000-4000-8000-000000000014',
  ]);
  assert.equal(reserved.rowCount, 1);
  await assert.rejects(
    api.query(sql, [
      '66666666666',
      'negado@example.test',
      'ANALISTA',
      'PENDENTE',
      '00000000-0000-4000-8000-000000000015',
    ]),
    { code: '42501' },
  );
  assert.equal(
    (
      await api.query('DELETE FROM app.usuario WHERE id=$1', [
        reserved.rows[0].id,
      ])
    ).rowCount,
    1,
  );
});
