import { conferirFormato, nomeDoArquivo } from './arquivo';

test.each([
  ['imagem.JPEG', 'image/jpeg', [255, 216, 255]],
  ['imagem.PNG', 'image/png', [137, 80, 78, 71, 13, 10, 26, 10]],
  ['foto.jpg', 'image/jpeg', [255, 216, 255]],
  ['documento.pdf', 'application/pdf', [37, 80, 68, 70, 45]],
] as const)(
  'reconhece %s pelo nome, declaração e assinatura',
  (nome, mime, bytes) => {
    expect(conferirFormato(nome, mime, Uint8Array.from(bytes))).toBe(mime);
    expect(conferirFormato(nome, mime, Uint8Array.of(0))).toBe(
      'CONTEUDO_INVALIDO',
    );
    expect(conferirFormato(nome, 'text/plain', Uint8Array.from(bytes))).toBe(
      'TIPO_NAO_ACEITO',
    );
  },
);

test('retira o caminho dos dois sistemas, controles e normaliza o nome', () => {
  expect(
    nomeDoArquivo('pasta/outra\\  comprovac\u0327a\u0303o\u0007.pdf  '),
  ).toBe('comprovação.pdf');
});

test('recusa assinatura PDF íntegra quando a extensão é PNG', () => {
  expect(
    conferirFormato(
      'a.png',
      'application/pdf',
      Uint8Array.of(37, 80, 68, 70, 45),
    ),
  ).toBe('CONTEUDO_INVALIDO');
});

test('recusa assinatura PNG quando falta o oitavo byte', () => {
  expect(
    conferirFormato(
      'a.png',
      'image/png',
      Uint8Array.of(137, 80, 78, 71, 13, 10, 26),
    ),
  ).toBe('CONTEUDO_INVALIDO');
});
