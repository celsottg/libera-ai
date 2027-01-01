import type { PrismaClient } from '../../generated/prisma/client';
import { CatalogoVigente } from './application/catalogo';
import type { CatalogoCredito, RelogioCredito } from './application/portas';
import { SimulacaoCredito } from './application/simulacao';
import { CatalogoPrisma } from './infra/catalogo-prisma';

export interface OpcoesCredito {
  catalogo?: CatalogoCredito;
}

export function comporCredito(
  prisma: PrismaClient | undefined,
  relogio: RelogioCredito,
  opcoes: OpcoesCredito = {},
) {
  const catalogo = new CatalogoVigente(
    opcoes.catalogo ?? (prisma ? new CatalogoPrisma(prisma) : semBanco),
    relogio,
  );
  return { catalogo, simulacao: new SimulacaoCredito(catalogo) };
}

const semBanco: CatalogoCredito = {
  async listarVersoes() {
    throw new Error('Banco de Crédito indisponível.');
  },
};
