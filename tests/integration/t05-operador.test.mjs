import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { startPostgres } from '../support/postgres.mjs';

let container, admin, operador, api;

before(async () => {
  container = await startPostgres();
  execFileSync('pnpm', ['db:migrate'], {
    env: { ...process.env, MIGRATION_DATABASE_URL: container.migrationUrl },
    stdio: 'pipe',
  });
  admin = new pg.Client({ connectionString: container.adminUrl });
  operador = new pg.Client({ connectionString: container.operatorUrl });
  api = new pg.Client({ connectionString: container.apiUrl });
  await Promise.all([admin.connect(), operador.connect(), api.connect()]);
  assert.equal(
    (await operador.query('SELECT current_user')).rows[0].current_user,
    'libera_operador',
  );
  assert.equal(
    (await api.query('SELECT current_user')).rows[0].current_user,
    'libera_api',
  );
});

after(async () => {
  await Promise.all([api?.end(), operador?.end(), admin?.end()]);
  await container?.stop();
});

test('operador reserva, ativa e remove somente analista pendente', async () => {
  const reserva = `INSERT INTO app.usuario
    (nome, cpf, email_normalizado, perfil, situacao, cadastro_ref, criado_em)
    VALUES ('Analista fictício', $1, $2, $3, $4, $5, now()) RETURNING id`;
  const id = (
    await operador.query(reserva, [
      '12345678909',
      'operador-fixture@example.test',
      'ANALISTA',
      'PENDENTE',
      '00000000-0000-4000-8000-000000000021',
    ])
  ).rows[0].id;
  const authId = '00000000-0000-4000-8000-000000000022';
  await admin.query('INSERT INTO auth.users(id) VALUES ($1)', [authId]);
  const ativado = await operador.query(
    `UPDATE app.usuario SET auth_id=$1, situacao='ATIVA' WHERE id=$2 RETURNING id`,
    [authId, id],
  );
  assert.equal(ativado.rowCount, 1);
  assert.equal(
    (await operador.query('DELETE FROM app.usuario WHERE id=$1', [id]))
      .rowCount,
    0,
  );
  const pendente = (
    await operador.query(reserva, [
      '98765432100',
      'pendente-fixture@example.test',
      'ANALISTA',
      'PENDENTE',
      '00000000-0000-4000-8000-000000000023',
    ])
  ).rows[0].id;
  assert.equal(
    (await operador.query('DELETE FROM app.usuario WHERE id=$1', [pendente]))
      .rowCount,
    1,
  );
});

test('operador reconcilia e ativa reserva pendente de cliente', async () => {
  const authId = '00000000-0000-4000-8000-000000000028';
  await admin.query('INSERT INTO auth.users(id) VALUES ($1)', [authId]);
  const id = (
    await admin.query(`INSERT INTO app.usuario
    (nome,cpf,email_normalizado,perfil,situacao,cadastro_ref,pergunta_codigo,resposta_hash,criado_em)
    VALUES ('Cliente fictício','39053344705','cliente-reconciliar@example.test','CLIENTE','PENDENTE',
      '00000000-0000-4000-8000-000000000029','PRIMEIRO_ANIMAL','hash-ficticio',now()) RETURNING id`)
  ).rows[0].id;
  const resultado = await operador.query(
    "UPDATE app.usuario SET auth_id=$1,situacao='ATIVA' WHERE id=$2 RETURNING id",
    [authId, id],
  );
  assert.equal(resultado.rowCount, 1);
  const conta = (
    await admin.query(
      'SELECT situacao,perfil,auth_id FROM app.usuario WHERE id=$1',
      [id],
    )
  ).rows[0];
  assert.deepEqual(conta, {
    situacao: 'ATIVA',
    perfil: 'CLIENTE',
    auth_id: authId,
  });
});

test('operador não acessa Auth, outras tabelas ou colunas protegidas', async () => {
  for (const sql of [
    'SELECT * FROM auth.users',
    'SELECT * FROM app.sessao',
    'SELECT * FROM app.autorizacao_recuperacao',
    'SELECT resposta_hash FROM app.usuario',
    "UPDATE app.usuario SET perfil='CLIENTE' WHERE false",
    "UPDATE app.usuario SET nome='Alterado' WHERE false",
  ])
    await assert.rejects(operador.query(sql), { code: '42501' });
});

test('API não ativa reserva de analista', async () => {
  const authId = '00000000-0000-4000-8000-000000000025';
  await admin.query('INSERT INTO auth.users(id) VALUES ($1)', [authId]);
  const id = (
    await admin.query(`INSERT INTO app.usuario
    (nome,cpf,email_normalizado,perfil,situacao,cadastro_ref,criado_em)
    VALUES ('Analista fictício','52998224725','reserva-fixture@example.test',
      'ANALISTA','PENDENTE','00000000-0000-4000-8000-000000000026',now()) RETURNING id`)
  ).rows[0].id;
  const atualizado = await api.query(
    "UPDATE app.usuario SET auth_id=$1, situacao='ATIVA' WHERE id=$2",
    [authId, id],
  );
  assert.equal(atualizado.rowCount, 0);
  const registro = await admin.query(
    'SELECT situacao, auth_id FROM app.usuario WHERE id=$1',
    [id],
  );
  assert.deepEqual(registro.rows[0], { situacao: 'PENDENTE', auth_id: null });
});

test('API não remove reserva de analista', async () => {
  const id = (
    await admin.query(`INSERT INTO app.usuario
    (nome,cpf,email_normalizado,perfil,situacao,cadastro_ref,criado_em)
    VALUES ('Analista fictício','16899535009','reserva-2-fixture@example.test',
      'ANALISTA','PENDENTE','00000000-0000-4000-8000-000000000027',now()) RETURNING id`)
  ).rows[0].id;
  const removido = await api.query('DELETE FROM app.usuario WHERE id=$1', [id]);
  assert.equal(removido.rowCount, 0);
  assert.equal(
    (await admin.query('SELECT id FROM app.usuario WHERE id=$1', [id]))
      .rowCount,
    1,
  );
});

test('API não cria uma reserva de analista', async () => {
  await assert.rejects(
    api.query(`INSERT INTO app.usuario
    (nome,cpf,email_normalizado,perfil,situacao,cadastro_ref,criado_em)
    VALUES ('Analista fictício','11144477735','negado-fixture@example.test',
      'ANALISTA','PENDENTE','00000000-0000-4000-8000-000000000024',now())`),
    { code: '42501' },
  );
});
