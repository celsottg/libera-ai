import { normalizarResposta, validarCpf, validarSenha } from './validacao';

test('recusa CPF com dígitos inválidos ou sequência repetida e preserva zeros', () => {
  expect(validarCpf('012.345.678-90')).toBe('01234567890');
  expect(() => validarCpf('012.345.678-91')).toThrow('CAMPO_INVALIDO');
  expect(() => validarCpf('00000000000')).toThrow('CAMPO_INVALIDO');
  expect(() => validarCpf('012.345678-90')).toThrow('CAMPO_INVALIDO');
});

test('uniformiza caixa e espaços da resposta, preservando acentos', () => {
  expect(normalizarResposta('  Meu   Filme ')).toBe('meu filme');
  expect(normalizarResposta('CAFE\u0301')).toBe('café');
  expect(normalizarResposta('café')).not.toBe(normalizarResposta('cafe'));
});

test('mede a senha exata por pontos de código e por bytes UTF-8', () => {
  expect(() => validarSenha('a'.repeat(14), 'senha', 15)).toThrow(
    'CAMPO_INVALIDO',
  );
  expect(validarSenha('é'.repeat(36), 'senha', 15)).toBe('é'.repeat(36));
  expect(() => validarSenha('é'.repeat(36) + 'a', 'senha', 15)).toThrow(
    'SENHA_EXCEDE_BYTES',
  );
});
