import { spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import {
  closeSync,
  existsSync,
  linkSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { setTimeout as esperar } from 'node:timers/promises';

const directory = fileURLToPath(new URL('.', import.meta.url));
const root = fileURLToPath(new URL('../..', import.meta.url));
const envFile = resolve(
  process.env.LIBERA_ENV_FILE ?? resolve(directory, '.env'),
);
const secret = () => randomBytes(24).toString('hex');
const label = 'io.libera-ai.local-project';
const legacySecrets = [
  'POSTGRES_PASSWORD',
  'SUPABASE_JWT_SECRET',
  'SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'MIGRATION_DATABASE_URL',
  'API_DATABASE_URL',
  'SEED_DATABASE_URL',
  'DEMO_PASSWORD',
  'DEMO_RECOVERY_ANSWER',
];

const novasChaves = {
  PRE_SESSAO_SECRET: secret,
  IDENTIDADE_SECRET: secret,
  OPERATOR_DATABASE_URL: () =>
    `postgresql://libera_operador:${secret()}@db:5432/postgres`,
};

const comandosOperador = new Map([
  ['provisionar-analista', 'provisionar'],
  ['reconciliar-cadastro', 'reconciliar'],
]);

class LocalError extends Error {}

function processResult(result) {
  if (result.signal) return `sinal ${result.signal}`;
  if (result.error?.code) return `código ${result.error.code}`;
  return `status ${result.status ?? 'indisponível'}`;
}

function run(engine, args, { env, input, capture = false } = {}) {
  return spawnSync(engine, args, {
    cwd: root,
    env,
    input,
    encoding: 'utf8',
    stdio: [
      input === undefined ? 'ignore' : 'pipe',
      capture ? 'pipe' : 'ignore',
      'ignore',
    ],
  });
}

function commandFailure(stage, command, result) {
  return new LocalError(
    `Falha na etapa ${stage}: ${command} (${processResult(result)}).`,
  );
}

function docker(
  args,
  { probe = false, stage = 'preparar redes', ...options } = {},
) {
  const result = run('docker', args, options);
  if (!probe && result.status !== 0)
    throw commandFailure(stage, 'docker', result);
  return result;
}

function verifyNewInstallation(project) {
  const volumes = docker(['volume', 'ls', '--format', '{{.Name}}'], {
    capture: true,
    stage: 'verificar volumes',
  }).stdout.split(/\s+/);
  if (
    ['postgres', 'storage'].some((volume) =>
      volumes.includes(`${project}-supabase_${volume}`),
    )
  )
    throw new LocalError(
      'Há volumes persistentes neste projeto. Restaure o arquivo de ambiente original antes de subir.',
    );
}

function supabaseKey(role, signingKey) {
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const issued = Math.floor(Date.now() / 1000);
  const payload = encode({
    role,
    iss: 'supabase',
    iat: issued,
    exp: issued + 10 * 365 * 86400,
  });
  const message = `${header}.${payload}`;
  const signature = createHmac('sha256', signingKey)
    .update(message)
    .digest('base64url');
  return `${message}.${signature}`;
}

function readLocalEnvironment(create) {
  const secretPath = relative(root, envFile);
  const insideBuild = secretPath !== '..' && !secretPath.startsWith(`..${sep}`);
  const name = basename(envFile);
  if (
    insideBuild &&
    (!/^\.env(?:\..+)?$/.test(name) || name === '.env.example')
  )
    throw new LocalError(
      'Dentro do checkout, LIBERA_ENV_FILE deve usar .env ou .env.* reservado a segredos.',
    );
  if (create && !existsSync(envFile)) {
    const project = process.env.LIBERA_PROJECT ?? 'libera-ai';
    const port = process.env.LIBERA_WEB_PORT ?? '8080';
    validateOptions(project, port);
    verifyNewInstallation(project);
    const signingKey = secret();
    const url = (role) => `postgresql://${role}:${secret()}@db:5432/postgres`;
    const values = {
      LIBERA_PROJECT: project,
      LIBERA_WEB_PORT: port,
      POSTGRES_PASSWORD: secret(),
      SUPABASE_JWT_SECRET: signingKey,
      SUPABASE_ANON_KEY: supabaseKey('anon', signingKey),
      SUPABASE_SERVICE_ROLE_KEY: supabaseKey('service_role', signingKey),
      MIGRATION_DATABASE_URL: `${url('libera_migrador')}?schema=app`,
      API_DATABASE_URL: url('libera_api'),
      SEED_DATABASE_URL: url('libera_seed'),
      DEMO_PASSWORD: secret(),
      DEMO_RECOVERY_ANSWER: secret(),
      ...gerarChaves(Object.keys(novasChaves)),
    };
    const temporary = `${envFile}.${secret()}.tmp`;
    writeFileSync(
      temporary,
      Object.entries(values)
        .map(([key, value]) => `${key}=${value}\n`)
        .join(''),
      { flag: 'wx', mode: 0o600 },
    );
    try {
      linkSync(temporary, envFile);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    } finally {
      unlinkSync(temporary);
    }
  }
  const file = statSync(envFile);
  if (!file.isFile())
    throw new LocalError(
      'Restaure o arquivo de ambiente original como um arquivo regular.',
    );
  if (create && process.platform !== 'win32' && (file.mode & 0o077) !== 0)
    throw new LocalError(
      'Permissões inseguras no arquivo de ambiente. Aplique chmod 600 e repita a subida.',
    );
  const values = parseEnv(readFileSync(envFile, 'utf8'));
  if (create) {
    const missing = [
      'LIBERA_PROJECT',
      'LIBERA_WEB_PORT',
      ...legacySecrets,
    ].find((key) => !values[key]?.trim());
    if (missing)
      throw new LocalError(
        `Restaure o arquivo de ambiente original. Falta ${missing}.`,
      );
  }
  validateOptions(
    values.LIBERA_PROJECT,
    create ? values.LIBERA_WEB_PORT : '8080',
  );
  if (
    process.env.LIBERA_PROJECT &&
    process.env.LIBERA_PROJECT !== values.LIBERA_PROJECT
  )
    throw new LocalError(
      'LIBERA_PROJECT diverge do arquivo de ambiente existente.',
    );
  if (
    create &&
    process.env.LIBERA_WEB_PORT &&
    process.env.LIBERA_WEB_PORT !== values.LIBERA_WEB_PORT
  )
    throw new LocalError(
      'LIBERA_WEB_PORT diverge do arquivo de ambiente existente.',
    );
  if (create) {
    validarChavesAdicionais(values);
    const faltantes = Object.keys(novasChaves).filter(
      (key) => !Object.hasOwn(values, key),
    );
    if (faltantes.length) Object.assign(values, upgradeLocalEnvironment());
  }
  return values;
}

function validarChavesAdicionais(values) {
  for (const key of ['PRE_SESSAO_SECRET', 'IDENTIDADE_SECRET'])
    if (Object.hasOwn(values, key) && values[key].trim().length < 32)
      throw new LocalError(
        `Restaure ${key} no arquivo de ambiente original. O segredo deve ter pelo menos 32 caracteres.`,
      );
  if (
    Object.hasOwn(values, 'OPERATOR_DATABASE_URL') &&
    !values.OPERATOR_DATABASE_URL.trim()
  )
    throw new LocalError(
      'Restaure OPERATOR_DATABASE_URL no arquivo de ambiente original.',
    );
}

function gerarChaves(chaves) {
  return Object.fromEntries(
    chaves.map((chave) => [chave, novasChaves[chave]()]),
  );
}

function upgradeLocalEnvironment() {
  const path = realpathSync(envFile);
  const lock = `${path}.t03.lock`;
  let descriptor;
  try {
    descriptor = openSync(lock, 'wx', 0o600);
  } catch (error) {
    if (error.code === 'EEXIST')
      throw new LocalError(
        `Trava do arquivo de ambiente: ${lock}. Aguarde a atualização em andamento. Remova a trava somente se não houver outro processo dev:up usando este arquivo e repita a subida.`,
      );
    throw error;
  }
  try {
    const file = statSync(path);
    if (
      !file.isFile() ||
      (process.platform !== 'win32' && (file.mode & 0o077) !== 0)
    )
      throw new LocalError(
        'O arquivo de ambiente mudou. Confira as permissões e repita a subida.',
      );
    const previous = readFileSync(path);
    const current = parseEnv(previous.toString('utf8'));
    validarChavesAdicionais(current);
    const faltantes = Object.keys(novasChaves).filter(
      (key) => !Object.hasOwn(current, key),
    );
    if (!faltantes.length) return current;
    if (
      ['LIBERA_PROJECT', 'LIBERA_WEB_PORT', ...legacySecrets].some(
        (key) => !current[key]?.trim(),
      )
    )
      throw new LocalError(
        'O arquivo de ambiente mudou. Restaure o arquivo original antes de subir.',
      );

    const adicionadas = gerarChaves(faltantes);
    const separator = previous.at(-1) === 10 ? '' : '\n';
    const complete = Buffer.concat([
      previous,
      Buffer.from(
        separator +
          Object.entries(adicionadas)
            .map(([key, value]) => `${key}=${value}\n`)
            .join(''),
      ),
    ]);
    const temporary = `${path}.${secret()}.tmp`;
    writeFileSync(temporary, complete, { flag: 'wx', mode: 0o600 });
    try {
      renameSync(temporary, path);
    } finally {
      if (existsSync(temporary)) unlinkSync(temporary);
    }
    return { ...current, ...adicionadas };
  } finally {
    closeSync(descriptor);
    unlinkSync(lock);
  }
}

function validateOptions(project, port) {
  if (!project || !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(project))
    throw new LocalError(
      'LIBERA_PROJECT deve ter de 1 a 48 letras minúsculas, números, hífens ou sublinhados.',
    );
  if (
    !port ||
    !/^\d{1,5}$/.test(port) ||
    Number(port) < 1024 ||
    Number(port) > 65535
  )
    throw new LocalError(
      'LIBERA_WEB_PORT deve ser uma porta entre 1024 e 65535.',
    );
}

async function verificarProxy(porta) {
  const url = `http://127.0.0.1:${porta}/api/v1/contexto`;
  const fim = Date.now() + 20_000;
  while (Date.now() < fim) {
    try {
      const resposta = await fetch(url, {
        signal: AbortSignal.timeout(1000),
        redirect: 'error',
      });
      await resposta.body?.cancel();
      if (
        resposta.status === 200 &&
        resposta.headers.get('content-type')?.includes('application/json')
      )
        return;
    } catch {
      // O proxy ainda pode estar resolvendo o destino após a recriação da API.
    }
    await esperar(500);
  }
  throw new LocalError('Falha ao verificar a API pelo proxy após a subida.');
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const operador = comandosOperador.get(command);
  if (
    (!operador && command !== 'up' && command !== 'down') ||
    (args.length && !(command === 'down' && args.join(' ') === '--volumes'))
  )
    throw new LocalError(
      'Use pnpm dev:up, pnpm dev:down [--volumes] ou um comando de Identidade com dados pelo stdin.',
    );
  if (command === 'down' && !existsSync(envFile)) return;
  if (operador && !existsSync(envFile))
    throw new LocalError('Execute pnpm dev:up antes de operar cadastros.');
  const values = readLocalEnvironment(command === 'up');
  const project = values.LIBERA_PROJECT;
  // O Compose interpola o arquivo até durante down, que não usa credenciais.
  const downDefaults =
    command === 'down'
      ? Object.fromEntries(
          [...legacySecrets, ...Object.keys(novasChaves)].map((name) => [
            name,
            'unused-during-down',
          ]),
        )
      : {};
  const env = {
    ...process.env,
    ...values,
    ...downDefaults,
    API_DOCS_LOCAL: 'true',
    API_TRUST_PROXY_HOPS: '1',
    API_ORIGINS: `http://127.0.0.1:${values.LIBERA_WEB_PORT},http://localhost:${values.LIBERA_WEB_PORT}`,
    LIBERA_WEB_PORT: command === 'down' ? '8080' : values.LIBERA_WEB_PORT,
  };
  const compose = (part, args, options) =>
    docker(
      [
        'compose',
        '--env-file',
        envFile,
        '-p',
        `${project}-${part}`,
        '-f',
        resolve(directory, part, 'compose.yaml'),
        ...args,
      ],
      { env, ...options },
    );
  if (operador) {
    if (!values.OPERATOR_DATABASE_URL)
      throw new LocalError(
        'Execute pnpm dev:up para preparar a credencial do operador.',
      );
    const input = readFileSync(0);
    if (input.byteLength > 16_384)
      throw new LocalError('A entrada excede o limite de 16 KiB.');
    const resultado = compose(
      'back',
      [
        '--profile',
        'tools',
        'run',
        '--rm',
        '--no-deps',
        '-T',
        'operador',
        operador,
      ],
      { input, capture: true, probe: true },
    );
    const saida = resultado.stdout?.trim();
    if (
      /^(ATIVADA|LIBERADA|PRESERVADA|SEM_RESERVA|CAMPO_INVALIDO|CADASTRO_INDISPONIVEL|CADASTRO_EM_CONFERENCIA|SERVICO_INDISPONIVEL|ATIVADA=\d+ LIBERADA=\d+ PRESERVADA=\d+ SEM_RESERVA=\d+)$/.test(
        saida ?? '',
      )
    )
      console.log(saida);
    else if (resultado.status !== 0)
      throw commandFailure(
        'executar comando de Identidade',
        'docker compose',
        resultado,
      );
    else
      throw new LocalError('Resultado do comando de Identidade indisponível.');
    if (resultado.status !== 0) process.exitCode = 1;
    return;
  }
  const services = {
    supabase: ['db', 'auth', 'storage', 'gateway'],
    back: ['api', 'migrate', 'seed'],
    front: ['front'],
  };
  const reportServices = (part) => {
    const meta = compose(
      part,
      ['ps', '--all', '--format', '{{.Service}}|{{.State}}|{{.Health}}'],
      { probe: true, capture: true },
    );
    const allowedStates = [
      'created',
      'running',
      'restarting',
      'removing',
      'paused',
      'exited',
      'dead',
    ];
    const allowedHealth = ['starting', 'healthy', 'unhealthy'];
    for (const [service, state, health] of (meta.stdout ?? '')
      .split('\n')
      .map((line) => line.trim().split('|'))) {
      if (meta.status !== 0 || !services[part].includes(service)) continue;
      const stateLabel = allowedStates.includes(state) ? state : 'indisponível';
      const healthLabel = allowedHealth.includes(health)
        ? health
        : 'indisponível';
      console.error(
        `Serviço ${service}: estado ${stateLabel}, saúde ${healthLabel}.`,
      );
    }
  };
  const runCompose = (stage, part, args, options = {}) => {
    console.log(`Etapa ${stage}.`);
    const result = compose(part, args, { probe: true, ...options });
    if (result.status === 0) return;
    reportServices(part);
    const failure = commandFailure(stage, 'docker compose', result);
    if (stage === 'executar carga' && result.status === 42)
      throw new LocalError(
        `${failure.message} Catálogo divergente. Confira nome, taxa e início de vigência da versão fictícia no banco.`,
      );
    throw failure;
  };

  const networks = [
    { name: `${project}-private`, internal: true },
    { name: `${project}-edge`, internal: false },
  ];
  const managedNetworks = [];
  for (const { name, internal } of networks) {
    const inspect = () =>
      docker(['network', 'inspect', name], { capture: true, probe: true });
    let inspection = inspect();
    if (command === 'up' && inspection.status !== 0) {
      docker([
        'network',
        'create',
        ...(internal ? ['--internal'] : []),
        '--label',
        `${label}=${project}`,
        name,
      ]);
      inspection = inspect();
    }
    if (inspection.status === 0) {
      const [metadata] = JSON.parse(inspection.stdout);
      if (
        metadata.Internal !== internal ||
        metadata.Labels?.[label] !== project
      )
        throw new LocalError(
          `A rede ${name} não pertence a esta instalação local.`,
        );
      managedNetworks.push(name);
    } else if (command === 'up') {
      throw new LocalError(`Não foi possível verificar a rede ${name}.`);
    }
  }

  if (command === 'down') {
    for (const part of ['front', 'back', 'supabase'])
      runCompose('encerrar projeto', part, [
        '--profile',
        'tools',
        'down',
        ...args,
      ]);
    for (const network of managedNetworks) docker(['network', 'rm', network]);
    return;
  }

  const wait = ['up', '-d', '--wait', '--wait-timeout', '180'];
  runCompose('iniciar Supabase', 'supabase', wait);
  const provision = readFileSync(
    resolve(directory, 'supabase/provision.sql'),
    'utf8',
  );
  const rolePasswords = [
    ['libera_migrador', new URL(values.MIGRATION_DATABASE_URL).password],
    ['libera_api', new URL(values.API_DATABASE_URL).password],
    ['libera_seed', new URL(values.SEED_DATABASE_URL).password],
    ['libera_operador', new URL(values.OPERATOR_DATABASE_URL).password],
  ];
  if (rolePasswords.some(([, password]) => !/^[a-f0-9]{48}$/.test(password)))
    throw new LocalError(
      'As senhas PostgreSQL locais devem ser as geradas por pnpm dev:up.',
    );
  const commands = rolePasswords.map(
    ([role, password]) => `ALTER ROLE ${role} PASSWORD '${password}';`,
  );
  runCompose(
    'provisionar banco',
    'supabase',
    [
      'exec',
      '-T',
      'db',
      'psql',
      '-Xq',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'supabase_admin',
      '-d',
      'postgres',
    ],
    {
      input: ['BEGIN;', provision, ...commands, 'COMMIT;'].join('\n'),
    },
  );

  const buildEngine = process.env.LIBERA_BUILD_ENGINE ?? 'docker';
  if (buildEngine === 'podman') {
    for (const [part, image, target] of [
      ['back', 'api', 'api'],
      ['back', 'db-tools', 'db-tools'],
      ['front', 'front'],
    ]) {
      console.log(`Etapa construir imagens (${image}).`);
      const build = run('podman', [
        'build',
        '--layers',
        '--format',
        'docker',
        '-f',
        resolve(directory, part, 'Dockerfile'),
        ...(target ? ['--target', target] : []),
        '-t',
        `localhost/${project}-${image}:dev`,
        '.',
      ]);
      if (build.status !== 0)
        throw commandFailure('construir imagens', 'podman build', build);
    }
  } else if (buildEngine === 'docker') {
    runCompose('construir imagens', 'back', [
      '--profile',
      'tools',
      'build',
      'api',
      'migrate',
    ]);
    runCompose('construir imagens', 'front', ['build', 'front']);
  } else {
    throw new LocalError('LIBERA_BUILD_ENGINE deve ser docker ou podman.');
  }

  runCompose('migrar banco', 'back', ['run', '--rm', '--no-deps', 'migrate']);
  runCompose('executar carga', 'back', ['run', '--rm', '--no-deps', 'seed']);
  runCompose('iniciar API', 'back', [...wait, '--no-build', 'api']);
  runCompose('iniciar web', 'front', [...wait, '--no-build', 'front']);
  await verificarProxy(values.LIBERA_WEB_PORT);
  console.log(
    `Libera Aí disponível em http://127.0.0.1:${values.LIBERA_WEB_PORT}/`,
  );
}

try {
  await main();
} catch (error) {
  console.error(
    error instanceof LocalError
      ? error.message
      : `Falha ao preparar a instalação local (${/^[A-Z0-9_]+$/.test(error?.code ?? '') ? error.code : 'erro inesperado'}).`,
  );
  process.exitCode = 1;
}
