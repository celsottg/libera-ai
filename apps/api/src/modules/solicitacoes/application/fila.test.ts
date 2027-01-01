import { ConsultarFila } from './fila';

const modalidades = ['PESSOAL', 'CONSIGNADO', 'VEICULOS'];
const vazia = { itens: [], total: 0 };

test('S04 mantém precisão em uma faixa invertida de inteiros grandes', async () => {
  const consulta = new ConsultarFila(
    { lerFila: async () => vazia },
    modalidades,
  );
  await expect(
    consulta.executar({
      valorMinCentavos: '9007199254740993',
      valorMaxCentavos: '9007199254740992',
    }),
  ).rejects.toMatchObject({ codigo: 'FAIXA_INVALIDA' });
});

test('S04 agrega parâmetros inválidos antes de comparar os limites', async () => {
  const consulta = new ConsultarFila(
    { lerFila: async () => vazia },
    modalidades,
  );
  await expect(
    consulta.executar({
      pagina: ['1', '2'],
      tamanho: '101',
      modalidade: '',
      status: 'SOLICITADA ',
      risco: 'toString',
      valorMinCentavos: '2',
      valorMaxCentavos: '1',
    }),
  ).rejects.toMatchObject({
    codigo: 'CAMPO_INVALIDO',
    erros: ['pagina', 'tamanho', 'modalidade', 'status', 'risco'].map((campo) =>
      expect.objectContaining({ campo }),
    ),
  });
});

test.each([
  [{ valorMinCentavos: '+1' }, 'valorMinCentavos'],
  [{ valorMaxCentavos: '1.0' }, 'valorMaxCentavos'],
  [{ pagina: '0' }, 'pagina'],
] as const)('S04 rejeita %j', async (parametros, campo) => {
  const consulta = new ConsultarFila(
    { lerFila: async () => vazia },
    modalidades,
  );
  await expect(consulta.executar(parametros)).rejects.toMatchObject({
    codigo: 'CAMPO_INVALIDO',
    erros: [expect.objectContaining({ campo })],
  });
});

test('S04 combina os filtros e representa risco sem classificação como nulo', async () => {
  const lerFila = jest.fn(async () => vazia);
  const consulta = new ConsultarFila({ lerFila }, modalidades);
  await expect(
    consulta.executar({
      modalidade: 'PESSOAL',
      status: 'CANCELADA',
      risco: 'SEM_CLASSIFICACAO',
      valorMinCentavos: '0',
      valorMaxCentavos: '9007199254740993',
      pagina: '99999999999999999999999',
    }),
  ).resolves.toEqual({ ...vazia, pagina: 1e23, tamanho: 20 });
  expect(lerFila).toHaveBeenCalledWith({
    modalidade: 'PESSOAL',
    status: 'CANCELADA',
    risco: null,
    valorMinCentavos: 0n,
    valorMaxCentavos: 9007199254740993n,
    pagina: 1e23,
    tamanho: 20,
  });
});
