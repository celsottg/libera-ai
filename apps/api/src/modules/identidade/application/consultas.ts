import type { AtorAutenticado } from '../domain/modelo';
import { validarPergunta } from '../domain/modelo';
import { validarResposta, verificarCampos } from '../domain/validacao';
import { consultarBanco, FalhaIdentidade } from './falha';
import type { HashResposta, RepositorioIdentidade } from './portas';

const colador = new Intl.Collator('pt-BR');

export class ConsultasIdentidade {
  constructor(
    private readonly repositorio: Pick<
      RepositorioIdentidade,
      'definirPrimeiraPergunta' | 'listarAnalistasAtivos'
    >,
    private readonly respostas: Pick<HashResposta, 'gerar'>,
  ) {}

  async configurarPergunta(
    ator: AtorAutenticado,
    entrada: Record<string, unknown>,
  ) {
    if (ator.perfil !== 'ANALISTA') throw new FalhaIdentidade('ACESSO_NEGADO');
    verificarCampos(entrada, ['pergunta', 'resposta']);
    const pergunta = validarPergunta(entrada.pergunta);
    const resposta = validarResposta(entrada.resposta);
    const hash = await this.respostas.gerar(resposta);
    if (
      !(await consultarBanco(() =>
        this.repositorio.definirPrimeiraPergunta(ator.id, pergunta, hash),
      ))
    )
      throw new FalhaIdentidade('PERGUNTA_CONFIGURADA');
  }

  async analistasAtivos(ator: AtorAutenticado) {
    if (ator.perfil !== 'ANALISTA') throw new FalhaIdentidade('ACESSO_NEGADO');
    const ativos = await consultarBanco(() =>
      this.repositorio.listarAnalistasAtivos(),
    );
    // O contrato assume que o analista da sessão ainda consta da lista.
    if (!ativos.length) throw new FalhaIdentidade('SERVICO_INDISPONIVEL');
    const itens = ativos
      .sort(
        (a, b) =>
          colador.compare(a.nome, b.nome) ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      )
      .map(({ id, nome }) => ({ id: id.toString(), nome }));
    return { itens };
  }
}
