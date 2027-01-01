import { CatalogoVigente } from './catalogo';
import { SimulacaoCredito } from './simulacao';

const troca = Date.parse('2026-12-01T12:00:00Z');
const entrada = {
  modalidade: 'PESSOAL',
  valorCentavos: 3_000_000,
  parcelas: 24,
  finalidade: '  Reforma cafe\u0301\r\nsegunda\rparte\n ',
};
const versao = {
  id: 71n,
  codigo: 'PESSOAL',
  nome: 'Crédito pessoal',
  versao: 1,
  taxaMensalBps: 100,
  vigenteDesde: new Date(troca - 1),
};
const proxima = {
  ...versao,
  id: 72n,
  versao: 2,
  vigenteDesde: new Date(troca),
};
const simulacao = {
  modalidade: 'PESSOAL',
  versaoModalidade: 1,
  valorCentavos: 3_000_000,
  taxaMensal: '0.01',
  parcelas: 24,
  parcelaRegularCentavos: 141220,
  ultimaParcelaCentavos: 141231,
  maiorParcelaCentavos: 141231,
  jurosCentavos: 389291,
  totalCentavos: 3389291,
};

function montar(instante: number) {
  const listarVersoes = jest.fn(async () => [versao, proxima]);
  const agora = jest.fn(() => instante);
  const credito = new SimulacaoCredito(
    new CatalogoVigente({ listarVersoes }, { agora }),
  );
  return { credito, listarVersoes, agora };
}

it('calcula a simulação com dados do catálogo e lê só um instante', async () => {
  const { credito, listarVersoes, agora } = montar(troca - 1);
  await expect(
    credito.simularCredito({ ...entrada, taxaMensal: '0', totalCentavos: 1 }),
  ).resolves.toEqual(simulacao);
  expect(listarVersoes).toHaveBeenCalledTimes(1);
  expect(agora).toHaveBeenCalledTimes(1);
});

it('conserva a referência conferida e normaliza apenas a finalidade', async () => {
  const { credito, agora, listarVersoes } = montar(troca - 1);
  agora.mockReturnValueOnce(troca - 1).mockReturnValue(troca);
  const confirmada = await credito.conferirCondicoesDoEnvio({
    ...entrada,
    versaoModalidade: 1,
  });
  expect(confirmada).toEqual({
    tipo: 'confirmada',
    simulacao,
    modalidadeVersaoId: '71',
    finalidade: 'Reforma café\nsegunda\nparte',
  });
  expect(agora).toHaveBeenCalledTimes(1);
  expect(listarVersoes).toHaveBeenCalledTimes(1);
});

it.each([1, 3])(
  'pede reconfirmação para versão %i mesmo quando a taxa continua igual',
  async (versaoModalidade) => {
    const { credito } = montar(troca);
    await expect(
      credito.conferirCondicoesDoEnvio({ ...entrada, versaoModalidade }),
    ).resolves.toEqual({
      tipo: 'reconfirmar',
      novaSimulacao: { ...simulacao, versaoModalidade: 2 },
    });
  },
);

it('enumera erros de faixa e de formato antes de ler o catálogo', async () => {
  const { credito, listarVersoes, agora } = montar(troca);
  await expect(
    credito.conferirCondicoesDoEnvio({
      modalidade: 'constructor',
      valorCentavos: 5_000_001,
      parcelas: 5.5,
      finalidade: 'inválida\0',
      versaoModalidade: 0,
    }),
  ).rejects.toMatchObject({
    codigo: 'CAMPO_INVALIDO',
    erros: [
      { campo: 'modalidade', codigo: 'CAMPO_INVALIDO' },
      { campo: 'valorCentavos', codigo: 'FORA_DA_FAIXA' },
      { campo: 'parcelas', codigo: 'CAMPO_INVALIDO' },
      { campo: 'finalidade', codigo: 'CAMPO_INVALIDO' },
      { campo: 'versaoModalidade', codigo: 'CAMPO_INVALIDO' },
    ],
  });
  expect(listarVersoes).not.toHaveBeenCalled();
  expect(agora).not.toHaveBeenCalled();
});

it('distingue código válido sem vigência de um campo inválido', async () => {
  const { credito } = montar(troca);
  await expect(
    credito.simularCredito({ ...entrada, modalidade: 'CONSIGNADO' }),
  ).rejects.toMatchObject({ codigo: 'MODALIDADE_INDISPONIVEL' });
});

it.each([
  [100_000, 6],
  [5_000_000, 48],
])(
  'aceita o principal de %i centavos, prazo de %i e finalidade de 200 pontos de código',
  async (valorCentavos, parcelas) => {
    const { credito } = montar(troca);
    const finalidade = '🪴'.repeat(200);
    await expect(
      credito.conferirCondicoesDoEnvio({
        ...entrada,
        valorCentavos,
        parcelas,
        versaoModalidade: 2,
        finalidade,
      }),
    ).resolves.toMatchObject({
      tipo: 'confirmada',
      finalidade,
      simulacao: { valorCentavos, parcelas },
    });
  },
);
