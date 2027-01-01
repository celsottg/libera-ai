import {
  Acompanhamento,
  type ConsultasPedido,
  type DadosComuns,
} from './acompanhamento';
import { propostaVencida, conversaAberta } from '../domain/pedido';

test('valida página e tamanho na mesma resposta', async () => {
  const listar = jest.fn();
  const acompanhamento = new Acompanhamento(
    { listar, detalhe: jest.fn(), detalheResponsavel: jest.fn() },
    () => 0,
    jest.fn(),
  );
  await expect(
    acompanhamento.listar('1', { pagina: '0', tamanho: '101' }),
  ).rejects.toMatchObject({
    codigo: 'CAMPO_INVALIDO',
    erros: [
      expect.objectContaining({ campo: 'pagina' }),
      expect.objectContaining({ campo: 'tamanho' }),
    ],
  });
  expect(listar).not.toHaveBeenCalled();
});

test('proposta vence exatamente no prazo e só quando está Aprovada', () => {
  expect(propostaVencida('APROVADA', 1000, 999)).toBe(false);
  expect(propostaVencida('APROVADA', 1000, 1000)).toBe(true);
  expect(propostaVencida('CONTRATADA', 1000, 1000)).toBe(false);
  expect(conversaAberta('APROVADA', true)).toBe(false);
  expect(conversaAberta('APROVADA', false)).toBe(true);
  for (const status of ['REPROVADA', 'CONTRATADA', 'CANCELADA'] as const)
    expect(conversaAberta(status, false)).toBe(false);
});

test('retorna códigos de vínculo diferentes para titular alheio e analista', async () => {
  const detalhe = jest.fn(async () => ({ clienteId: '1' }));
  const acompanhamento = new Acompanhamento(
    {
      listar: jest.fn(),
      detalhe,
      detalheResponsavel: async () => ({ responsavelId: null }),
    },
    () => 0,
    jest.fn(),
  );
  await expect(
    acompanhamento.detalhe({ id: '2', perfil: 'CLIENTE' }, '10'),
  ).rejects.toMatchObject({ codigo: 'NAO_ENCONTRADO' });
  await expect(
    acompanhamento.detalhe({ id: '2', perfil: 'ANALISTA' }, '10'),
  ).rejects.toMatchObject({ codigo: 'ACESSO_NEGADO' });
});

const analista = { id: '9', perfil: 'ANALISTA' } as const;

const comuns: DadosComuns = {
  id: '10',
  status: 'SOLICITADA',
  versao: 1,
  modalidade: 'PESSOAL',
  valorCentavos: 100_000,
  parcelas: 6,
  enviadaEm: '2026-12-17T12:00:00.000Z',
  finalidade: 'Reforma fictícia',
  versaoModalidade: 1,
  taxaMensal: '0.01',
  documentos: [],
  pendencia: null,
  proposta: null,
};

function leituraResponsavel(
  dados: Awaited<ReturnType<ConsultasPedido['detalheResponsavel']>>,
  agora = jest.fn(() => 3000),
) {
  const detalhe = jest.fn(async () => ({ clienteId: '1' }));
  const detalheResponsavel = jest.fn(async () => dados);
  const avaliar = jest.fn(
    (parcela: number, renda: number) => parcela * 10 > renda * 3,
  );
  const acompanhamento = new Acompanhamento(
    { detalhe, detalheResponsavel, listar: jest.fn() },
    agora,
    avaliar,
  );
  return { acompanhamento, detalhe, detalheResponsavel, avaliar, agora };
}

test('S03 projeta conferência e tempo sem expor cronologia ou renda em claro', async () => {
  const { acompanhamento, detalhe, agora } = leituraResponsavel({
    responsavelId: '9',
    dados: {
      ...comuns,
      status: 'EM_ANALISE',
      nomeCliente: 'Cliente Exemplo',
      alertaInicial: true,
      risco: 'MEDIO',
      conferida: {
        versaoDocumentoId: '88',
        conferidaEm: '2026-12-17T12:00:00.000Z',
        rendaCentavos: 1000,
      },
      maiorParcelaCentavos: 301,
      intervalos: [
        { intervaloId: '2', iniciadoEm: new Date(2000), encerradoEm: null },
        {
          intervaloId: '1',
          iniciadoEm: new Date(100),
          encerradoEm: new Date(500),
        },
      ],
      minuta: { valorCentavos: 100_000, taxaMensal: '0.01', parcelas: 6 },
    },
  });
  const resultado = await acompanhamento.detalhe(analista, '10');
  expect(resultado).toMatchObject({
    visao: 'RESPONSAVEL',
    nomeCliente: 'Cliente Exemplo',
    cpfMascarado: '•••.•••.•••-••',
    rendaComprovadaMascarada: 'R$ ••••,••',
    conferencia: {
      versaoDocumentoId: '88',
      conferidaEm: '2026-12-17T12:00:00.000Z',
      excedeLimite: true,
    },
    relogio: {
      ultimoIntervalo: {
        intervaloId: '2',
        iniciadoEm: '1970-01-01T00:00:02.000Z',
        encerradoEm: null,
      },
      tempoAtivoMs: 1400,
    },
  });
  expect(resultado).not.toHaveProperty('cronologia');
  expect(resultado).not.toHaveProperty('conferida');
  expect(resultado).not.toHaveProperty('maiorParcelaCentavos');
  expect(detalhe).not.toHaveBeenCalled();
  expect(agora).toHaveBeenCalledTimes(1);
});

test('S03 do responsável mascara somente conferência vigente e devolve relógio vazio', async () => {
  const { acompanhamento, avaliar } = leituraResponsavel({
    responsavelId: '9',
    dados: {
      ...comuns,
      nomeCliente: 'Cliente Exemplo',
      alertaInicial: false,
      risco: null,
      maiorParcelaCentavos: 301,
      conferida: null,
      intervalos: [],
      minuta: null,
    },
  });
  await expect(acompanhamento.detalhe(analista, '10')).resolves.toMatchObject({
    conferencia: null,
    rendaComprovadaMascarada: null,
    relogio: { ultimoIntervalo: null, tempoAtivoMs: 0 },
    minuta: null,
  });
  expect(avaliar).not.toHaveBeenCalled();
});

test.each([
  [null, 'NAO_ENCONTRADO'],
  [{ responsavelId: null }, 'ACESSO_NEGADO'],
  [{ responsavelId: '10' }, 'ACESSO_NEGADO'],
] as const)(
  'S03 verifica o vínculo na visão do responsável em %j',
  async (dados, codigo) => {
    const { acompanhamento, detalheResponsavel } = leituraResponsavel(dados);
    await expect(acompanhamento.detalhe(analista, '10')).rejects.toMatchObject({
      codigo,
    });
    expect(detalheResponsavel).toHaveBeenCalledWith('10', '9');
  },
);
