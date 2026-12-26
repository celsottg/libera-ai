import { Pool } from 'pg';
import type { BancoProntidao } from '../application/banco-prontidao';

export class BancoPostgres implements BancoProntidao {
  private readonly pool: Pool;

  constructor(connectionString: string) {
    this.pool = new Pool({
      connectionString,
      max: 2,
      connectionTimeoutMillis: 1000,
      query_timeout: 1500,
      statement_timeout: 1500,
    });
    // Uma conexão ociosa também pode cair. A próxima sondagem mede a disponibilidade.
    this.pool.on('error', () => {});
  }

  async verificar(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}
