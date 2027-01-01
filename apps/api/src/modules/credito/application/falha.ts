export interface ErroCampoCredito {
  campo: string;
  codigo: 'CAMPO_INVALIDO' | 'FORA_DA_FAIXA';
  mensagem: string;
}

export class FalhaCredito extends Error {
  constructor(
    readonly codigo:
      'CAMPO_INVALIDO' | 'MODALIDADE_INDISPONIVEL' | 'SERVICO_INDISPONIVEL',
    readonly erros?: readonly ErroCampoCredito[],
  ) {
    super(codigo);
  }
}
