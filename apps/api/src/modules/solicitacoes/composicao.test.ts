import { criarAplicacao } from '../../app';
import * as prismaInfra from '../../infra/prisma';
import type { PrismaClient } from '../../generated/prisma/client';
import { comporSolicitacoes } from './composicao';

const configuracao = {
  segredoIdentidade: 'segredo-ficticio-para-composicao-123',
};
const minuto = 60_000;
const instante = 120 * minuto;
const relogio = { agora: () => instante, dataEmSaoPaulo: () => '2026-12-17' };

test.each([0, NaN, 2_147_483_648])(
  'validade %s impede a composição do aplicativo',
  (validade) => {
    expect(() =>
      comporSolicitacoes(
        { ...configuracao, referenciaArquivoValidadeMs: validade },
        undefined,
        relogio,
        jest.fn(),
      ),
    ).toThrow('API_REFERENCIA_ARQUIVO_VALIDADE_MS');
  },
);

test('o bootstrap dispara a remoção de um órfão antigo e agenda a rodada seguinte', async () => {
  jest.useFakeTimers();
  const remover = jest.fn();
  const prisma = {
    arquivo: { findMany: async () => [] },
  } as unknown as PrismaClient;
  const storage = {
    guardar: jest.fn(),
    tamanho: jest.fn(),
    ler: jest.fn(),
    remover,
    async *listar() {
      yield { objeto: 'envios/antigo', criadoEm: 0 };
    },
  };
  const { cicloLimpeza } = comporSolicitacoes(
    configuracao,
    prisma,
    relogio,
    jest.fn(),
    { storage, agendarLimpeza: true },
  );
  try {
    cicloLimpeza.onApplicationBootstrap();
    await jest.advanceTimersByTimeAsync(0);
    expect(remover).toHaveBeenCalledTimes(1);
    expect(remover).toHaveBeenCalledWith(['envios/antigo']);
    await jest.advanceTimersByTimeAsync(30 * minuto);
    expect(remover).toHaveBeenCalledTimes(2);
  } finally {
    await cicloLimpeza.onModuleDestroy();
    jest.useRealTimers();
  }
});

test('encaminha a Crédito o instante do registro, mesmo se o relógio avança na consulta do recibo', async () => {
  let agora = instante;
  const conferir = jest.fn(async () => ({
    tipo: 'reconfirmar' as const,
    novaSimulacao: {} as never,
  }));
  const { envio, registro } = comporSolicitacoes(
    configuracao,
    undefined,
    { ...relogio, agora: () => agora },
    conferir,
    {
      storage: {
        guardar: jest.fn(),
        tamanho: jest.fn(async () => 5),
        ler: jest.fn(),
        remover: jest.fn(),
        async *listar() {},
      },
      registro: {
        async buscarEnvio() {
          agora += minuto;
          return null;
        },
        gravar: jest.fn(),
      },
    },
  );
  const chaveEnvio = 'b7c0caef-2b47-4ced-82db-42b2be4c8080';
  const arquivo = {
    nome: 'ficticio.pdf',
    mime: 'application/pdf',
    bytes: Uint8Array.of(37, 80, 68, 70, 45),
  };
  const identidade = await envio.executar(
    '1',
    { destino: 'INICIAL', categoria: 'IDENTIDADE', chaveEnvio },
    arquivo,
  );
  const renda = await envio.executar(
    '1',
    { destino: 'INICIAL', categoria: 'RENDA', chaveEnvio },
    arquivo,
  );
  await expect(
    registro.executar('1', {
      chaveEnvio,
      modalidade: 'PESSOAL',
      valorCentavos: 100_000,
      versaoModalidade: 1,
      parcelas: 6,
      finalidade: 'Finalidade fictícia',
      rendaDeclaradaCentavos: 100_000,
      identidade: { tipo: 'RG', referencias: [identidade.referencia] },
      renda: { tipo: 'HOLERITE', referencias: [renda.referencia] },
    }),
  ).rejects.toMatchObject({ codigo: 'CATALOGO_ALTERADO' });
  expect(conferir).toHaveBeenCalledWith(
    expect.objectContaining({ versaoModalidade: 1 }),
    instante,
  );
});

test('inicializar a aplicação liga automaticamente a limpeza dos órfãos', async () => {
  const remover = jest.fn();
  const desconectar = jest.fn();
  const prisma = {
    arquivo: { findMany: async () => [] },
    $disconnect: desconectar,
  } as unknown as PrismaClient;
  const conexao = jest
    .spyOn(prismaInfra, 'criarPrisma')
    .mockReturnValue(prisma);
  try {
    const app = await criarAplicacao({
      configuracao: {
        ...configuracao,
        bancoIdentidadeUrl: 'postgresql://teste@localhost/teste',
        origens: ['http://localhost:3000'],
        segredoPreSessao: 'segredo-ficticio-de-pre-sessao-123',
      },
      relogio,
      solicitacoes: {
        agendarLimpeza: true,
        storage: {
          guardar: jest.fn(),
          tamanho: jest.fn(),
          ler: jest.fn(),
          remover,
          async *listar() {
            yield { objeto: 'envios/orfao', criadoEm: 0 };
          },
        },
      },
    });
    try {
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(remover).toHaveBeenCalledWith(['envios/orfao']);
    } finally {
      await app.close();
    }
    expect(desconectar).toHaveBeenCalledTimes(1);
  } finally {
    conexao.mockRestore();
  }
});
