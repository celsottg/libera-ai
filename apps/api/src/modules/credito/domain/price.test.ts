import { calcularPrice } from './price';

it('calcula 23 parcelas de 141220 e ajusta a última para 141231', () => {
  expect(
    calcularPrice({ valorCentavos: 3_000_000, taxaMensalBps: 100, meses: 24 }),
  ).toEqual({
    parcelasCentavos: [...Array<number>(23).fill(141_220), 141_231],
    maiorParcelaCentavos: 141_231,
    totalCentavos: 3_389_291,
    jurosCentavos: 389_291,
  });
});

it('calcula o cronograma de 2400000 centavos até a última parcela de 112985', () => {
  expect(
    calcularPrice({ valorCentavos: 2_400_000, taxaMensalBps: 100, meses: 24 }),
  ).toEqual({
    parcelasCentavos: [...Array<number>(23).fill(112_976), 112_985],
    maiorParcelaCentavos: 112_985,
    totalCentavos: 2_711_433,
    jurosCentavos: 311_433,
  });
});

it('divide o principal sem juros e concentra o ajuste de centavos na última', () => {
  expect(
    calcularPrice({ valorCentavos: 10_000, taxaMensalBps: 0, meses: 3 }),
  ).toEqual({
    parcelasCentavos: [3333, 3333, 3334],
    maiorParcelaCentavos: 3334,
    totalCentavos: 10_000,
    jurosCentavos: 0,
  });
});

it.each([0, -1, 1.5, Infinity])(
  'recusa principal inválido de %s centavos',
  (valorCentavos) => {
    expect(() =>
      calcularPrice({ valorCentavos, taxaMensalBps: 0, meses: 6 }),
    ).toThrow('Principal inválido.');
  },
);

it.each([0, -1, 1.5, Infinity])(
  'recusa prazo inválido de %s meses',
  (meses) => {
    expect(() =>
      calcularPrice({ valorCentavos: 100_000, taxaMensalBps: 0, meses }),
    ).toThrow('Prazo inválido.');
  },
);

it.each([-1, 1.5, 1001])(
  'recusa taxa inválida de %s pontos-base',
  (taxaMensalBps) => {
    expect(() =>
      calcularPrice({ valorCentavos: 100_000, taxaMensalBps, meses: 6 }),
    ).toThrow('Taxa mensal inválida.');
  },
);

it.each([5, 8])(
  'recusa o saldo final menor que um centavo para %i centavos em nove meses',
  (valorCentavos) => {
    expect(() =>
      calcularPrice({ valorCentavos, taxaMensalBps: 0, meses: 9 }),
    ).toThrow('Última parcela inferior a um centavo.');
  },
);
