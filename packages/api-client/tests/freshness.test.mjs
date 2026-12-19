import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('a descrição de uma operação excluída também exige regeneração', async (t) => {
  const fixture = await mkdtemp(join(tmpdir(), 'libera-openapi-'));
  t.after(() => rm(fixture, { recursive: true, force: true }));

  const pkg = join(fixture, 'packages', 'api-client');
  const docs = join(fixture, 'docs', 'api');
  await Promise.all(
    [join(pkg, 'scripts'), join(pkg, 'src'), docs].map((dir) =>
      mkdir(dir, { recursive: true }),
    ),
  );
  const generator = join(pkg, 'scripts', 'generate.mjs');
  const schema = join(pkg, 'src', 'schema.d.ts');
  const contract = join(docs, 'openapi.json');
  await Promise.all([
    cp(new URL('../scripts/generate.mjs', import.meta.url), generator),
    cp(new URL('../src/schema.d.ts', import.meta.url), schema),
    cp(new URL('../../../docs/api/openapi.json', import.meta.url), contract),
    symlink(
      fileURLToPath(new URL('../node_modules', import.meta.url)),
      join(pkg, 'node_modules'),
      'junction',
    ),
  ]);

  const run = (...args) => {
    const result = spawnSync(process.execPath, [generator, ...args], {
      encoding: 'utf8',
    });
    if (result.error) throw result.error;
    return result;
  };
  const baseline = run('--check');
  assert.equal(baseline.status, 0, baseline.stderr);

  const original = await readFile(contract, 'utf8');
  const health = original.indexOf('"/saude":');
  assert.notEqual(health, -1);
  const cut =
    original.indexOf('"description": "', health) + '"description": "'.length;
  assert.ok(cut > health);
  await writeFile(
    contract,
    original.slice(0, cut) + 'Descrição revisada. ' + original.slice(cut),
  );

  const stale = run('--check');
  assert.equal(stale.status, 1, stale.stdout + stale.stderr);
  assert.match(stale.stderr, /Cliente OpenAPI desatualizado/);

  const regenerate = run();
  assert.equal(regenerate.status, 0, regenerate.stderr);
  const refreshed = run('--check');
  assert.equal(refreshed.status, 0, refreshed.stderr);
});
