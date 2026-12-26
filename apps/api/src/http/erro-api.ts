export interface ErroCampo {
  campo: string;
  codigo: string;
  mensagem: string;
}

const errosPublicos = {
  REQUISICAO_INVALIDA: [400, 'Verifique o formato da requisição.'],
  SESSAO_INVALIDA: [401, 'Autenticação necessária ou inválida.'],
  CSRF_INVALIDO: [403, 'Atualize o contexto do navegador.'],
  ACESSO_NEGADO: [403, 'Você não tem permissão para esta operação.'],
  NAO_ENCONTRADO: [404, 'Recurso não encontrado.'],
  ESTADO_INVALIDO: [409, 'A operação não é permitida no estado atual.'],
  VERSAO_DESATUALIZADA: [
    409,
    'A solicitação mudou. Atualize os dados antes de continuar.',
  ],
  ARQUIVO_GRANDE: [413, 'O arquivo excede o limite de tamanho.'],
  TIPO_NAO_ACEITO: [415, 'Formato não aceito.'],
  CAMPO_INVALIDO: [422, 'Revise os dados informados.'],
  LIMITE_TENTATIVAS: [429, 'Aguarde antes de tentar novamente.'],
  ERRO_INTERNO: [500, 'Não foi possível concluir a operação.'],
  SERVICO_INDISPONIVEL: [503, 'Serviço temporariamente indisponível.'],
} as const;

type CodigoErro = keyof typeof errosPublicos;

export class ErroApi extends Error {
  readonly status: number;

  constructor(
    readonly codigo: CodigoErro,
    readonly erros?: readonly ErroCampo[],
  ) {
    const [status, mensagem] = errosPublicos[codigo];
    super(mensagem);
    this.status = status;
  }

  corpo() {
    return {
      codigo: this.codigo,
      mensagem: this.message,
      ...(this.erros?.length ? { erros: this.erros } : {}),
    };
  }
}
