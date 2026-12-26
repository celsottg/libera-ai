import { SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import type { PoliticaLimite } from '../application/limitador';

export interface OpcoesPoliticaRota {
  sessao?: (
    requisicao: Request,
  ) => string | undefined | Promise<string | undefined>;
  acesso?: (requisicao: Request) => void | Promise<void>;
  limite?: PoliticaLimite;
  operacao?: string;
  tipoCorpo?: 'multipart/form-data';
}

export const CHAVE_POLITICA_ROTA = Symbol('política da rota');

export const PoliticaRota = (politica: OpcoesPoliticaRota) =>
  SetMetadata(CHAVE_POLITICA_ROTA, politica);
