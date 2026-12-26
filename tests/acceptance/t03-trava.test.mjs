import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('trava legada abandonada identifica o caminho e quando removê-la', () => {
  const dir = mkdtempSync(join(tmpdir(), 'libera-t03-trava-'));
  try {
    const arquivo = join(realpathSync(dir), '.env');
    const trava = arquivo + '.t03.lock';
    const legado = [
      'LIBERA_PROJECT=liberafixture',
      'LIBERA_WEB_PORT=18080',
      ...[
        'POSTGRES_PASSWORD',
        'SUPABASE_JWT_SECRET',
        'SUPABASE_ANON_KEY',
        'SUPABASE_SERVICE_ROLE_KEY',
        'MIGRATION_DATABASE_URL',
        'API_DATABASE_URL',
        'SEED_DATABASE_URL',
        'DEMO_PASSWORD',
        'DEMO_RECOVERY_ANSWER',
      ].map((nome) => `${nome}=ficticio`),
    ].join('\n');
    writeFileSync(arquivo, legado, { mode: 0o600 });
    writeFileSync(trava, '', { mode: 0o600 });
    const resultado = spawnSync(
      process.execPath,
      ['infra/docker/dev.mjs', 'up'],
      {
        env: {
          ...process.env,
          LIBERA_ENV_FILE: arquivo,
          LIBERA_PROJECT: 'liberafixture',
          LIBERA_WEB_PORT: '18080',
        },
        encoding: 'utf8',
      },
    );
    assert.equal(resultado.status, 1);
    assert.ok(
      resultado.stderr.includes(trava),
      'identifica a trava a verificar',
    );
    assert.match(
      resultado.stderr,
      /remova a trava somente se não houver outro.*dev:up/i,
    );
    assert.equal(readFileSync(arquivo, 'utf8'), legado);
    assert.equal(readFileSync(trava, 'utf8'), '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
