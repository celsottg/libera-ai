import { escreverTaxaMensal, lerTaxaMensal } from './taxa';

it.each([
  '0.01001',
  '0.00801',
  '-0.01',
  '0.1001',
  '0.11',
  '1%',
  '1e-2',
  ' 0.01',
  '0.01\n',
  '+0.01',
  '0.',
  0.01,
])('recusa a taxa %j sem arredondar', (entrada) =>
  expect(() => lerTaxaMensal(entrada)).toThrow('Taxa mensal inválida.'),
);

it.each([
  ['0.0100', 100, '0.01'],
  ['0.008', 80, '0.008'],
  ['0.1000', 1000, '0.1'],
  ['0', 0, '0'],
  ['0.0000', 0, '0'],
  ['0.0001', 1, '0.0001'],
])(
  'converte %s para %i pontos-base e formata como %s',
  (texto, bps, canonico) => {
    expect(lerTaxaMensal(texto)).toBe(bps);
    expect(escreverTaxaMensal(bps)).toBe(canonico);
  },
);

it.each([-1, 0.5, 1001, Infinity])('recusa formatar %s pontos-base', (bps) => {
  expect(() => escreverTaxaMensal(bps)).toThrow('Taxa mensal inválida.');
});
