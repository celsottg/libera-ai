import { avaliarCondicoesCredito } from './avaliacao';

it.each([
  [3_000_000, 141_231, true],
  [2_400_000, 112_985, false],
])(
  'avalia a maior parcela de %i centavos de principal contra a renda de 400000',
  (valorCentavos, maiorParcelaCentavos, excedeLimite) => {
    expect(
      avaliarCondicoesCredito(
        { valorCentavos, taxaMensalBps: 100, meses: 24 },
        400_000,
      ),
    ).toMatchObject({ maiorParcelaCentavos, excedeLimite });
  },
);

it('detecta quando só a última parcela ultrapassa o limite', () => {
  const resultado = avaliarCondicoesCredito(
    { valorCentavos: 2_549_207, taxaMensalBps: 100, meses: 24 },
    400_002,
  );
  expect(resultado).toEqual({
    parcelasCentavos: [...Array<number>(23).fill(120_000), 120_001],
    maiorParcelaCentavos: 120_001,
    totalCentavos: 2_880_001,
    excedeLimite: true,
  });
});

it('permite igualdade exata entre a maior parcela e 30% da renda', () => {
  expect(
    avaliarCondicoesCredito(
      { valorCentavos: 120_000, taxaMensalBps: 0, meses: 10 },
      40_000,
    ).excedeLimite,
  ).toBe(false);
});

it.each([0, -1, 1.5, 100_000_001, Infinity])(
  'recusa renda inválida de %s centavos',
  (renda) => {
    expect(() =>
      avaliarCondicoesCredito(
        { valorCentavos: 100_000, taxaMensalBps: 0, meses: 6 },
        renda,
      ),
    ).toThrow('Renda mensal inválida.');
  },
);

it.each([1, 100_000_000])('aceita renda no limite de %i centavos', (renda) => {
  expect(
    avaliarCondicoesCredito(
      { valorCentavos: 100_000, taxaMensalBps: 0, meses: 6 },
      renda,
    ).excedeLimite,
  ).toBe(renda === 1);
});

it.each([
  [99_999, 6],
  [5_000_001, 6],
  [100_000, 5],
  [100_000, 49],
])(
  'recusa termos de oferta fora dos limites do produto (%i centavos em %i meses)',
  (valorCentavos, meses) => {
    expect(() =>
      avaliarCondicoesCredito(
        { valorCentavos, taxaMensalBps: 100, meses },
        400_000,
      ),
    ).toThrow('Termos fora dos limites do crédito.');
  },
);

it.each([
  [100_000, 6],
  [5_000_000, 48],
])(
  'aceita os limites do produto (%i centavos em %i meses)',
  (valorCentavos, meses) => {
    expect(
      avaliarCondicoesCredito(
        { valorCentavos, taxaMensalBps: 100, meses },
        400_000,
      ).parcelasCentavos,
    ).toHaveLength(meses);
  },
);
