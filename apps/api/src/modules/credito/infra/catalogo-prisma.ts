import type { PrismaClient } from '../../../generated/prisma/client';
import type { CatalogoCredito } from '../application/portas';

export class CatalogoPrisma implements CatalogoCredito {
  constructor(private readonly prisma: PrismaClient) {}

  listarVersoes() {
    return this.prisma.modalidadeVersao.findMany();
  }
}
