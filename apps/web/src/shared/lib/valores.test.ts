import { expect, it } from 'vitest';
import { formatarCentavos, lerCentavos } from './centavos';
import { formatarPrazo, lerPrazo } from './prazo';
import { formatarTaxaMensal } from './taxa-mensal';

it.each([
  ['30000', 3_000_000],
  ['30000,5', 3_000_050],
  ['30.000,00', 3_000_000],
  ['R$ 30.000,00', 3_000_000],
  ['R$\u00a01.000.000,00', 100_000_000],
  ['0,01', 1],
  ['0', 0],
])('lê %s como %i centavos', (texto, esperado) =>
  expect(lerCentavos(texto)).toBe(esperado),
);

it.each([
  '1000.50',
  '1.00',
  '10.00,00',
  '1,000',
  '-1',
  '+1',
  'ABC',
  '1,',
  '',
  '9.999.999.999.999.999,00',
])('rejeita o valor ambíguo ou inválido %j', (texto) =>
  expect(lerCentavos(texto)).toBeUndefined(),
);

it.each([
  [0, '0,00'],
  [1, '0,01'],
  [3_000_050, '30.000,50'],
  [100_000_000, '1.000.000,00'],
])('formata %i centavos sem perder precisão', (centavos, texto) => {
  const formatado = formatarCentavos(centavos);
  expect(formatado.replace(/\s/u, ' ')).toBe(`R$ ${texto}`);
  expect(lerCentavos(formatado)).toBe(centavos);
});

it.each([
  ['0', '0,00'],
  ['0.008', '0,80'],
  ['0.0125', '1,25'],
  ['0.1', '10,00'],
])('exibe a taxa mensal textual %s como %s por cento', (taxa, percentual) =>
  expect(formatarTaxaMensal(taxa)).toBe(`${percentual}% a.m.`),
);

it('flexiona a unidade do prazo', () => {
  expect(formatarPrazo(1)).toBe('1 mês');
  expect(formatarPrazo(24)).toBe('24 meses');
});

it.each(['2e1', '24.0', '+24', '1,5', ' 24 ', '', '9007199254740993'])(
  'rejeita o prazo textual inválido %j',
  (texto) => expect(lerPrazo(texto)).toBeUndefined(),
);
