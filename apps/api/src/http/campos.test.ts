import {
  normalizarCampo,
  validarCampoNormalizado,
  validarIdCaminho,
  validarPagina,
} from './campos';

describe('campos HTTP', () => {
  it('aplica as transformações contratadas somente a textos', () => {
    expect(
      normalizarCampo('  A\r\nB\rC\u0327  ', ['LF', 'NFC', 'APARAR']),
    ).toBe('A\nB\nÇ');
    expect(
      normalizarCampo('  A\u00a0   B  ', ['APARAR', 'MINUSCULAS', 'ESPACOS']),
    ).toBe('a b');
    expect(normalizarCampo(3, ['NFC'])).toBe(3);
  });

  it('valida o resultado por pontos de código e rejeita valores sem coerção', () => {
    const regra = {
      passos: ['NFC'],
      schema: { type: 'string', minLength: 1, maxLength: 2 },
    } as const;
    expect(validarCampoNormalizado('e\u0301🚀', regra, 'texto')).toBe('é🚀');
    expect(() => validarCampoNormalizado('é🚀!', regra, 'texto')).toThrow();
    expect(() => validarCampoNormalizado(2, regra, 'texto')).toThrow();
  });

  it('mantém o ID como string e recusa a consulta com parâmetros repetidos', () => {
    expect(validarIdCaminho('987654321012345678')).toBe('987654321012345678');
    expect(() => validarIdCaminho('01')).toThrow();
    expect(() => validarPagina(['1', '1'])).toThrow();
    expect(validarPagina()).toBe(1);
  });
});
