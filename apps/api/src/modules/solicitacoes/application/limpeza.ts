import type { StorageComprovantes } from './portas';

const horaMs = 60 * 60 * 1000;
export const intervaloLimpezaMs = horaMs / 2;
const lote = 100;

export class LimpezaTemporarios {
  private encerrada = false;
  private emExecucao: Promise<void> | undefined;

  constructor(
    private readonly storage: Pick<StorageComprovantes, 'listar' | 'remover'>,
    private readonly buscarVinculados: (
      objetos: string[],
    ) => Promise<readonly string[]>,
    private readonly emConfirmacao: (objeto: string) => boolean,
    private readonly agora: () => number,
    private readonly validadeMs: number,
    private readonly falhou: () => void,
  ) {}

  executar() {
    if (this.encerrada) return Promise.resolve();
    return (this.emExecucao ??= this.limpar()
      .catch(this.falhou)
      .finally(() => {
        this.emExecucao = undefined;
      }));
  }

  encerrar() {
    this.encerrada = true;
    return this.emExecucao;
  }

  private async limpar() {
    const corte = this.agora() - Math.max(2 * this.validadeMs, horaMs);
    const candidatos: string[] = [];
    for await (const { objeto, criadoEm } of this.storage.listar()) {
      if (this.encerrada) return;
      if (
        objeto.startsWith('envios/') &&
        criadoEm < corte &&
        !this.emConfirmacao(objeto)
      )
        candidatos.push(objeto);
    }
    const desvinculados: string[] = [];
    for (let i = 0; i < candidatos.length; i += lote) {
      if (this.encerrada) return;
      const pagina = candidatos
        .slice(i, i + lote)
        .filter((objeto) => !this.emConfirmacao(objeto));
      if (!pagina.length) continue;
      const vinculados = new Set(await this.buscarVinculados(pagina));
      desvinculados.push(...pagina.filter((objeto) => !vinculados.has(objeto)));
    }
    for (let i = 0; i < desvinculados.length; i += lote) {
      if (this.encerrada) return;
      const objetos = desvinculados
        .slice(i, i + lote)
        .filter((objeto) => !this.emConfirmacao(objeto));
      if (objetos.length) await this.storage.remover(objetos);
    }
  }
}
