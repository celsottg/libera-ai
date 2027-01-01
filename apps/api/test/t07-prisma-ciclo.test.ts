import { NestFactory } from '@nestjs/core';
import { criarAplicacao, type ConfiguracaoApi } from '../src/app';
import * as infraestrutura from '../src/infra/prisma';
import { CatalogoVigente } from '../src/modules/credito/application/catalogo';
import { ConsultasIdentidade } from '../src/modules/identidade/application/consultas';

const configuracao: ConfiguracaoApi = {
  origens: ['http://localhost:3000'],
  segredoIdentidade: 'segredo-ficticio-identidade-1234567890',
  segredoPreSessao: 'segredo-ficticio-pre-sessao-1234567890',
  bancoIdentidadeUrl: 'postgresql://ficticio:ficticio@localhost/ficticio',
};

function simularPrisma() {
  const prisma = {
    $disconnect: jest.fn(async () => {}),
    modalidadeVersao: { findMany: jest.fn(async () => []) },
    usuario: {
      findMany: jest.fn(async () => [{ id: 1n, nome: 'Analista fictício' }]),
    },
  };
  const criar = jest
    .spyOn(infraestrutura, 'criarPrisma')
    .mockReturnValue(
      prisma as unknown as ReturnType<typeof infraestrutura.criarPrisma>,
    );
  return { prisma, criar };
}

afterEach(() => jest.restoreAllMocks());

it('usa o mesmo cliente Prisma nas duas consultas e o encerra uma só vez', async () => {
  const { prisma, criar } = simularPrisma();
  const app = await criarAplicacao({ configuracao });
  try {
    await app.get(CatalogoVigente).listarModalidadesVigentes();
    await app
      .get(ConsultasIdentidade)
      .analistasAtivos({ id: 1n, perfil: 'ANALISTA' });
    expect(criar).toHaveBeenCalledTimes(1);
    expect(prisma.modalidadeVersao.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.usuario.findMany).toHaveBeenCalledTimes(1);
    expect(prisma.$disconnect).not.toHaveBeenCalled();
  } finally {
    await app.close();
  }
  expect(prisma.$disconnect).toHaveBeenCalledTimes(1);
});

it('encerra o Prisma quando a montagem do Nest falha antes de app.init', async () => {
  const { prisma, criar } = simularPrisma();
  const falha = new Error('Falha fictícia ao montar o Nest.');
  jest.spyOn(NestFactory, 'create').mockRejectedValueOnce(falha);
  await expect(criarAplicacao({ configuracao })).rejects.toBe(falha);
  expect(criar).toHaveBeenCalledTimes(1);
  expect(prisma.$disconnect).toHaveBeenCalledTimes(1);
});
