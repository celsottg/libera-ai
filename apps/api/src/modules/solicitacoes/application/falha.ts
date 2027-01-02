export interface ErroCampo {
  campo: string;
  codigo: string;
  mensagem: string;
}

export type CodigoFalha =
  | 'CAMPO_INVALIDO'
  | 'CHAVE_REUTILIZADA'
  | 'CATALOGO_ALTERADO'
  | 'REFERENCIA_EXPIRADA'
  | 'EVIDENCIA_INVALIDA'
  | 'ARQUIVO_GRANDE'
  | 'TIPO_NAO_ACEITO'
  | 'CONTEUDO_INVALIDO'
  | 'NAO_ENCONTRADO'
  | 'ACESSO_NEGADO'
  | 'ESTADO_INVALIDO'
  | 'VERSAO_DESATUALIZADA'
  | 'INTERVALO_ALTERADO'
  | 'DOCUMENTO_SUPERADO'
  | 'JUSTIFICATIVA_OBRIGATORIA'
  | 'RESPONSAVEL_DEFINIDO'
  | 'DESTINO_INATIVO'
  | 'FAIXA_INVALIDA'
  | 'SEM_RENDA_COMPROVADA'
  | 'SERVICO_INDISPONIVEL';

export class FalhaSolicitacoes extends Error {
  constructor(
    readonly codigo: CodigoFalha,
    readonly erros?: readonly ErroCampo[],
    readonly novaSimulacao?: object,
  ) {
    super(codigo);
  }
}

export function campoInvalido(campo: string): ErroCampo {
  return {
    campo,
    codigo: 'CAMPO_INVALIDO',
    mensagem: 'Verifique o valor informado.',
  };
}
