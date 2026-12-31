import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createConnection, createServer } from 'node:net';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { setTimeout as esperar } from 'node:timers/promises';
import { startPostgres } from '../support/postgres.mjs';

const apiRequire = createRequire(resolve('apps/api/package.json'));
process.env.TS_NODE_PROJECT = resolve('apps/api/tsconfig.json');
apiRequire('ts-node/register');
const { criarPrisma } = apiRequire('./src/modules/identidade/infra/prisma.ts');

test('a consulta Prisma termina quando uma conexão aberta para de responder', async () => {
  const banco = await startPostgres();
  const url = new URL(banco.apiUrl);
  const conexoes = new Set();
  const prazo = new AbortController();
  let repassar = true;
  let prisma;
  const proxy = createServer((entrada) => {
    const saida = createConnection(Number(url.port), url.hostname);
    conexoes.add(entrada);
    conexoes.add(saida);
    entrada.on('error', () => saida.destroy());
    saida.on('error', () => entrada.destroy());
    entrada.on('close', () => saida.destroy());
    saida.on('close', () => entrada.destroy());
    entrada.pipe(saida);
    saida.on('data', (dados) => {
      if (repassar) entrada.write(dados);
    });
  });
  try {
    proxy.listen(0, '127.0.0.1');
    await once(proxy, 'listening');
    const destino = new URL(url);
    destino.hostname = '127.0.0.1';
    destino.port = String(proxy.address().port);
    prisma = criarPrisma(destino.href);
    await prisma.$queryRaw`SELECT 1`;
    repassar = false;
    await assert.rejects(
      Promise.race([
        prisma.$queryRaw`SELECT 1`,
        esperar(6000, undefined, { signal: prazo.signal }).then(() =>
          assert.fail('A consulta ainda estava pendente após 6 s'),
        ),
      ]),
      /Query read timeout/i,
    );
  } finally {
    prazo.abort();
    for (const conexao of conexoes) conexao.destroy();
    proxy.close();
    await prisma?.$disconnect();
    await banco.stop();
  }
});
