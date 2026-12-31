import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import pg from 'pg';

export async function startPostgres() {
  const provision = await readFile(
    new URL('../../infra/docker/supabase/provision.sql', import.meta.url),
    'utf8',
  );
  const password = () => randomBytes(24).toString('hex');
  const container = await new PostgreSqlContainer(
    'docker.io/library/postgres:17.12-alpine',
  )
    .withPassword(password())
    .start();
  const adminUrl = container.getConnectionUri();
  const client = new pg.Client({ connectionString: adminUrl });
  const roleUrls = {};
  try {
    await client.connect();
    await client.query(
      'CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY)',
    );
    await client.query(provision);
    for (const [key, role] of [
      ['migrationUrl', 'libera_migrador'],
      ['apiUrl', 'libera_api'],
      ['seedUrl', 'libera_seed'],
      ['operatorUrl', 'libera_operador'],
    ]) {
      const url = new URL(adminUrl);
      const secret = password();
      await client.query(`ALTER ROLE ${role} PASSWORD '${secret}'`);
      url.username = role;
      url.password = secret;
      if (key === 'migrationUrl') url.searchParams.set('schema', 'app');
      roleUrls[key] = url.href;
    }
  } catch (error) {
    try {
      await client.end();
    } finally {
      await container.stop();
    }
    throw error;
  }
  await client.end();
  return { adminUrl, ...roleUrls, stop: () => container.stop() };
}
