import type { Limitador, PoliticaLimite } from '../application/limitador';
import type { Relogio } from '../application/relogio';

interface Janela {
  venceEm: number;
  usadas: number;
}

export class LimitadorEmMemoria implements Limitador {
  private readonly janelas = new Map<string, Janela>();
  private primeiroVencimento = Infinity;

  constructor(
    private readonly relogio: Pick<Relogio, 'agora'>,
    private readonly capacidade = 10_000,
  ) {
    if (!Number.isSafeInteger(capacidade) || capacidade < 1)
      throw new RangeError(
        'A capacidade do limitador deve ser um inteiro positivo.',
      );
  }

  consumir(
    chave: string,
    { maximo, janelaMs }: PoliticaLimite,
  ): number | undefined {
    if (
      !Number.isSafeInteger(maximo) ||
      maximo < 1 ||
      !Number.isSafeInteger(janelaMs) ||
      janelaMs < 1
    )
      throw new RangeError(
        'O limite e a duração da janela devem ser inteiros positivos.',
      );

    const agora = this.relogio.agora();
    if (agora >= this.primeiroVencimento) this.expirar(agora);
    const janela = this.janelas.get(chave);
    if (janela) {
      if (janela.usadas >= maximo) return this.espera(janela.venceEm, agora);
      janela.usadas++;
      return;
    }
    if (this.janelas.size >= this.capacidade)
      return this.espera(this.primeiroVencimento, agora);

    const venceEm = agora + janelaMs;
    this.janelas.set(chave, { venceEm, usadas: 1 });
    this.primeiroVencimento = Math.min(this.primeiroVencimento, venceEm);
  }

  private expirar(agora: number): void {
    this.primeiroVencimento = Infinity;
    for (const [chave, janela] of this.janelas) {
      if (janela.venceEm <= agora) this.janelas.delete(chave);
      else
        this.primeiroVencimento = Math.min(
          this.primeiroVencimento,
          janela.venceEm,
        );
    }
  }

  private espera(venceEm: number, agora: number): number {
    return Math.max(1, Math.ceil((venceEm - agora) / 1000));
  }
}
