import type { components } from '@libera-ai/api-client';
import { z } from 'zod';
import { normalizarTextoLivre } from './normalizacao';
import { formatoTaxaMensal } from './taxa-mensal';

export const modalidadesCredito = [
  'PESSOAL',
  'CONSIGNADO',
  'VEICULOS',
] as const;
export const nomeModalidadeSchema = z
  .string()
  .refine((texto) => Boolean(texto.trim()) && [...texto].length <= 1000);
export const finalidadeSchema = z
  .string()
  .transform(normalizarTextoLivre)
  .refine(
    (texto) =>
      texto.length > 0 && [...texto].length <= 200 && !texto.includes('\0'),
    'Informe a finalidade em até 200 caracteres.',
  );

const inteiroPositivo = z.int().positive();
export const simulacaoCreditoSchema = z.strictObject({
  modalidade: z.enum(modalidadesCredito),
  versaoModalidade: inteiroPositivo,
  valorCentavos: inteiroPositivo,
  taxaMensal: z.string().regex(formatoTaxaMensal),
  parcelas: inteiroPositivo,
  parcelaRegularCentavos: inteiroPositivo,
  ultimaParcelaCentavos: inteiroPositivo,
  maiorParcelaCentavos: inteiroPositivo,
  jurosCentavos: z.int().nonnegative(),
  totalCentavos: inteiroPositivo,
}) satisfies z.ZodType<components['schemas']['Simulacao']>;

export const termosSimuladosSchema = z.strictObject({
  simulacao: simulacaoCreditoSchema,
  finalidade: finalidadeSchema,
  nomeModalidade: nomeModalidadeSchema,
});
export type TermosSimulados = z.output<typeof termosSimuladosSchema>;
