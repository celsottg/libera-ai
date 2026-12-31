import { FalhaIdentidade } from './falha';

interface JanelaLimite {
  maximo: number;
  janelaMs: number;
}

interface ReservaTentativa {
  devolver(): void;
}

export interface ReservarTentativa {
  reservar(chave: string, politica: JanelaLimite): number | ReservaTentativa;
}

export const LIMITES_IDENTIDADE = {
  cadastroOrigem: { maximo: 10, janelaMs: 10 * 60_000 },
  loginConta: { maximo: 5, janelaMs: 5 * 60_000 },
  loginOrigem: { maximo: 30, janelaMs: 5 * 60_000 },
  recuperacaoConta: { maximo: 5, janelaMs: 15 * 60_000 },
  recuperacaoOrigem: { maximo: 20, janelaMs: 15 * 60_000 },
};

export type LimitesIdentidade = Record<
  keyof typeof LIMITES_IDENTIDADE,
  JanelaLimite
>;

export class ControleTentativas {
  private readonly limites: LimitesIdentidade;

  constructor(
    private readonly limitador: ReservarTentativa,
    private readonly chaveProtegida: (valor: string) => string,
    limites: Partial<LimitesIdentidade> = {},
  ) {
    this.limites = { ...LIMITES_IDENTIDADE, ...limites };
    for (const { maximo, janelaMs } of Object.values(this.limites)) {
      if (![maximo, janelaMs].every((v) => Number.isSafeInteger(v) && v > 0))
        throw new RangeError(
          'As cotas de Identidade exigem inteiros positivos.',
        );
    }
  }

  contarCadastro(origem: string) {
    this.reservar([['cadastroOrigem', this.chaveProtegida(origem)]]);
  }

  reservarLogin(chaveConta: string, origem: string) {
    return this.reservar([
      ['loginConta', chaveConta],
      ['loginOrigem', this.chaveProtegida(origem)],
    ]);
  }

  reservarRecuperacao(chaveConta: string | undefined, origem: string) {
    return this.reservar([
      ...(chaveConta ? [['recuperacaoConta', chaveConta] as const] : []),
      ['recuperacaoOrigem', this.chaveProtegida(origem)],
    ]);
  }

  private reservar(
    chaves: ReadonlyArray<readonly [keyof LimitesIdentidade, string]>,
  ): ReservaTentativa {
    const reservas: ReservaTentativa[] = [];
    const devolver = () => reservas.forEach((reserva) => reserva.devolver());
    let retryAfter = 0;
    for (const [grupo, chave] of chaves) {
      const reserva = this.limitador.reservar(
        grupo + ':' + chave,
        this.limites[grupo],
      );
      if (typeof reserva === 'number')
        retryAfter = Math.max(retryAfter, reserva);
      else reservas.push(reserva);
    }
    if (retryAfter) {
      devolver();
      throw new FalhaIdentidade('LIMITE_TENTATIVAS', { retryAfter });
    }
    return { devolver };
  }
}
