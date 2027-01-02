export interface ErroCampo {
  campo: string;
  codigo: string;
  mensagem: string;
}

const errosPublicos = {
  REQUISICAO_INVALIDA: [400, 'Verifique o formato da requisição.'],
  CREDENCIAIS_INVALIDAS: [401, 'E-mail ou senha inválidos.'],
  SESSAO_ATIVA: [409, 'Saia da conta atual para continuar.'],
  CADASTRO_INDISPONIVEL: [
    409,
    'Não foi possível cadastrar com os dados informados.',
  ],
  PERGUNTA_CONFIGURADA: [409, 'A pergunta de recuperação já foi configurada.'],
  TENTATIVA_INVALIDA: [422, 'Não foi possível validar a tentativa.'],
  AUTORIZACAO_INVALIDA: [
    422,
    'A autorização de recuperação é inválida ou expirou.',
  ],
  SENHAS_DIVERGENTES: [422, 'A senha e a confirmação devem ser iguais.'],
  CADASTRO_EM_CONFERENCIA: [
    503,
    'O cadastro está em conferência. Tente entrar mais tarde.',
  ],
  REDEFINICAO_INCERTA: [
    503,
    'Não foi possível confirmar a redefinição da senha.',
  ],
  SESSAO_INVALIDA: [401, 'Autenticação necessária ou inválida.'],
  CSRF_INVALIDO: [403, 'Atualize o contexto do navegador.'],
  ACESSO_NEGADO: [403, 'Você não tem permissão para esta operação.'],
  NAO_ENCONTRADO: [404, 'Recurso não encontrado.'],
  ESTADO_INVALIDO: [409, 'A ação não está disponível no estado atual.'],
  DOCUMENTO_SUPERADO: [409, 'Selecione a versão atual do documento.'],
  JUSTIFICATIVA_OBRIGATORIA: [422, 'Informe a justificativa da divergência.'],
  INTERVALO_ALTERADO: [409, 'Atualize o estado do relógio.'],
  RESPONSAVEL_DEFINIDO: [409, 'Este pedido já foi atribuído.'],
  VERSAO_DESATUALIZADA: [
    409,
    'A solicitação mudou. Atualize os dados antes de continuar.',
  ],
  ARQUIVO_GRANDE: [413, 'O arquivo excede o limite de tamanho.'],
  TIPO_NAO_ACEITO: [415, 'Formato não aceito.'],
  CAMPO_INVALIDO: [422, 'Revise os dados informados.'],
  DESTINO_INATIVO: [422, 'Selecione um analista ativo.'],
  FAIXA_INVALIDA: [422, 'O valor mínimo não pode superar o máximo.'],
  MODALIDADE_INDISPONIVEL: [422, 'Selecione uma modalidade disponível.'],
  LIMITE_ENVIOS: [429, 'Aguarde antes de tentar novamente.'],
  CONTEUDO_INVALIDO: [422, 'Verifique o conteúdo do arquivo.'],
  CHAVE_REUTILIZADA: [409, 'A chave já identifica outro conteúdo.'],
  CATALOGO_ALTERADO: [409, 'Revise e confirme as novas condições.'],
  REFERENCIA_EXPIRADA: [409, 'Reenvie o arquivo temporário vencido.'],
  EVIDENCIA_INVALIDA: [422, 'Confira as versões de documento selecionadas.'],
  SEM_RENDA_COMPROVADA: [409, 'Não há renda comprovada disponível.'],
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
    readonly novaSimulacao?: object,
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
      ...(this.novaSimulacao ? { novaSimulacao: this.novaSimulacao } : {}),
    };
  }
}
