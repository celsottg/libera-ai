import { Algorithm, hash } from '@node-rs/argon2';
import pg from 'pg';

const catalog = [
  { code: 'PESSOAL', name: 'Crédito pessoal', rate: 100 },
  { code: 'CONSIGNADO', name: 'Consignado', rate: 80 },
  { code: 'VEICULOS', name: 'Financiamento de veículos', rate: 120 },
];
const initialVersion = 1;
const initialDate = '2025-01-01T00:00:00.000Z';

class SeedError extends Error {}
class CatalogMismatch extends SeedError {}

const contas = [
  {
    nome: 'Cliente Demonstração',
    email: 'cliente@example.test',
    cpf: '12345678909',
    perfil: 'CLIENTE',
    ref: '4ce8f197-7757-4fe8-9c7a-9ca53d19f001',
  },
  {
    nome: 'Analista Demonstração 1',
    email: 'analista1@example.test',
    cpf: '98765432100',
    perfil: 'ANALISTA',
    ref: '4ce8f197-7757-4fe8-9c7a-9ca53d19f002',
  },
  {
    nome: 'Analista Demonstração 2',
    email: 'analista2@example.test',
    cpf: '11144477735',
    perfil: 'ANALISTA',
    ref: '4ce8f197-7757-4fe8-9c7a-9ca53d19f003',
  },
];

function required(key) {
  const value = process.env[key];
  if (!value) throw new SeedError(`${key} é obrigatória para a carga.`);
  return value;
}

function supabase(url, key) {
  return async (path, options = {}) => {
    const response = await fetch(new URL(path, url), {
      method: options.method ?? 'GET',
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(15_000),
      body: options.body && JSON.stringify(options.body),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new SeedError(
        `Supabase recusou ${options.method ?? 'GET'} ${path} (HTTP ${response.status}).`,
      );
    }
    const raw = await response.text();
    return raw ? JSON.parse(raw) : null;
  };
}

async function listAuthUsers(request) {
  const size = 100;
  const users = [];
  for (let page = 1; ; page++) {
    const result = await request(
      `/auth/v1/admin/users?page=${page}&per_page=${size}`,
    );
    users.push(...result.users);
    if (result.users.length < size) return users;
  }
}

async function seedUsers(client, request, password, recoveryAnswer) {
  const users = await listAuthUsers(request);

  for (const conta of contas) {
    const found = users.filter(
      (user) => user.app_metadata?.libera_demo_ref === conta.ref,
    );
    if (found.length > 1 || (found[0] && found[0].email !== conta.email))
      throw new SeedError('A referência da conta fictícia é ambígua no Auth.');

    const {
      rows: [local],
    } = await client.query(
      'SELECT auth_id, email_normalizado, perfil FROM app.usuario WHERE cadastro_ref = $1',
      [conta.ref],
    );
    if (local) {
      if (
        local.auth_id !== found[0]?.id ||
        local.email_normalizado !== conta.email ||
        local.perfil !== conta.perfil
      )
        throw new SeedError('O vínculo da conta fictícia diverge do Auth.');
      continue;
    }
    if (!found.length && users.some((user) => user.email === conta.email))
      throw new SeedError(
        'O e-mail fictício já pertence a outra identidade no Auth.',
      );

    const identity =
      found[0] ??
      (await request('/auth/v1/admin/users', {
        method: 'POST',
        body: {
          email: conta.email,
          password,
          email_confirm: true,
          app_metadata: { libera_demo_ref: conta.ref },
        },
      }));
    const recoveryHash =
      conta.perfil === 'CLIENTE'
        ? await hash(recoveryAnswer, { algorithm: Algorithm.Argon2id })
        : null;
    await client.query(
      `INSERT INTO app.usuario
        (nome, cpf, email_normalizado, perfil, situacao, auth_id, cadastro_ref,
         pergunta_codigo, resposta_hash, criado_em)
       VALUES ($1, $2, $3, $4, 'ATIVA', $5, $6, $7, $8, now())`,
      [
        conta.nome,
        conta.cpf,
        conta.email,
        conta.perfil,
        identity.id,
        conta.ref,
        recoveryHash ? 'PRIMEIRO_ANIMAL' : null,
        recoveryHash,
      ],
    );
  }
}

async function seedStorage(request) {
  const id = 'comprovantes';
  const buckets = await request('/storage/v1/bucket');
  const bucket = buckets.find((entry) => entry.id === id);
  if (!bucket)
    await request('/storage/v1/bucket', {
      method: 'POST',
      body: { id, name: id, public: false },
    });
  else if (bucket.public)
    await request(`/storage/v1/bucket/${id}`, {
      method: 'PUT',
      body: { public: false },
    });
}

async function seedCatalog(client) {
  const { rows } = await client.query(
    `SELECT codigo, nome, taxa_mensal_bps, vigente_desde
     FROM app.modalidade_versao WHERE versao = $1 AND codigo = ANY($2::text[])`,
    [initialVersion, catalog.map(({ code }) => code)],
  );
  const existing = new Map(rows.map((row) => [row.codigo, row]));
  for (const { code, name, rate } of catalog) {
    const row = existing.get(code);
    if (
      row &&
      (row.nome !== name ||
        row.taxa_mensal_bps !== rate ||
        row.vigente_desde.toISOString() !== initialDate)
    )
      throw new CatalogMismatch(
        `Catálogo divergente: ${code} v${initialVersion}.`,
      );
  }

  for (const { code, name, rate } of catalog) {
    if (existing.has(code)) continue;
    const { rowCount } = await client.query(
      `INSERT INTO app.modalidade_versao (codigo, nome, versao, taxa_mensal_bps, vigente_desde)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (codigo, versao) DO NOTHING`,
      [code, name, initialVersion, rate, initialDate],
    );
    if (rowCount !== 1)
      throw new SeedError(
        'Catálogo alterado durante a carga. Repita a operação para conferir a versão.',
      );
  }
}

async function main() {
  const client = new pg.Client({
    connectionString: required('SEED_DATABASE_URL'),
  });
  const request = supabase(
    required('SUPABASE_URL'),
    required('SUPABASE_SERVICE_ROLE_KEY'),
  );
  const password = required('DEMO_PASSWORD');
  const recoveryAnswer = required('DEMO_RECOVERY_ANSWER');
  if (!/^[a-f0-9]{48}$/.test(recoveryAnswer) || recoveryAnswer === password)
    throw new SeedError('A resposta fictícia deve ser gerada por pnpm dev:up.');
  try {
    await client.connect();
    await client.query('BEGIN');
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('libera-ai:seed', 0))",
    );
    await seedCatalog(client);
    await seedUsers(client, request, password, recoveryAnswer);
    await seedStorage(request);
    await client.query('COMMIT');
    console.log('Carga fictícia e Storage privado conferidos.');
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  const status = /^[A-Z0-9_]+$/.test(error?.code ?? '')
    ? ` (código ${error.code})`
    : '';
  const message = error instanceof SeedError ? ` ${error.message}` : '';
  console.error(`Falha na carga local${status}.${message}`);
  process.exitCode = error instanceof CatalogMismatch ? 42 : 1;
});
