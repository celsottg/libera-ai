export const statusDoPedido = [
  'SOLICITADA',
  'EM_ANALISE',
  'PENDENTE_DOCUMENTACAO',
  'APROVADA',
  'REPROVADA',
  'CONTRATADA',
  'CANCELADA',
] as const;

export type StatusPedido = (typeof statusDoPedido)[number];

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
  return !vencida && !pedidoEncerrado(status);
}

export function pedidoEncerrado(status: StatusPedido) {
  return (
    status === 'REPROVADA' || status === 'CONTRATADA' || status === 'CANCELADA'
  );
}
