export type CodigoIdentidade =
  | 'CADASTRO_INDISPONIVEL'
  | 'CADASTRO_EM_CONFERENCIA'
  | 'SERVICO_INDISPONIVEL'
  | 'CREDENCIAIS_INVALIDAS'
  | 'PERGUNTA_CONFIGURADA'
  | 'TENTATIVA_INVALIDA'
  | 'AUTORIZACAO_INVALIDA'
  | 'SENHAS_DIVERGENTES'
  | 'REDEFINICAO_INCERTA'
  | 'LIMITE_TENTATIVAS'
  | 'ACESSO_NEGADO';

export class FalhaIdentidade extends Error {
  constructor(
    readonly codigo: CodigoIdentidade,
    readonly opcoes: { retryAfter?: number; limparSessao?: boolean } = {},
  ) {
    super(codigo);
  }
}

export async function consultarBanco<T>(
  operacao: () => Promise<T>,
): Promise<T> {
  try {
    return await operacao();
  } catch {
    throw new FalhaIdentidade('SERVICO_INDISPONIVEL');
  }
}
