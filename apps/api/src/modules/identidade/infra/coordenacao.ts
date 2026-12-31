import type { Coordenacao, Renovacao } from '../application/portas';

export class CoordenacaoMemoria implements Coordenacao {
  private readonly contas = new Map<string, Promise<void>>();
  private readonly renovacoes = new Map<string, Promise<Renovacao>>();

  async porConta<T>(chave: string, agir: () => Promise<T>): Promise<T> {
    const anterior = this.contas.get(chave) ?? Promise.resolve();
    const resultado = anterior.then(agir);
    const concluida = resultado.then(
      () => undefined,
      () => undefined,
    );
    this.contas.set(chave, concluida);
    try {
      return await resultado;
    } finally {
      if (this.contas.get(chave) === concluida) this.contas.delete(chave);
    }
  }

  porRenovacao(
    chave: string,
    agir: () => Promise<Renovacao>,
  ): Promise<Renovacao> {
    const anterior = this.renovacoes.get(chave);
    if (anterior) return anterior;
    const atual = Promise.resolve()
      .then(agir)
      .finally(() => {
        this.renovacoes.delete(chave);
      });
    this.renovacoes.set(chave, atual);
    return atual;
  }

  renovacaoPendente(chave: string) {
    return this.renovacoes.get(chave);
  }
}
