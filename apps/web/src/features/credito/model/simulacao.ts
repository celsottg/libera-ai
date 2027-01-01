import type { components } from '@libera-ai/api-client';
import { z } from 'zod';
import { formatarCentavos, lerCentavos } from '../../../shared/lib/centavos';
import { lerPrazo } from '../../../shared/lib/prazo';
import {
  finalidadeSchema,
  modalidadesCredito,
  nomeModalidadeSchema,
} from '../../../shared/lib/simulacao-credito';
import { formatoTaxaMensal } from '../../../shared/lib/taxa-mensal';

const inteiroPositivo = z.int().positive();
const modalidadeSchema = z
  .strictObject({
    modalidade: z.enum(modalidadesCredito),
    nome: nomeModalidadeSchema,
    versaoModalidade: inteiroPositivo,
    taxaMensal: z.string().regex(formatoTaxaMensal),
    valorMinCentavos: inteiroPositivo,
    valorMaxCentavos: inteiroPositivo,
    parcelasMin: inteiroPositivo,
    parcelasMax: inteiroPositivo,
  })
  .refine(
    (item) =>
      item.valorMinCentavos <= item.valorMaxCentavos &&
      item.parcelasMin <= item.parcelasMax,
  );

export const catalogoSchema = z
  .strictObject({
    itens: z.array(modalidadeSchema),
    simulacaoDisponivel: z.boolean(),
  })
  .refine(
    ({ itens, simulacaoDisponivel }) =>
      simulacaoDisponivel === itens.length > 0 &&
      new Set(itens.map((item) => item.modalidade)).size === itens.length,
  ) satisfies z.ZodType<
  components['schemas']['ListarModalidadesVigentesSaida']
>;

export type ItemCatalogo = z.output<typeof modalidadeSchema>;
export const mensagemModalidade = 'Selecione uma modalidade disponível.';

const valorEmCentavos = z.string().transform((valor, contexto) => {
  const centavos = lerCentavos(valor);
  if (centavos !== undefined) return centavos;
  contexto.addIssue({ code: 'custom', message: 'Informe um valor em reais.' });
  return z.NEVER;
});
const prazoEmMeses = z.string().transform((texto, contexto) => {
  const parcelas = lerPrazo(texto);
  if (parcelas !== undefined) return parcelas;
  contexto.addIssue({
    code: 'custom',
    message: 'Informe o prazo em meses inteiros.',
  });
  return z.NEVER;
});

export function simulacaoFormSchema(item: ItemCatalogo | undefined) {
  return z.object({
    modalidade: z.string().transform((codigo, contexto) => {
      if (item && item.modalidade === codigo) return item.modalidade;
      contexto.addIssue({ code: 'custom', message: mensagemModalidade });
      return z.NEVER;
    }),
    valorCentavos: item
      ? valorEmCentavos.refine(
          (valor) =>
            valor >= item.valorMinCentavos && valor <= item.valorMaxCentavos,
          `Informe de ${formatarCentavos(item.valorMinCentavos)} a ${formatarCentavos(item.valorMaxCentavos)}.`,
        )
      : valorEmCentavos,
    parcelas: item
      ? prazoEmMeses.refine(
          (parcelas) =>
            parcelas >= item.parcelasMin && parcelas <= item.parcelasMax,
          `Informe de ${item.parcelasMin} a ${item.parcelasMax} meses.`,
        )
      : prazoEmMeses,
    finalidade: finalidadeSchema,
  });
}

type FormSchema = ReturnType<typeof simulacaoFormSchema>;
export type CamposSimulacao = z.input<FormSchema>;
export type EntradaSimulacao = z.output<FormSchema>;
