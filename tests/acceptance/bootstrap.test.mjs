import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  closeSync,
  existsSync,
  mkdtempSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { parseEnv } from 'node:util';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { solicitarHttp } from '../support/http-aceite.mjs';
import { verificarIdentidadeT05 } from './t05-auth-helper.mjs';
import { verificarJornadaWebT06 } from './t06-web-helper.mjs';
import { verificarJornadaWebT08 } from './t08-web-helper.mjs';
import { verificarJornadaWebT09 } from './t09-web-helper.mjs';
import { verificarLimpezaStorageT08 } from './t08-storage-helper.mjs';

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });

const imageExists = (engine, tag, env) => {
  try {
    execFileSync(engine, ['image', 'inspect', tag], { env, stdio: 'ignore' });
    return true;
  } catch (error) {
    if (error.status === 1 || (engine === 'podman' && error.status === 125))
      return false;
    // eslint-disable-next-line preserve-caught-error -- subprocess output may contain secrets.
    throw new Error('Falha ao verificar imagem isolada');
  }
};

test(
  'subida real repetida preserva identidades e disponibiliza web e API',
  { timeout: 1920000 },
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'libera-acceptance-'));
    const envFile = join(dir, '.env');
    const project = `liberatest${randomBytes(6).toString('hex')}`;
    const port = await freePort();
    const env = {
      ...process.env,
      LIBERA_PROJECT: project,
      LIBERA_ENV_FILE: envFile,
      LIBERA_WEB_PORT: String(port),
    };
    const run = (command, args, input) => {
      const errorPath = join(dir, 'diagnostic');
      const fd = command === 'pnpm' ? openSync(errorPath, 'w', 0o600) : null;
      try {
        return execFileSync(command, args, {
          env,
          encoding: 'utf8',
          input,
          stdio: [
            input === undefined ? 'ignore' : 'pipe',
            command === 'pnpm' ? 'ignore' : 'pipe',
            fd ?? 'ignore',
          ],
          timeout: command === 'pnpm' ? 900000 : 120000,
        });
      } catch (error) {
        const status = Number.isInteger(error.status)
          ? `status ${error.status}`
          : error.signal
            ? `sinal ${error.signal}`
            : `código ${error.code ?? 'indisponível'}`;
        let diagnostic = '';
        if (fd !== null) {
          const lines = readFileSync(errorPath, 'utf8').split('\n');
          diagnostic = lines
            .filter(
              (line) =>
                /^Falha na etapa [a-zA-ZÀ-ÿ ]+: (?:docker|docker compose|podman) \((?:status \d+|sinal SIG[A-Z]+|código [A-Z0-9_]+)\)\.(?: Catálogo divergente\. Confira nome, taxa e início de vigência da versão fictícia no banco\.)?$/.test(
                  line,
                ) ||
                /^Serviço (?:db|auth|storage|gateway|api|front|migrate|seed): estado (?:running|exited|created|restarting|removing|dead|paused|indisponível), saúde (?:healthy|unhealthy|starting|none|indisponível)\.$/.test(
                  line,
                ),
            )
            .join('\n');
        }
        const stage =
          command === 'pnpm'
            ? 'subida'
            : input
              ? ({
                  21: 'login',
                  22: 'Storage autorizado',
                  23: 'Storage público',
                }[error.status] ?? 'subprocesso')
              : 'consulta do ambiente';
        // eslint-disable-next-line preserve-caught-error -- raw subprocess errors may contain secrets.
        throw new Error(
          `${stage}: ${status}${diagnostic ? `\n${diagnostic}` : ''}`,
        );
      } finally {
        if (fd !== null) {
          closeSync(fd);
          rmSync(errorPath, { force: true });
        }
      }
    };
    const snapshot = () =>
      JSON.parse(
        run('docker', [
          'compose',
          '--env-file',
          envFile,
          '-p',
          `${project}-supabase`,
          '-f',
          'infra/docker/supabase/compose.yaml',
          'exec',
          '-T',
          'db',
          'psql',
          '-U',
          'postgres',
          '-d',
          'postgres',
          '-At',
          '-c',
          `SELECT json_build_object(
            'users', (SELECT COALESCE(json_agg(row_to_json(u) ORDER BY email_normalizado), '[]'::json)
              FROM (SELECT id,auth_id,email_normalizado,perfil,situacao FROM app.usuario) u),
            'catalog', (SELECT COALESCE(json_agg(row_to_json(m) ORDER BY codigo), '[]'::json)
              FROM (SELECT id,codigo,versao,taxa_mensal_bps FROM app.modalidade_versao current_version
                WHERE vigente_desde <= now() AND NOT EXISTS (
                  SELECT 1 FROM app.modalidade_versao newer
                  WHERE newer.codigo=current_version.codigo AND newer.vigente_desde <= now()
                    AND newer.vigente_desde > current_version.vigente_desde)) m),
            'catalog_total', (SELECT count(*) FROM app.modalidade_versao),
            'auth', (SELECT COALESCE(json_agg(row_to_json(a) ORDER BY email), '[]'::json)
              FROM (SELECT id,email FROM auth.users) a),
            'migration_count', (SELECT count(*) FROM app._prisma_migrations),
            'migration_finished', (SELECT max(finished_at) FROM app._prisma_migrations),
            'migration_unfinished', (SELECT count(*) FROM app._prisma_migrations
              WHERE finished_at IS NULL OR rolled_back_at IS NOT NULL)
          )`,
        ]),
      );
    const recoveryState = () =>
      JSON.parse(
        run('docker', [
          'compose',
          '--env-file',
          envFile,
          '-p',
          `${project}-supabase`,
          '-f',
          'infra/docker/supabase/compose.yaml',
          'exec',
          '-T',
          'db',
          'psql',
          '-U',
          'postgres',
          '-d',
          'postgres',
          '-At',
          '-c',
          `SELECT COALESCE(json_agg(row_to_json(u) ORDER BY email_normalizado), '[]'::json)
       FROM (SELECT email_normalizado, perfil, pergunta_codigo, resposta_hash FROM app.usuario) u`,
        ]),
      );
    let originalError;
    try {
      run('pnpm', ['dev:up']);
      const first = snapshot();
      assert.ok(first.migration_count > 0);
      assert.equal(first.migration_unfinished, 0);
      const compose = (part, ...args) =>
        run('docker', [
          'compose',
          '--env-file',
          envFile,
          '-p',
          `${project}-${part}`,
          '-f',
          `infra/docker/${part}/compose.yaml`,
          ...args,
        ]);
      const containerInfo = (part, service) => {
        const id = compose(part, 'ps', '-q', service).trim();
        assert.ok(id, `serviço ${service} deve estar ativo`);
        return JSON.parse(run('docker', ['inspect', id]))[0];
      };
      const api = containerInfo('back', 'api');
      const front = containerInfo('front', 'front');
      assert.deepEqual(Object.keys(front.NetworkSettings.Networks).sort(), [
        `${project}-edge`,
      ]);
      assert.deepEqual(
        Object.keys(api.NetworkSettings.Networks).sort(),
        [`${project}-edge`, `${project}-private`].sort(),
      );
      assert.ok(
        !front.Config.Env.some((entry) =>
          /^(?:API_DATABASE_URL|MIGRATION_DATABASE_URL|SEED_DATABASE_URL|SUPABASE_SERVICE_ROLE_KEY|DEMO_PASSWORD)=/.test(
            entry,
          ),
        ),
      );
      const privateNetwork = JSON.parse(
        run('docker', ['network', 'inspect', `${project}-private`]),
      )[0];
      assert.equal(privateNetwork.Internal, true);
      assert.ok(
        Object.values(api.NetworkSettings.Ports ?? {}).every(
          (bindings) => !bindings?.length,
        ),
      );

      assert.ok(
        Date.parse(first.migration_finished) <= Date.parse(api.State.StartedAt),
      );
      assert.ok(
        !api.Config.Env.some((entry) =>
          entry.startsWith('MIGRATION_DATABASE_URL='),
        ),
      );
      assert.ok(
        api.Config.Env.some((entry) => entry.startsWith('API_DATABASE_URL=')),
      );
      const currentUser = compose(
        'back',
        'exec',
        '-T',
        'api',
        'node',
        '-e',
        `const { Client } = require('pg');
         (async () => { const db = new Client({ connectionString: process.env.API_DATABASE_URL });
           await db.connect(); const result = await db.query('SELECT current_user');
           process.stdout.write(result.rows[0].current_user); await db.end();
         })().catch(() => process.exit(1));`,
      );
      assert.equal(currentUser.trim(), 'libera_api');

      for (const service of ['db', 'auth', 'storage', 'gateway']) {
        const info = containerInfo('supabase', service);
        assert.ok(
          Object.values(info.NetworkSettings.Ports ?? {}).every(
            (bindings) => !bindings?.length,
          ),
          `${service} publicou porta`,
        );
        assert.deepEqual(Object.keys(info.NetworkSettings.Networks), [
          `${project}-private`,
        ]);
      }
      assert.ok(
        Object.hasOwn(api.NetworkSettings.Networks, `${project}-private`),
      );
      assert.equal(first.users.length, 3);
      assert.equal(first.auth.length, 3);
      assert.ok(first.users.every((user) => user.situacao === 'ATIVA'));
      assert.equal(first.catalog.length, 3);
      const recovery = recoveryState();
      const customer = recovery.find((user) => user.perfil === 'CLIENTE');
      assert.ok(
        customer?.pergunta_codigo === 'PRIMEIRO_ANIMAL',
        'pergunta de recuperação do cliente',
      );
      assert.ok(
        customer?.resposta_hash?.startsWith('$argon2id$'),
        'resposta do cliente deve usar Argon2id',
      );
      assert.ok(
        recovery
          .filter((user) => user.perfil === 'ANALISTA')
          .every(
            (user) =>
              user.pergunta_codigo === null && user.resposta_hash === null,
          ),
        'analistas iniciam sem pergunta ou resposta',
      );
      const secrets = parseEnv(readFileSync(envFile, 'utf8'));
      if (process.platform === 'linux')
        assert.ok(
          (statSync(envFile).mode & 0o777) === 0o600,
          'arquivo local deve ter modo 0600',
        );
      assert.ok(
        /^[a-f0-9]{48}$/.test(secrets.DEMO_RECOVERY_ANSWER ?? ''),
        'resposta de demonstração gerada por instalação',
      );
      assert.ok(
        secrets.DEMO_RECOVERY_ANSWER !== secrets.DEMO_PASSWORD,
        'resposta deve ser distinta da senha',
      );
      const argon2 = createRequire(
        new URL('../../apps/api/package.json', import.meta.url),
      )('@node-rs/argon2');
      assert.ok(
        await argon2.verify(
          customer.resposta_hash,
          secrets.DEMO_RECOVERY_ANSWER,
        ),
        'resposta gerada deve verificar o hash',
      );

      assert.deepEqual(first.users.map((u) => u.perfil).sort(), [
        'ANALISTA',
        'ANALISTA',
        'CLIENTE',
      ]);
      for (const user of first.users)
        assert.equal(
          user.auth_id,
          first.auth.find((a) => a.email === user.email_normalizado)?.id,
        );
      assert.deepEqual(
        first.catalog.map(({ codigo, versao, taxa_mensal_bps }) => [
          codigo,
          versao,
          taxa_mensal_bps,
        ]),
        [
          ['CONSIGNADO', 1, 80],
          ['PESSOAL', 1, 100],
          ['VEICULOS', 1, 120],
        ],
      );
      const password = parseEnv(readFileSync(envFile, 'utf8')).DEMO_PASSWORD;
      assert.ok(password);
      const authCheck = `const fs = require('node:fs');
        (async () => {
          const password = fs.readFileSync(0, 'utf8');
          const base = process.env.SUPABASE_URL;
          const anon = process.env.SUPABASE_ANON_KEY;
          const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
          for (const email of ['cliente@example.test', 'analista1@example.test', 'analista2@example.test']) {
            const response = await fetch(base + '/auth/v1/token?grant_type=password', {
              method: 'POST', headers: { 'Content-Type': 'application/json', apikey: anon },
              body: JSON.stringify({email, password})
            });
            if (!response.ok) process.exit(21);
            const body = await response.json();
            if (!body.access_token || body.user?.email !== email) process.exit(21);
          }
          const bucketUrl = base + '/storage/v1/bucket/comprovantes';
          const authorized = await fetch(bucketUrl, { headers: { apikey: service, authorization: 'Bearer ' + service } });
          if (!authorized.ok || (await authorized.json()).public !== false) process.exit(22);
          const objectUrl = base + '/storage/v1/object/comprovantes/acceptance-check.txt';
          const serviceHeaders = { apikey: service, authorization: 'Bearer ' + service };
          const uploaded = await fetch(objectUrl, { method: 'POST', headers: {...serviceHeaders, 'Content-Type': 'text/plain'}, body: 'fixture' });
          if (!uploaded.ok) process.exit(22);
          const read = await fetch(objectUrl, { headers: serviceHeaders });
          if (!read.ok || await read.text() !== 'fixture') process.exit(22);
          const anonymous = await fetch(base + '/storage/v1/object/public/comprovantes/acceptance-check.txt', { headers: { apikey: anon } });
          if (![400, 401, 403, 404].includes(anonymous.status)) process.exit(23);
          const removed = await fetch(objectUrl, { method: 'DELETE', headers: serviceHeaders });
          if (!removed.ok) process.exit(22);
        })().catch(() => process.exit(1));`;
      const verifyAuthAndStorage = () =>
        run(
          'docker',
          [
            'compose',
            '--env-file',
            envFile,
            '-p',
            `${project}-back`,
            '-f',
            'infra/docker/back/compose.yaml',
            'exec',
            '-T',
            'api',
            'node',
            '-e',
            authCheck,
          ],
          password,
        );
      verifyAuthAndStorage();
      assert.equal((await solicitarHttp(port, '/')).status, 200);
      const apiResponse = await solicitarHttp(port, '/api/');
      assert.equal(apiResponse.status, 404);
      const apiBody = JSON.parse(apiResponse.body);
      assert.equal(apiBody.codigo, 'NAO_ENCONTRADO');
      const rawGet = (path) => solicitarHttp(port, path);
      for (const path of [
        '/api/saude',
        '/api/saude/',
        '/api/SAUDE',
        '/api//saude',
        '/api/%73aude',
        '/api/v1/../saude',
      ]) {
        const resposta = await rawGet(path);
        assert.equal(resposta.status, 404, path);
        assert.match(resposta.headers['content-type'], /text\/html/, path);
      }
      const naoBloqueada = await rawGet('/api/saudex');
      assert.equal(naoBloqueada.status, 404);
      assert.equal(JSON.parse(naoBloqueada.body).codigo, 'NAO_ENCONTRADO');
      const saudeInterna = () =>
        JSON.parse(
          compose(
            'back',
            'exec',
            '-T',
            'api',
            'node',
            '-e',
            `fetch('http://127.0.0.1:3000/api/saude').then(async r => console.log(JSON.stringify({status:r.status,body:await r.json()}))).catch(() => process.exit(1))`,
          ),
        );
      assert.equal(saudeInterna().status, 200);
      compose('supabase', 'stop', 'db');
      try {
        const indisponivel = saudeInterna();
        assert.equal(indisponivel.status, 503);
        assert.equal(indisponivel.body.codigo, 'SERVICO_INDISPONIVEL');
        assert.equal(containerInfo('back', 'api').State.Running, true);
      } finally {
        compose('supabase', 'start', 'db');
      }
      let recuperada = false;
      for (let tentativa = 0; tentativa < 30; tentativa++) {
        if (saudeInterna().status === 200) {
          recuperada = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      assert.ok(recuperada, 'OP1 deve recuperar após reinício do banco');
      run('pnpm', ['dev:up']);
      assert.deepEqual(snapshot(), first);
      verifyAuthAndStorage();
      const repeatedSecrets = parseEnv(readFileSync(envFile, 'utf8'));
      assert.ok(
        repeatedSecrets.DEMO_RECOVERY_ANSWER === secrets.DEMO_RECOVERY_ANSWER &&
          repeatedSecrets.DEMO_PASSWORD === secrets.DEMO_PASSWORD,
        'repetição preserva segredos da instalação',
      );
      if (process.platform === 'linux')
        assert.ok(
          (statSync(envFile).mode & 0o777) === 0o600,
          'arquivo local mantém modo 0600',
        );
      const repeatedRecovery = recoveryState();
      assert.ok(
        recovery.length === repeatedRecovery.length &&
          recovery.every(
            (user, index) =>
              user.email_normalizado ===
                repeatedRecovery[index].email_normalizado &&
              user.pergunta_codigo ===
                repeatedRecovery[index].pergunta_codigo &&
              user.resposta_hash === repeatedRecovery[index].resposta_hash,
          ),
        'repetição preserva perguntas e hashes de recuperação',
      );
      const sql = (query) =>
        compose(
          'supabase',
          'exec',
          '-T',
          'db',
          'psql',
          '-U',
          'supabase_admin',
          '-d',
          'postgres',
          '-At',
          '-v',
          'ON_ERROR_STOP=1',
          '-c',
          query,
        );
      const seedDivergence = [];
      for (const fixture of [
        {
          set: "nome='Nome divergente'",
          check: "nome='Nome divergente'",
          restore: "nome='Crédito pessoal'",
        },
        {
          set: 'taxa_mensal_bps=999',
          check: 'taxa_mensal_bps=999',
          restore: 'taxa_mensal_bps=100',
        },
        {
          set: "vigente_desde='2030-01-01T00:00:00Z'",
          check: "vigente_desde='2030-01-01T00:00:00Z'::timestamptz",
          restore: "vigente_desde='2025-01-01T00:00:00Z'",
        },
      ]) {
        try {
          sql(
            `UPDATE app.modalidade_versao SET ${fixture.set} WHERE codigo='PESSOAL' AND versao=1`,
          );
          const result = spawnSync(
            'docker',
            [
              'compose',
              '--env-file',
              envFile,
              '-p',
              `${project}-back`,
              '-f',
              'infra/docker/back/compose.yaml',
              'run',
              '--rm',
              '--no-deps',
              'seed',
            ],
            { env, encoding: 'utf8', timeout: 120000 },
          );
          seedDivergence.push({
            rejected:
              Number.isInteger(result.status) &&
              result.status !== 0 &&
              result.signal === null,
            diagnostic: /Catálogo divergente/.test(
              `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
            ),
            preserved:
              sql(
                `SELECT (${fixture.check}) FROM app.modalidade_versao WHERE codigo='PESSOAL' AND versao=1`,
              ).trim() === 't',
          });
        } finally {
          sql(
            `UPDATE app.modalidade_versao SET ${fixture.restore} WHERE codigo='PESSOAL' AND versao=1`,
          );
        }
      }
      const savedEnv = join(dir, 'original-env');
      let missingEnv;
      renameSync(envFile, savedEnv);
      try {
        const result = spawnSync('pnpm', ['dev:up'], {
          env,
          encoding: 'utf8',
          timeout: 900000,
        });
        missingEnv = {
          rejected:
            Number.isInteger(result.status) &&
            result.status !== 0 &&
            result.signal === null,
          noReplacement: !existsSync(envFile),
          diagnostic: /Restaure o arquivo de ambiente original/.test(
            `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
          ),
        };
      } finally {
        if (existsSync(envFile)) rmSync(envFile);
        renameSync(savedEnv, envFile);
      }
      let dataPreserved = false;
      try {
        dataPreserved =
          JSON.stringify(snapshot()) === JSON.stringify(first) &&
          JSON.stringify(recoveryState()) === JSON.stringify(recovery);
      } catch {
        /* assert only the safe boolean */
      }
      assert.deepEqual(
        { seedDivergence, missingEnv, dataPreserved },
        {
          seedDivergence: Array.from({ length: 3 }, () => ({
            rejected: true,
            diagnostic: true,
            preserved: true,
          })),
          missingEnv: { rejected: true, noReplacement: true, diagnostic: true },
          dataPreserved: true,
        },
        'catálogo divergente e perda de ambiente devem ser recusados sem alterar dados',
      );
      const operadorT05 = (comando, dados) => {
        const resultado = spawnSync('pnpm', [comando], {
          env,
          input: JSON.stringify(dados),
          encoding: 'utf8',
          timeout: 120000,
        });
        assert.equal(resultado.status, 0, 'comando operacional deve concluir');
        const saida = `${resultado.stdout ?? ''}\n${resultado.stderr ?? ''}`;
        for (const valor of Object.values(dados))
          assert.ok(
            !saida.includes(valor),
            'comando não deve imprimir dados recebidos',
          );
      };
      const criarIdentidadeT05 = (dados) =>
        run(
          'docker',
          [
            'compose',
            '--env-file',
            envFile,
            '-p',
            `${project}-back`,
            '-f',
            'infra/docker/back/compose.yaml',
            'exec',
            '-T',
            'api',
            'node',
            '-e',
            `const fs = require('node:fs');
         (async () => {
           const d = JSON.parse(fs.readFileSync(0, 'utf8'));
           const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
           const r = await fetch(process.env.SUPABASE_URL + '/auth/v1/admin/users', {
             method: 'POST', headers: { 'Content-Type': 'application/json', apikey: key, Authorization: 'Bearer ' + key },
             body: JSON.stringify({ email: d.email, password: d.senha, email_confirm: true, app_metadata: { cadastro_ref: d.cadastroRef } }),
           });
           if (!r.ok) process.exit(1);
         })().catch(() => process.exit(1));`,
          ],
          JSON.stringify(dados),
        );
      try {
        await verificarIdentidadeT05(
          port,
          () =>
            compose('supabase', 'logs', '--no-color', 'db', 'auth', 'gateway') +
            compose('back', 'logs', '--no-color', 'api'),
          operadorT05,
          sql,
          criarIdentidadeT05,
        );
        await verificarJornadaWebT06(
          port,
          () =>
            compose('supabase', 'logs', '--no-color', 'db', 'auth', 'gateway') +
            compose('back', 'logs', '--no-color', 'api') +
            compose('front', 'logs', '--no-color', 'front'),
        );
        const enderecoT09 = await verificarJornadaWebT08(port);
        await verificarJornadaWebT09(port, password, enderecoT09);
        verificarLimpezaStorageT08(compose);
      } catch (erro) {
        const saude = saudeInterna().status;
        const proxy = (await rawGet('/api/saudex')).status;
        erro.message += `; prontidão interna ${saude}, proxy ${proxy}`;
        throw erro;
      }
    } catch (error) {
      originalError = error;
    } finally {
      try {
        run('node', ['infra/docker/dev.mjs', 'down', '--volumes']);
        for (const image of ['api', 'front', 'db-tools']) {
          const tag = `localhost/${project}-${image}:dev`;
          const engine =
            env.LIBERA_BUILD_ENGINE === 'podman' ? 'podman' : 'docker';
          if (!imageExists(engine, tag, env)) continue;
          run(engine, ['image', 'rm', tag]);
        }
        rmSync(dir, { recursive: true, force: true });
      } catch (cleanupError) {
        if (originalError)
          originalError.message += `; limpeza falhou (arquivo ${envFile})`;
        else originalError = cleanupError;
      }
    }
    if (originalError) throw originalError;
  },
);

test(
  'nginx substitui X-Forwarded-For e bloqueia OP1; reversão falha',
  { timeout: 120000 },
  async () => {
    const suffix = randomBytes(5).toString('hex');
    const network = `liberaqa-${suffix}`;
    const upstream = `liberaqa-api-${suffix}`;
    const front = `liberaqa-front-${suffix}`;
    const dir = mkdtempSync(join(tmpdir(), 'libera-nginx-'));
    const template = join(dir, 'default.conf.template');
    const port = await freePort();
    const docker = (...args) =>
      execFileSync('docker', args, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      }).trim();
    const atual = readFileSync(
      'infra/docker/front/default.conf.template',
      'utf8',
    );
    const anterior = atual
      .replace(
        / {4}location ~\* \^\/api\/saude\/\*\$ \{\n {8}return 404;\n {4}\}\n\n/,
        '',
      )
      .replace('        proxy_set_header X-Forwarded-For $remote_addr;\n', '');
    assert.notEqual(anterior, atual, 'a reversão deve remover as regras');
    async function observar(configuracao) {
      writeFileSync(template, configuracao, { mode: 0o644 });
      docker(
        'run',
        '-d',
        '--name',
        front,
        '--network',
        network,
        '-p',
        `127.0.0.1:${port}:80`,
        '-e',
        'NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1',
        '-v',
        `${template}:/etc/nginx/templates/default.conf.template:ro`,
        'nginx:1.31.3-alpine',
      );
      try {
        let pronta = false;
        for (let i = 0; i < 50; i++) {
          try {
            await solicitarHttp(port, '/api/saudex');
            pronta = true;
            break;
          } catch {
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
        }
        assert.ok(pronta, 'nginx inicia para o ensaio');
        const ler = async (valor) => {
          const resposta = await solicitarHttp(port, '/api/saudex', {
            headers: { 'X-Forwarded-For': valor },
          });
          return JSON.parse(resposta.body);
        };
        const a = await ler('192.0.2.1');
        const b = await ler('192.0.2.2');
        return {
          substituido:
            !!a.ip &&
            a.ip === b.ip &&
            a.ip !== '192.0.2.1' &&
            b.ip !== '192.0.2.2',
          saude: (await solicitarHttp(port, '/api/saude')).status,
        };
      } finally {
        docker('rm', '-f', front);
      }
    }
    try {
      docker('network', 'create', network);
      docker(
        'run',
        '-d',
        '--name',
        upstream,
        '--network',
        network,
        '--network-alias',
        'api',
        'node:24-bookworm-slim',
        'node',
        '-e',
        `require('http').createServer((req,res)=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ip:req.headers['x-forwarded-for']}))}).listen(3000,'0.0.0.0')`,
      );
      const presente = await observar(atual);
      assert.equal(presente.substituido, true);
      assert.equal(presente.saude, 404);
      const regressao = await observar(anterior);
      assert.equal(regressao.substituido, false);
      assert.equal(regressao.saude, 200);
    } finally {
      for (const nome of [front, upstream])
        try {
          docker('rm', '-f', nome);
        } catch {
          /* recurso pode não ter sido criado */
        }
      try {
        docker('network', 'rm', network);
      } catch {
        /* rede pode não ter sido criada */
      }
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
