import type { VersaoModalidade } from '../domain/catalogo';
import { CatalogoVigente } from './catalogo';

const troca = Date.parse('2026-12-01T15:00:00.000Z');
const antiga = {
  codigo: 'PESSOAL',
  id: '1',
  nome: 'Crédito pessoal',
  versao: 1,
  taxaMensalBps: 100,
  vigenteDesde: new Date(troca - 1000),
};
const nova = {
  ...antiga,
  id: '2',
  versao: 2,
  taxaMensalBps: 120,
  vigenteDesde: new Date(troca),
};
const consignado = {
  ...antiga,
  codigo: 'CONSIGNADO',
  id: '3',
  nome: 'Consignado',
  taxaMensalBps: 80,
};
const veiculos = {
  ...antiga,
  codigo: 'VEICULOS',
  id: '4',
  nome: 'Financiamento de veículos',
};
const extra = {
  ...antiga,
  codigo: 'OUTRO',
  id: '5',
};

function montar(instante: number, versoes: readonly VersaoModalidade[]) {
  const relogio = { agora: jest.fn(() => instante) };
  return {
    relogio,
    catalogo: new CatalogoVigente(
      { listarVersoes: async () => versoes },
      relogio,
    ),
  };
}

it.each([
  [troca - 1, 1, '0.01'],
  [troca, 2, '0.012'],
])(
  'seleciona só a versão vigente no instante %d, independentemente da ordem do banco',
  async (instante, versaoModalidade, taxaMensal) => {
    const { catalogo, relogio } = montar(instante, [
      nova,
      veiculos,
      extra,
      antiga,
      consignado,
    ]);
    const resultado = await catalogo.listarModalidadesVigentes();
    expect(resultado.simulacaoDisponivel).toBe(true);
    expect(resultado.itens.map((item) => item.modalidade)).toEqual([
      'PESSOAL',
      'CONSIGNADO',
      'VEICULOS',
    ]);
    expect(resultado.itens[0]).toEqual({
      modalidade: 'PESSOAL',
      nome: 'Crédito pessoal',
      versaoModalidade,
      taxaMensal,
      valorMinCentavos: 100_000,
      valorMaxCentavos: 5_000_000,
      parcelasMin: 6,
      parcelasMax: 48,
    });
    expect(relogio.agora).toHaveBeenCalledTimes(1);
  },
);

it('devolve catálogo vazio se só houver códigos alheios e versões futuras', async () => {
  const { catalogo } = montar(troca - 1, [nova, extra]);
  await expect(catalogo.listarModalidadesVigentes()).resolves.toEqual({
    itens: [],
    simulacaoDisponivel: false,
  });
});

it.each([{ nome: ' ' }, { taxaMensalBps: 1001 }, { taxaMensalBps: -1 }])(
  'sinaliza defeito na versão vigente %j',
  async (defeito) => {
    const { catalogo } = montar(troca, [antiga, { ...nova, ...defeito }]);
    await expect(catalogo.listarModalidadesVigentes()).rejects.toThrow();
  },
);
