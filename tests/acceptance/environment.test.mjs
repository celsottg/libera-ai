import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

for (const scenario of ['incompleto', 'permissivo']) {
  test(`up recusa arquivo de ambiente ${scenario} antes de executar Docker`, () => {
    if (scenario === 'permissivo' && process.platform === 'win32') return;
    const dir = mkdtempSync(join(tmpdir(), 'libera-env-check-'));
    const file = join(dir, '.env');
    const marker = join(dir, 'docker-called');
    try {
      const data =
        [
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
          ...(scenario === 'permissivo'
            ? ['DEMO_RECOVERY_ANSWER=fixture']
            : []),
        ].join('\n') + '\n';
      writeFileSync(file, data, { mode: 0o600 });
      if (scenario === 'permissivo') chmodSync(file, 0o644);
      writeFileSync(
        join(dir, 'docker'),
        `#!/bin/sh\ntouch '${marker}'\nexit 73\n`,
        { mode: 0o700 },
      );
      const result = spawnSync(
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
      assert.notEqual(result.status, 0);
      const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
      assert.ok(
        output.includes(
          scenario === 'incompleto'
            ? 'Restaure o arquivo de ambiente original'
            : 'chmod 600',
        ),
        'deve orientar como corrigir o arquivo',
      );
      assert.ok(
        readFileSync(file, 'utf8') === data,
        'arquivo original preservado',
      );
      assert.equal(result.signal, null);
      assert.throws(() => readFileSync(marker), { code: 'ENOENT' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('falha de verificação de volumes fornece etapa e status sem saída bruta', () => {
  const dir = mkdtempSync(join(tmpdir(), 'libera-diagnostic-'));
  try {
    const file = join(dir, '.env');
    const marker = 'PRIVATE_SUBPROCESS_MARKER';
    writeFileSync(
      join(dir, 'docker'),
      `#!/bin/sh\necho ${marker} >&2\nexit 73\n`,
      { mode: 0o700 },
    );
    const result = spawnSync(process.execPath, ['infra/docker/dev.mjs', 'up'], {
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        LIBERA_ENV_FILE: file,
        LIBERA_PROJECT: 'liberafixture',
        LIBERA_WEB_PORT: '18080',
      },
      encoding: 'utf8',
      timeout: 30000,
    });
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    assert.ok(result.status !== 0 && result.signal === null);
    assert.throws(() => readFileSync(file), { code: 'ENOENT' });
    assert.ok(
      !output.includes(marker),
      'saída do subprocesso não pode ser exposta',
    );
    assert.ok(
      /Falha na etapa verificar volumes: docker \(status 73\)/.test(output),
      'diagnóstico informa etapa, comando e status',
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('sem .env e com volume existente, up exige restauração antes de alterar recursos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'libera-lost-env-'));
  const file = join(dir, '.env');
  const marker = join(dir, 'changed');
  try {
    writeFileSync(
      join(dir, 'docker'),
      `#!/bin/sh\nif [ "$1" = volume ] && [ "$2" = ls ]; then echo liberafixture-supabase_postgres; exit 0; fi\ntouch '${marker}'\nexit 73\n`,
      { mode: 0o700 },
    );
    const result = spawnSync(process.execPath, ['infra/docker/dev.mjs', 'up'], {
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        LIBERA_ENV_FILE: file,
        LIBERA_PROJECT: 'liberafixture',
        LIBERA_WEB_PORT: '18080',
      },
      encoding: 'utf8',
      timeout: 30000,
    });
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    assert.ok(result.status !== 0 && result.signal === null);
    assert.throws(() => readFileSync(file), { code: 'ENOENT' });
    assert.throws(() => readFileSync(marker), { code: 'ENOENT' });
    assert.ok(output.includes('Restaure o arquivo de ambiente original'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('falha de serviço relata estado e saúde permitidos sem expor saída do Docker', () => {
  const dir = mkdtempSync(join(tmpdir(), 'libera-health-check-'));
  const file = join(dir, '.env');
  const marker = 'PRIVATE_HEALTH_MARKER';
  try {
    const config =
      [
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
      ].join('\n') + '\n';
    writeFileSync(file, config, { mode: 0o600 });
    writeFileSync(
      join(dir, 'docker'),
      `#!/bin/sh\nif [ "$1" = network ] && [ "$2" = inspect ]; then\n  case "$3" in *-private) internal=true;; *) internal=false;; esac\n  printf '[{"Internal":%s,"Labels":{"io.libera-ai.local-project":"liberafixture"}}]' "$internal"\n  exit 0\nfi\ncase " $* " in *" ps --all "*) printf 'db|running|healthy\\nauth|${marker}|${marker}\\n'; exit 0;; esac\necho ${marker} >&2\nexit 73\n`,
      { mode: 0o700 },
    );
    const result = spawnSync(process.execPath, ['infra/docker/dev.mjs', 'up'], {
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        LIBERA_ENV_FILE: file,
        LIBERA_PROJECT: 'liberafixture',
        LIBERA_WEB_PORT: '18080',
      },
      encoding: 'utf8',
      timeout: 30000,
    });
    const output = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    assert.ok(result.status !== 0 && result.signal === null);
    assert.ok(
      output.includes(
        'Falha na etapa iniciar Supabase: docker compose (status 73).',
      ),
    );
    assert.ok(output.includes('Serviço db: estado running, saúde healthy.'));
    assert.ok(
      output.includes('Serviço auth: estado indisponível, saúde indisponível.'),
    );
    assert.ok(!output.includes(marker), 'saída bruta deve permanecer oculta');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('instalação T02 completa recebe segredo da pré-sessão sem perder valores', () => {
  const dir = mkdtempSync(join(tmpdir(), 'libera-t03-legado-'));
  const file = join(dir, '.env');
  try {
    const original =
      [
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
      ].join('\n') + '\n';
    writeFileSync(file, original, { mode: 0o600 });
    writeFileSync(join(dir, 'docker'), '#!/bin/sh\nexit 73\n', { mode: 0o700 });
    spawnSync(process.execPath, ['infra/docker/dev.mjs', 'up'], {
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH}`,
        LIBERA_ENV_FILE: file,
        LIBERA_PROJECT: 'liberafixture',
        LIBERA_WEB_PORT: '18080',
      },
      encoding: 'utf8',
      timeout: 30000,
    });
    const atual = readFileSync(file, 'utf8');
    for (const linha of original.trim().split('\n'))
      assert.ok(atual.split('\n').includes(linha));
    assert.match(atual, /^PRE_SESSAO_SECRET=.+$/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

for (const cenario of [
  'sem quebra final',
  'permissivo',
  'outra chave ausente',
  'chave vazia',
  'chave curta',
  'down antigo',
]) {
  test(`ambiente legado: ${cenario}`, () => {
    const dir = mkdtempSync(join(tmpdir(), 'libera-t03-env-'));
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
      ];
      if (cenario === 'outra chave ausente') linhas.pop();
      if (cenario === 'chave vazia') linhas.push('PRE_SESSAO_SECRET=');
      if (cenario === 'chave curta') linhas.push('PRE_SESSAO_SECRET=curta');
      const original =
        linhas.join('\n') + (cenario === 'sem quebra final' ? '' : '\n');
      writeFileSync(file, original, { mode: 0o600 });
      if (cenario === 'permissivo') chmodSync(file, 0o644);
      const marker = join(dir, 'executado');
      const script =
        cenario === 'down antigo'
          ? `#!/bin/sh\nif [ "$1" = network ]; then exit 1; fi\nprintf '%s\\n' "$*" >> '${marker}'\nexit 0\n`
          : `#!/bin/sh\ntouch '${marker}'\nexit 73\n`;
      writeFileSync(join(dir, 'docker'), script, { mode: 0o700 });
      const resultado = spawnSync(
        process.execPath,
        ['infra/docker/dev.mjs', cenario === 'down antigo' ? 'down' : 'up'],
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
      const atual = readFileSync(file, 'utf8');
      if (cenario === 'down antigo') {
        assert.equal(resultado.status, 0);
        const chamadas = readFileSync(marker, 'utf8');
        assert.equal(
          chamadas.split('\n').filter((linha) => linha.includes(' down'))
            .length,
          3,
        );
      } else if (cenario !== 'sem quebra final') {
        assert.notEqual(resultado.status, 0);
        const saida = `${resultado.stdout ?? ''}\n${resultado.stderr ?? ''}`;
        assert.match(
          saida,
          cenario === 'permissivo'
            ? /chmod 600/
            : cenario === 'outra chave ausente'
              ? /Restaure o arquivo de ambiente original/
              : /PRE_SESSAO_SECRET/,
        );
        assert.throws(() => readFileSync(marker), { code: 'ENOENT' });
      }
      if (cenario === 'sem quebra final') {
        assert.ok(atual.startsWith(original + '\n'));
        assert.match(atual, /\nPRE_SESSAO_SECRET=.+\n/);
        assert.equal(statSync(file).mode & 0o777, 0o600);
      } else
        assert.ok(
          atual === original,
          'o ambiente anterior deve permanecer intacto',
        );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('dev:up espera o contexto da API responder através do proxy após a subida', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'libera-proxy-ready-'));
  let chamadas = 0;
  const proxy = createServer((req, res) => {
    assert.equal(req.url, '/api/v1/contexto');
    chamadas++;
    if (chamadas === 1) res.writeHead(502).end();
    else
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end('{"usuario":null}');
  });
  try {
    proxy.listen(0, '127.0.0.1');
    await once(proxy, 'listening');
    writeFileSync(
      join(dir, 'docker'),
      `#!/bin/sh
if [ "$1" = network ] && [ "$2" = inspect ]; then
  case "$3" in *-private) internal=true;; *) internal=false;; esac
  printf '[{"Internal":%s,"Labels":{"io.libera-ai.local-project":"liberafixture"}}]' "$internal"
fi
exit 0
`,
      { mode: 0o700 },
    );
    const resultado = spawn(process.execPath, ['infra/docker/dev.mjs', 'up'], {
      env: {
        ...process.env,
        LIBERA_BUILD_ENGINE: 'docker',
        PATH: `${dir}:${process.env.PATH}`,
        LIBERA_ENV_FILE: join(dir, '.env'),
        LIBERA_PROJECT: 'liberafixture',
        LIBERA_WEB_PORT: String(proxy.address().port),
      },
      stdio: 'ignore',
      timeout: 30000,
    });
    const [status] = await once(resultado, 'close');
    assert.equal(status, 0);
    assert.equal(chamadas, 2);
  } finally {
    proxy.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
