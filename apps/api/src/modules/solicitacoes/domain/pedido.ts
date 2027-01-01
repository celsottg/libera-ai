export type StatusPedido =
  | 'SOLICITADA'
  | 'EM_ANALISE'
  | 'PENDENTE_DOCUMENTACAO'
  | 'APROVADA'
  | 'REPROVADA'
  | 'CONTRATADA'
  | 'CANCELADA';

export interface AtorPedido {
  id: string;
  perfil: 'CLIENTE' | 'ANALISTA';
}

export function propostaVencida(
  status: StatusPedido,
  prazo: number,
  instante: number,
) {
  return status === 'APROVADA' && instante >= prazo;
}

export function conversaAberta(status: StatusPedido, vencida: boolean) {
  return (
    !vencida &&
    status !== 'REPROVADA' &&
    status !== 'CONTRATADA' &&
    status !== 'CANCELADA'
  );
}
