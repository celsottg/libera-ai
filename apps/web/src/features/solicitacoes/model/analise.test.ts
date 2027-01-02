import { expect, test } from 'vitest';
import { tempoVisivelMs, validarJustificativa } from './analise';

test('adiciona ao tempo ativo só o que passou desde a leitura e absorve recuos', () => {
  expect(tempoVisivelMs(720_000, 10_000, 13_000)).toBe(723_000);
  expect(tempoVisivelMs(720_000, 10_000, 7_000)).toBe(720_000);
});

test('normaliza a justificativa e trata campo em branco como ausente', () => {
  expect(validarJustificativa('  comprovac\u0327a\u0303o\r\nrevisada  ')).toBe(
    'comprovação\nrevisada',
  );
  expect(validarJustificativa(' \r\n  ')).toBeUndefined();
});

test('aceita 1000 pontos de código e recusa 1001, NUL, U+0085 isolado e substituto incompleto', () => {
  const emojis = '🙂'.repeat(1000);
  expect(validarJustificativa(emojis)).toBe(emojis);
  for (const texto of [emojis + '🙂', '\0', '\u0085', 'x\uD800'])
    expect(() => validarJustificativa(texto)).toThrow();
});
