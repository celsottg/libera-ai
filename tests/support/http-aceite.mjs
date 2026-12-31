import { request } from 'node:http';
import { text } from 'node:stream/consumers';

export function solicitarHttp(
  port,
  path,
  { method = 'GET', headers, body } = {},
) {
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        agent: false,
        headers: {
          ...headers,
          ...(body === undefined
            ? {}
            : { 'Content-Length': Buffer.byteLength(body) }),
        },
      },
      (res) => {
        text(res).then(
          (body) =>
            resolve({ status: res.statusCode, headers: res.headers, body }),
          reject,
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}
