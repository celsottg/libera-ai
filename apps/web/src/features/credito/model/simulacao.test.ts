import { expect, it } from 'vitest';
import { catalogoSchema, simulacaoFormSchema } from './simulacao';

const item = {
  modalidade: 'PESSOAL' as const,
  nome: 'Crédito pessoal',
  versaoModalidade: 1,
  taxaMensal: '0.01',
  valorMinCentavos: 200_000,
  valorMaxCentavos: 400_000,
  parcelasMin: 10,
  parcelasMax: 12,
};
const campos = {
  modalidade: 'PESSOAL',
  valorCentavos: 'R$ 2.000,00',
  parcelas: '12',
  finalidade: '  Cafe\u0301\r\n' + '🪴'.repeat(195),
};

it('aplica os limites do catálogo e transforma apenas os campos da API', () => {
  const schema = simulacaoFormSchema(item);
  expect(schema.parse(campos)).toEqual({
    modalidade: 'PESSOAL',
    valorCentavos: 200_000,
    parcelas: 12,
    finalidade: 'Café\n' + '🪴'.repeat(195),
  });
  const invalida = schema.safeParse({
    ...campos,
    valorCentavos: '1000',
    parcelas: '48',
  });
  expect(invalida.success).toBe(false);
  expect(invalida.error?.issues.map(({ path }) => path)).toEqual([
    ['valorCentavos'],
    ['parcelas'],
  ]);
});

it.each([' ', 'x\0y', '🪴'.repeat(201)])(
  'recusa a finalidade %j',
  (finalidade) => {
    expect(
      simulacaoFormSchema(item).safeParse({ ...campos, finalidade }).success,
    ).toBe(false);
  },
);

it.each([
  { itens: [item, item], simulacaoDisponivel: true },
  { itens: [], simulacaoDisponivel: true },
  { itens: [{ ...item, taxaMensal: '1%' }], simulacaoDisponivel: true },
  { itens: [{ ...item, valorMaxCentavos: 1 }], simulacaoDisponivel: true },
  { itens: [{ ...item, parcelasMin: 14 }], simulacaoDisponivel: true },
])('rejeita catálogo inconsistente %j', (data) => {
  expect(catalogoSchema.safeParse(data).success).toBe(false);
});

it('aponta valor fora dos limites mesmo quando prazo e finalidade estão vazios', () => {
  const invalida = simulacaoFormSchema(item).safeParse({
    ...campos,
    valorCentavos: '1000',
    parcelas: '',
    finalidade: '',
  });
  expect(invalida.error?.issues.map(({ path }) => path)).toEqual([
    ['valorCentavos'],
    ['parcelas'],
    ['finalidade'],
  ]);
});
