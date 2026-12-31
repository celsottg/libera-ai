import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../../generated/prisma/client';

export function criarPrisma(url: string) {
  return new PrismaClient({
    adapter: new PrismaPg(
      {
        connectionString: url,
        connectionTimeoutMillis: 1_500,
        statement_timeout: 3_000,
        query_timeout: 4_000,
      },
      { schema: 'app' },
    ),
  });
}
