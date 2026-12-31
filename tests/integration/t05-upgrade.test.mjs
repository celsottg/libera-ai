import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import pg from 'pg';
import { startPostgres } from '../support/postgres.mjs';

test('T04: ordem incorreta orienta provisionamento e recuperação preserva dados', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'libera-t05-migration-'));
  let container, admin;
  try {
    const prisma = join(dir, 'prisma');
    mkdirSync(join(prisma, 'migrations'), { recursive: true });
    cpSync('apps/api/prisma/schema.prisma', join(prisma, 'schema.prisma'));
    cpSync(
      'apps/api/prisma/migrations/migration_lock.toml',
      join(prisma, 'migrations/migration_lock.toml'),
    );
    cpSync(
      'apps/api/prisma/migrations/202612190001_base',
      join(prisma, 'migrations/202612190001_base'),
      { recursive: true },
    );
    container = await startPostgres();
    admin = new pg.Client({ connectionString: container.adminUrl });
    await admin.connect();
    await admin.query('DROP ROLE IF EXISTS libera_operador');
    const env = {
      ...process.env,
      MIGRATION_DATABASE_URL: container.migrationUrl,
    };
    execFileSync(
      'pnpm',
      [
        '--filter',
        '@libera-ai/api',
        'exec',
        'prisma',
        'migrate',
        'deploy',
        '--schema',
        resolve(prisma, 'schema.prisma'),
      ],
      { env, stdio: 'pipe' },
    );
    await admin.query(`INSERT INTO app.usuario
      (nome,cpf,email_normalizado,perfil,situacao,cadastro_ref,pergunta_codigo,resposta_hash,criado_em)
      VALUES ('Pessoa fictícia','12345678909','upgrade-fixture@example.test','CLIENTE','PENDENTE',
      '00000000-0000-4000-8000-000000000031','PRIMEIRO_ANIMAL','hash-ficticio',now())`);
    const antes = await admin.query('SELECT * FROM app.usuario ORDER BY id');
    assert.throws(
      () => execFileSync('pnpm', ['db:migrate'], { env, stdio: 'pipe' }),
      (erro) => {
        const diagnostico = `${erro.stdout ?? ''}\n${erro.stderr ?? ''}`;
        assert.match(diagnostico, /provision\.sql/i);
        return true;
      },
    );
    await admin.query(
      readFileSync('infra/docker/supabase/provision.sql', 'utf8'),
    );
    execFileSync(
      'pnpm',
      [
        '--filter',
        '@libera-ai/api',
        'exec',
        'prisma',
        'migrate',
        'resolve',
        '--rolled-back',
        '202612190002_operador',
      ],
      { env, stdio: 'pipe' },
    );
    execFileSync('pnpm', ['db:migrate'], { env, stdio: 'pipe' });
    const depois = await admin.query('SELECT * FROM app.usuario ORDER BY id');
    assert.deepEqual(depois.rows, antes.rows);
    const papel = await admin.query(
      "SELECT rolname FROM pg_roles WHERE rolname='libera_operador'",
    );
    assert.equal(
      papel.rowCount,
      1,
      'provisionamento cria papel ausente na instalação T04',
    );
  } finally {
    await admin?.end();
    await container?.stop();
    rmSync(dir, { recursive: true, force: true });
  }
});
