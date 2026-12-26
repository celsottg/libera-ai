export interface PoliticaLimite {
  maximo: number;
  janelaMs: number;
}

export interface Limitador {
  consumir(chave: string, politica: PoliticaLimite): number | undefined;
}
