import { codigoSeguro } from '../../../infra/diagnostico';
import { FalhaSolicitacoes } from '../application/falha';

export class DefeitoDados extends Error {
  constructor(readonly code?: string) {
    super('Defeito nos dados do pedido.');
  }
}

export async function bancoDisponivel<T>(
  operacao: () => Promise<T>,
): Promise<T> {
  try {
    return await operacao();
  } catch (erro) {
    if (erro instanceof FalhaSolicitacoes || erro instanceof DefeitoDados)
      throw erro;
    const codigo = codigoSeguro(erro);
    const sql = sqlState(erro) ?? codigo;
    if (sql && sql !== '42501' && /^(22|23|42)[0-9A-Z]{3}$/.test(sql))
      throw new DefeitoDados(sql);
    if (
      erro instanceof TypeError ||
      erro instanceof RangeError ||
      erro instanceof ReferenceError ||
      erro instanceof SyntaxError ||
      (erro instanceof Error && erro.name === 'PrismaClientValidationError') ||
      (codigo !== undefined &&
        /^P20(?:00|01|02|03|06|07|09|11|12|13|14|15|16|17|18|19|20|21|22|23|25)$/.test(
          codigo,
        ))
    )
      throw new DefeitoDados(codigo);
    console.warn(
      'Falha no banco de Solicitações',
      sql ?? 'SERVICO_INDISPONIVEL',
    );
    throw new FalhaSolicitacoes('SERVICO_INDISPONIVEL');
  }
}

function sqlState(erro: unknown) {
  if (!erro || typeof erro !== 'object' || !('meta' in erro)) return;
  const meta = erro.meta as
    { driverAdapterError?: { cause?: { originalCode?: unknown } } } | undefined;
  const codigo = meta?.driverAdapterError?.cause?.originalCode;
  if (typeof codigo === 'string' && /^[0-9A-Z]{5}$/.test(codigo)) return codigo;
}
