import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

for (const legado of ['T02', 'T03', 'T04']) {
  test(`instalação ${legado} recebe chaves T05 sem perder bytes ou permissões`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'libera-t05-upgrade-'));
    const file = join(dir, '.env');
    try {
      const linhas = [
        'LIBERA_PROJECT=liberafixture',
        'LIBERA_WEB_PORT=18080',
        'POSTGRES_PASSWORD=fixture',
        'SUPABASE_JWT_SECRET=fixture',
        'SUPABASE_ANON_KEY=fixture',
        'SUPABASE_SERVICE_ROLE_KEY=fixture',
        'MIGRATION_DATABASE_URL=postgresql://a:b@db/postgres',
        'API_DATABASE_URL=postgresql://a:b@db/postgres',
        'SEED_DATABASE_URL=postgresql://a:b@db/postgres',
        'DEMO_PASSWORD=fixture',
        'DEMO_RECOVERY_ANSWER=fixture',
        ...(legado === 'T02'
          ? []
          : ['PRE_SESSAO_SECRET=segredo-pre-sessao-ficticio-1234567890']),
        '# comentário preservado',
        'OUTRA_VARIAVEL=valor-preservado',
      ];
      const original = linhas.join('\n') + '\n';
      writeFileSync(file, original, { mode: 0o600 });
      writeFileSync(join(dir, 'docker'), '#!/bin/sh\nexit 73\n', {
        mode: 0o700,
      });
      const resultado = spawnSync(
        process.execPath,
        ['infra/docker/dev.mjs', 'up'],
        {
          env: {
            ...process.env,
            PATH: `${dir}:${process.env.PATH}`,
            LIBERA_ENV_FILE: file,
            LIBERA_PROJECT: 'liberafixture',
            LIBERA_WEB_PORT: '18080',
          },
          encoding: 'utf8',
          timeout: 30000,
        },
      );
      assert.equal(resultado.signal, null);
      const atual = readFileSync(file, 'utf8');
      assert.ok(
        atual.startsWith(original),
        'os bytes anteriores são preservados',
      );
      assert.match(atual, /^PRE_SESSAO_SECRET=.{32,}$/m);
      assert.match(atual, /^IDENTIDADE_SECRET=.{32,}$/m);
      const operador = atual.match(/^OPERATOR_DATABASE_URL=(.+)$/m);
      assert.ok(operador, 'URL do operador é adicionada');
      assert.equal(new URL(operador[1]).username, 'libera_operador');
      assert.equal(statSync(file).mode & 0o777, 0o600);
      const saida = `${resultado.stdout ?? ''}\n${resultado.stderr ?? ''}`;
      assert.ok(
        !saida.includes(operador[1]),
        'URL do operador não aparece na saída',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
