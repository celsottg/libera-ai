import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { solicitarHttp } from '../support/http-aceite.mjs';

test('cada requisição do aceite abre uma conexão nova', async () => {
  const conexoes = new Set();
  const servidor = createServer({ keepAliveTimeout: 4_000 }, (req, res) => {
    conexoes.add(req.socket);
    if (req.method === 'DELETE') {
      res.writeHead(204).end();
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Set-Cookie': ['sessao=ficticia; Path=/api', 'preSessao=; Max-Age=0'],
    });
    res.end('{"ok":true}');
  });
  try {
    servidor.listen(0, '127.0.0.1');
    await once(servidor, 'listening');
    const { port } = servidor.address();

    const primeira = await solicitarHttp(port, '/');
    assert.equal(primeira.status, 200);
    assert.equal(primeira.headers['content-type'], 'application/json');
    assert.deepEqual(primeira.headers['set-cookie'], [
      'sessao=ficticia; Path=/api',
      'preSessao=; Max-Age=0',
    ]);
    assert.deepEqual(JSON.parse(primeira.body), { ok: true });

    // As subidas do aceite bloqueiam o event loop durante chamadas síncronas.
    const espera = new Int32Array(new SharedArrayBuffer(4));
    await setImmediate();
    Atomics.wait(espera, 0, 0, 30);
    const segunda = await solicitarHttp(port, '/api/sessao', {
      method: 'DELETE',
    });
    assert.equal(segunda.status, 204);
    assert.equal(segunda.body, '');

    await setImmediate();
    await solicitarHttp(port, '/');
    assert.equal(conexoes.size, 3);
  } finally {
    servidor.close();
    servidor.closeAllConnections();
  }
});
