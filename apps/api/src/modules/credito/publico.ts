import type { SimulacaoCredito } from './application/simulacao';

import { modalidades } from './domain/catalogo';

export { modalidades };

export {
  avaliarCondicoesCredito,
  excedeComprometimento,
} from './domain/avaliacao';
export type { Termos } from './domain/price';
export type ConferirCondicoesDoEnvio =
  SimulacaoCredito['conferirCondicoesDoEnvio'];

export { validarTermosDoEnvio } from './application/simulacao';
export { escreverTaxaMensal } from './domain/taxa';

export function validarModalidade(codigo: string) {
  const modalidade = modalidades.find((opcao) => opcao === codigo);
  if (!modalidade) throw new Error('Modalidade gravada inválida.');
  return modalidade;
}
