import { SetMetadata } from '@nestjs/common';
import type { PoliticaLimite } from '../application/limitador';

export type AcessoRota =
  'publica' | 'contexto' | 'visitante' | 'sessao' | 'cliente' | 'analista';

export interface OpcoesPoliticaRota {
  acesso?: AcessoRota;
  limite?: PoliticaLimite;
  operacao?: string;
  tipoCorpo?: 'multipart/form-data' | 'ignorar';
  parametrosId?: readonly string[];
  docs?: boolean;
  cadastro?: boolean;
}

export const CHAVE_POLITICA_ROTA = Symbol('política da rota');

export const PoliticaRota = (politica: OpcoesPoliticaRota) =>
  SetMetadata(CHAVE_POLITICA_ROTA, politica);
