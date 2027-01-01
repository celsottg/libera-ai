import { RegistroSolicitacao } from './registro';
import type { ArquivoTemporario, CreditoDoPedido, NovoPedido } from './portas';

const agora = Date.UTC(2026, 11, 17, 12);
const chaveEnvio = 'b7c0caef-2b47-4ced-82db-42b2be4c8080';
const entrada = {
  chaveEnvio,
  modalidade: 'PESSOAL',
  versaoModalidade: 1,
  valorCentavos: 3_000_000,
  parcelas: 24,
  finalidade: 'Reforma da cozinha',
  rendaDeclaradaCentavos: 400_000,
  identidade: { tipo: 'RG', referencias: ['identidade'] },
  renda: { tipo: 'HOLERITE', referencias: ['renda'] },
};

function cenario() {
  const arquivos = new Map<string, ArquivoTemporario>();
  for (const [ref, categoria] of [
    ['identidade', 'IDENTIDADE'],
    ['renda', 'RENDA'],
  ] as const) {
    arquivos.set(ref, {
      titularId: '1',
      destino: { tipo: 'INICIAL', chaveEnvio, categoria },
      objeto: ref,
      sha256: ref,
      tipoMime: 'application/pdf',
      tamanhoBytes: 5,
      nomeOriginal: ref + '.pdf',
      enviadoEm: agora - 1000,
      expiraEm: agora + 1000,
    });
  }
  let salvo: { id: string; enviadaEm: Date; resumo: string } | null = null;
  const buscarEnvio = jest.fn(async () => salvo);
  const gravar = jest.fn(async (pedido: NovoPedido) => {
    salvo = {
      id: '42',
      enviadaEm: new Date(pedido.instante),
      resumo: pedido.resumo,
    };
    return { criado: true, envio: salvo };
  });
  const tamanho = jest.fn(async () => 5 as number | null);
  const conferir = jest.fn(
    async (): ReturnType<CreditoDoPedido['conferir']> => ({
      tipo: 'confirmada' as const,
      modalidadeVersaoId: '1',
      maiorParcelaCentavos: 141_231,
    }),
  );
  const relogio = jest.fn(() => agora);
  const registro = new RegistroSolicitacao(
    { buscarEnvio, gravar },
    { abrir: (ref) => arquivos.get(ref) ?? null },
    { tamanho },
    {
      validar: () => ({
        erros: [],
        termos: {
          modalidade: 'PESSOAL',
          valorCentavos: 3_000_000,
          parcelas: 24,
          finalidade: 'Reforma da cozinha',
          versaoModalidade: 1,
        },
      }),
      conferir,
      excedeLimite: (parcela, renda) => parcela * 100 > renda * 30,
    },
    (texto) => texto,
    relogio,
  );
  return {
    registro,
    arquivos,
    buscarEnvio,
    gravar,
    tamanho,
    conferir,
    relogio,
  };
}

test('exige comprovante de renda e registra pedido completo como Solicitada', async () => {
  const { registro, gravar } = cenario();
  await expect(
    registro.executar('1', { ...entrada, renda: { tipo: 'HOLERITE' } }),
  ).rejects.toMatchObject({
    codigo: 'CAMPO_INVALIDO',
    erros: [expect.objectContaining({ campo: 'renda.referencias' })],
  });
  expect(gravar).not.toHaveBeenCalled();
  await expect(registro.executar('1', entrada)).resolves.toEqual({
    criado: true,
    recibo: {
      id: '42',
      status: 'SOLICITADA',
      versao: 1,
      enviadaEm: new Date(agora).toISOString(),
    },
  });
  expect(gravar.mock.calls[0]?.[0].documentos.map((d) => d.categoria)).toEqual([
    'IDENTIDADE',
    'RENDA',
  ]);
});

test('avalia o alerta inicial com a maior parcela e lê o relógio uma vez', async () => {
  const { registro, gravar, relogio } = cenario();
  await registro.executar('1', entrada);
  expect(gravar).toHaveBeenCalledWith(
    expect.objectContaining({ alertaInicial: true, instante: agora }),
  );
  expect(relogio).toHaveBeenCalledTimes(1);
});

test('repetição com o mesmo conteúdo devolve recibo, mesmo após expiração, e resumo diferente conflita', async () => {
  const { registro, arquivos, gravar, conferir, tamanho } = cenario();
  const primeiro = await registro.executar('1', entrada);
  const original = arquivos.get('identidade')!;
  arquivos.set('reenviado', {
    ...original,
    objeto: 'outro',
    nomeOriginal: 'novo.pdf',
    expiraEm: agora - 1,
  });
  const repetido = {
    ...entrada,
    identidade: { ...entrada.identidade, referencias: ['reenviado'] },
  };
  await expect(registro.executar('1', repetido)).resolves.toEqual({
    ...primeiro,
    criado: false,
  });
  await expect(
    registro.executar('1', { ...repetido, rendaDeclaradaCentavos: 401_000 }),
  ).rejects.toMatchObject({ codigo: 'CHAVE_REUTILIZADA' });
  expect(gravar).toHaveBeenCalledTimes(1);
  expect(conferir).toHaveBeenCalledTimes(1);
  expect(tamanho).toHaveBeenCalledTimes(2);
});

test('pede reconfirmação do catálogo antes de ler os objetos', async () => {
  const { registro, conferir, tamanho, gravar } = cenario();
  const novaSimulacao = { modalidade: 'PESSOAL', versaoModalidade: 2 };
  conferir.mockResolvedValueOnce({ tipo: 'reconfirmar', novaSimulacao });
  await expect(registro.executar('1', entrada)).rejects.toMatchObject({
    codigo: 'CATALOGO_ALTERADO',
    novaSimulacao,
  });
  expect(tamanho).not.toHaveBeenCalled();
  expect(gravar).not.toHaveBeenCalled();
});

test('aponta todas as referências vencidas após validar seus destinos', async () => {
  const { registro, arquivos, conferir, tamanho } = cenario();
  for (const [id, arquivo] of arquivos)
    arquivos.set(id, { ...arquivo, expiraEm: agora });
  await expect(registro.executar('1', entrada)).rejects.toMatchObject({
    codigo: 'REFERENCIA_EXPIRADA',
    erros: [
      expect.objectContaining({ campo: 'identidade.referencias[0]' }),
      expect.objectContaining({ campo: 'renda.referencias[0]' }),
    ],
  });
  expect(conferir).not.toHaveBeenCalled();
  expect(tamanho).not.toHaveBeenCalled();
});

test.each([
  'titular',
  'categoria',
  'chave',
  'pendencia',
  'adulterada',
] as const)(
  'recusa evidência com %s incompatível antes de buscar um recibo',
  async (incompatibilidade) => {
    const { registro, arquivos, buscarEnvio } = cenario();
    const arquivo = arquivos.get('identidade')!;
    switch (incompatibilidade) {
      case 'titular':
        arquivos.set('identidade', { ...arquivo, titularId: '2' });
        break;
      case 'categoria':
        arquivos.set('identidade', {
          ...arquivo,
          destino: { tipo: 'INICIAL', chaveEnvio, categoria: 'RENDA' },
        });
        break;
      case 'chave':
        arquivos.set('identidade', {
          ...arquivo,
          destino: {
            tipo: 'INICIAL',
            chaveEnvio: '00000000-0000-0000-0000-000000000000',
            categoria: 'IDENTIDADE',
          },
        });
        break;
      case 'pendencia':
        arquivos.set('identidade', {
          ...arquivo,
          destino: {
            tipo: 'PENDENCIA',
            solicitacaoId: '1',
            pendenciaId: '2',
            itemId: '3',
          },
        });
        break;
      case 'adulterada':
        arquivos.delete('identidade');
        break;
    }
    await expect(registro.executar('1', entrada)).rejects.toMatchObject({
      codigo: 'EVIDENCIA_INVALIDA',
      erros: [
        expect.objectContaining({
          campo: 'identidade.referencias[0]',
          codigo: 'CAMPO_INVALIDO',
        }),
      ],
    });
    expect(buscarEnvio).not.toHaveBeenCalled();
  },
);

test.each([null, 6])(
  'recusa objeto de tamanho %s e preserva o campo do arquivo',
  async (bytes) => {
    const { registro, tamanho, gravar } = cenario();
    tamanho.mockResolvedValueOnce(bytes);
    await expect(registro.executar('1', entrada)).rejects.toMatchObject({
      codigo: 'EVIDENCIA_INVALIDA',
      erros: [
        expect.objectContaining({
          campo: 'identidade.referencias[0]',
          codigo: 'CAMPO_INVALIDO',
        }),
      ],
    });
    expect(gravar).not.toHaveBeenCalled();
  },
);

test.each([
  ['quarto arquivo', ['a', 'b', 'c', 'd']],
  ['referência repetida', ['renda', 'renda']],
])('rejeita %s antes de abrir referências', async (_, referencias) => {
  const { registro, buscarEnvio, conferir } = cenario();
  await expect(
    registro.executar('1', {
      ...entrada,
      renda: { tipo: 'HOLERITE', referencias },
    }),
  ).rejects.toMatchObject({
    codigo: 'CAMPO_INVALIDO',
    erros: [expect.objectContaining({ campo: 'renda.referencias' })],
  });
  expect(buscarEnvio).not.toHaveBeenCalled();
  expect(conferir).not.toHaveBeenCalled();
});

test('aceita o teto de renda em centavos e recusa o primeiro centavo acima', async () => {
  const { registro, gravar } = cenario();
  await expect(
    registro.executar('1', { ...entrada, rendaDeclaradaCentavos: 100_000_001 }),
  ).rejects.toMatchObject({
    codigo: 'CAMPO_INVALIDO',
    erros: [expect.objectContaining({ campo: 'rendaDeclaradaCentavos' })],
  });
  await expect(
    registro.executar('1', { ...entrada, rendaDeclaradaCentavos: 100_000_000 }),
  ).resolves.toMatchObject({ criado: true });
  expect(gravar).toHaveBeenCalledTimes(1);
});
