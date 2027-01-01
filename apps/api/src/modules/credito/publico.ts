import type { SimulacaoCredito } from './application/simulacao';

export { avaliarCondicoesCredito } from './domain/avaliacao';
export type { Termos } from './domain/price';
export type ConferirCondicoesDoEnvio =
  SimulacaoCredito['conferirCondicoesDoEnvio'];
