import { describe, expect, it } from 'vitest';
import { buscaDaFila, filtrosDaUrl, validarFaixa } from './fila';

describe('filtros da fila', () => {
  it('ignora valores inválidos, repetidos e acima da precisão segura', () => {
    expect(
      filtrosDaUrl(
        '?modalidade=PESSOAL&status=XPTO&risco=MEDIO&risco=ALTO&valorMinCentavos=9007199254740993&valorMaxCentavos=5000000&pagina=2',
      ),
    ).toEqual({
      modalidade: 'PESSOAL',
      valorMaxCentavos: 5_000_000,
      pagina: 2,
    });
  });

  it.each(['', '-1', '+1', '1.0', '1e2', '2%20', '9007199254740992'])(
    'descarta a página e o limite inválidos %s',
    (valor) => {
      expect(
        filtrosDaUrl(
          `?pagina=${valor}&valorMinCentavos=${valor}&risco=SEM_CLASSIFICACAO`,
        ),
      ).toEqual({ pagina: 1, risco: 'SEM_CLASSIFICACAO' });
    },
  );

  it('descarta os extremos invertidos sem descartar os demais filtros', () => {
    expect(
      filtrosDaUrl('?valorMinCentavos=100&valorMaxCentavos=99&status=APROVADA'),
    ).toEqual({ status: 'APROVADA', pagina: 1 });
  });

  it('preserva uma faixa exata, inclusive em zero, ao trocar de página', () => {
    const filtros = filtrosDaUrl('?valorMinCentavos=0&valorMaxCentavos=0');
    expect(buscaDaFila(filtros)).toBe('?valorMinCentavos=0&valorMaxCentavos=0');
    expect(buscaDaFila({ ...filtros, pagina: 3 })).toBe(
      '?valorMinCentavos=0&valorMaxCentavos=0&pagina=3',
    );
  });

  it('marca os dois campos de uma faixa invertida no formulário', () => {
    expect(validarFaixa('R$ 2,00', '1,99')).toEqual({
      erros: {
        valorMinCentavos: 'O valor mínimo não pode superar o máximo.',
        valorMaxCentavos: 'O valor mínimo não pode superar o máximo.',
      },
    });
  });

  it('identifica valor malformado e aceita um extremo igual a zero', () => {
    expect(validarFaixa('abc', '')).toEqual({
      erros: { valorMinCentavos: 'Informe um valor válido.' },
    });
    expect(validarFaixa('', '0,00')).toEqual({
      valores: { valorMaxCentavos: 0 },
    });
  });
});
