import { hkdfSync, createDecipheriv } from 'node:crypto';
import { ReferenciasCifradas } from './referencias';

test('referência autenticada é opaca e exige texto base64url canônico', () => {
  const referencias = new ReferenciasCifradas(
    'segredo-ficticio-de-teste-de-referencia',
  );
  const arquivo = {
    titularId: '1',
    destino: {
      tipo: 'INICIAL',
      chaveEnvio: 'b7c0caef-2b47-4ced-82db-42b2be4c8080',
      categoria: 'RENDA',
    },
    objeto: 'envios/exemplo',
    sha256: '0'.repeat(64),
    tipoMime: 'application/pdf',
    tamanhoBytes: 100,
    nomeOriginal: 'renda.pdf',
    enviadoEm: 1000,
    expiraEm: 2000,
  } as const;
  const ref = referencias.emitir(arquivo);
  const envelope = Buffer.from(ref, 'base64url');
  const finalidade = 'libera-ai/solicitacoes/v1/referencia-arquivo';
  const chave = Buffer.from(
    hkdfSync(
      'sha256',
      'segredo-ficticio-de-teste-de-referencia',
      '',
      finalidade,
      32,
    ),
  );
  const leitor = createDecipheriv(
    'aes-256-gcm',
    chave,
    envelope.subarray(0, 12),
  );
  leitor.setAAD(Buffer.from(finalidade));
  leitor.setAuthTag(envelope.subarray(12, 28));
  expect(
    JSON.parse(
      Buffer.concat([
        leitor.update(envelope.subarray(28)),
        leitor.final(),
      ]).toString(),
    ),
  ).toEqual(arquivo);
  expect(referencias.abrir(ref)).toEqual(arquivo);
  expect(referencias.emitir(arquivo)).not.toBe(ref);
  expect(Buffer.from(ref, 'base64url').includes(arquivo.objeto)).toBe(false);
  expect(referencias.abrir(ref + '=')).toBeNull();
  expect(referencias.abrir(ref + '\n')).toBeNull();
  const comPreenchimento = [
    ref,
    referencias.emitir({ ...arquivo, nomeOriginal: 'renda_.pdf' }),
  ].find((token) => token.length % 4 !== 0)!;
  const alfabeto =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const final = alfabeto.indexOf(comPreenchimento.at(-1)!);
  const alias = comPreenchimento.slice(0, -1) + alfabeto[final ^ 1];
  expect(Buffer.from(alias, 'base64url')).toEqual(
    Buffer.from(comPreenchimento, 'base64url'),
  );
  expect(referencias.abrir(alias)).toBeNull();

  const modificado = Buffer.from(ref, 'base64url');
  modificado[25] = modificado.readUInt8(25) ^ 1;
  expect(referencias.abrir(modificado.toString('base64url'))).toBeNull();
});
