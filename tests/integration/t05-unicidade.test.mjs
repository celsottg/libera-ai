import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { startPostgres } from '../support/postgres.mjs';

let container, admin, api1, api2;
before(async () => {
  container = await startPostgres();
  execFileSync('pnpm', ['db:migrate'], {
    env: { ...process.env, MIGRATION_DATABASE_URL: container.migrationUrl },
    stdio: 'pipe',
  });
  admin = new pg.Client({ connectionString: container.adminUrl });
  api1 = new pg.Client({ connectionString: container.apiUrl });
  api2 = new pg.Client({ connectionString: container.apiUrl });
  await Promise.all([admin.connect(), api1.connect(), api2.connect()]);
  for (const api of [api1, api2])
    assert.equal(
      (await api.query('SELECT current_user')).rows[0].current_user,
      'libera_api',
    );
});
after(async () => {
  await Promise.all([admin?.end(), api1?.end(), api2?.end()]);
  await container?.stop();
});

for (const [campo, a, b] of [
  [
    'CPF',
    ['52998224725', 'cpf-a@example.test'],
    ['52998224725', 'cpf-b@example.test'],
  ],
  [
    'e-mail',
    ['16899535009', 'email-repetido@example.test'],
    ['11144477735', 'email-repetido@example.test'],
  ],
]) {
  test(`duas conexões libera_api disputam ${campo} e apenas uma reserva é gravada`, async () => {
    const sql = `INSERT INTO app.usuario
      (nome,cpf,email_normalizado,perfil,situacao,cadastro_ref,pergunta_codigo,resposta_hash,criado_em)
      VALUES ('Pessoa fictícia',$1,$2,'CLIENTE','PENDENTE',$3,'PRIMEIRO_ANIMAL','hash-ficticio',now())
      ON CONFLICT DO NOTHING RETURNING id`;
    const resultados = await Promise.all([
      api1.query(sql, [
        ...a,
        campo === 'CPF'
          ? '00000000-0000-4000-8000-000000000041'
          : '00000000-0000-4000-8000-000000000043',
      ]),
      api2.query(sql, [
        ...b,
        campo === 'CPF'
          ? '00000000-0000-4000-8000-000000000042'
          : '00000000-0000-4000-8000-000000000044',
      ]),
    ]);
    assert.deepEqual(resultados.map((r) => r.rowCount).sort(), [0, 1]);
    const encontrado = await admin.query(
      'SELECT count(*)::int AS n FROM app.usuario WHERE cpf=$1 OR email_normalizado=$2 OR cpf=$3 OR email_normalizado=$4',
      [a[0], a[1], b[0], b[1]],
    );
    assert.equal(encontrado.rows[0].n, 1);
  });
}
