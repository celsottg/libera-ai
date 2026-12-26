import assert from 'node:assert/strict';
import { test } from 'node:test';
import { paraFormData } from '../src/form-data.ts';

test('cada propriedade vira um campo e o arquivo segue como arquivo', async () => {
  const arquivo = new File([new Uint8Array(10)], 'ficticio.pdf', {
    type: 'application/pdf',
  });
  const corpo = paraFormData({
    destino: 'INICIAL',
    categoria: 'RENDA',
    arquivo,
  });

  assert.ok(corpo instanceof FormData);
  assert.deepEqual([...corpo.keys()], ['destino', 'categoria', 'arquivo']);
  assert.equal(corpo.get('destino'), 'INICIAL');
  const enviado = corpo.get('arquivo');
  assert.ok(enviado instanceof File);
  assert.equal(enviado.name, 'ficticio.pdf');
  assert.equal(enviado.type, 'application/pdf');
  assert.equal(enviado.size, 10);
});

test('o corpo resultante é enviado como multipart/form-data', async () => {
  const requisicao = new Request('http://localhost/arquivos-temporarios', {
    method: 'POST',
    body: paraFormData({ destino: 'INICIAL', arquivo: new Blob(['a']) }),
  });

  assert.match(
    requisicao.headers.get('content-type') ?? '',
    /^multipart\/form-data; boundary=/,
  );
});

test('propriedade ausente não vira campo', () => {
  const corpo = paraFormData({ destino: 'INICIAL', itemId: undefined });

  assert.deepEqual([...corpo.keys()], ['destino']);
});
