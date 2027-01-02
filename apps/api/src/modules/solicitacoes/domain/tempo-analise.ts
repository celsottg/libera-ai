export interface IntervaloAnalise {
  intervaloId: string;
  iniciadoEm: Date;
  encerradoEm: Date | null;
}

export function instanteNaoAnterior(instante: number, limite: Date): Date {
  return new Date(Math.max(instante, limite.getTime()));
}

export function tempoAtivoMs(
  intervalos: readonly IntervaloAnalise[],
  instante: number,
): number {
  return intervalos.reduce(
    (total, { iniciadoEm, encerradoEm }) =>
      total +
      (encerradoEm ?? instanteNaoAnterior(instante, iniciadoEm)).getTime() -
      iniciadoEm.getTime(),
    0,
  );
}

export function intervaloPublico(intervalo: IntervaloAnalise) {
  return {
    intervaloId: intervalo.intervaloId,
    iniciadoEm: intervalo.iniciadoEm.toISOString(),
    encerradoEm: intervalo.encerradoEm?.toISOString() ?? null,
  };
}
