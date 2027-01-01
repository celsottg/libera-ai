import type { components } from '@libera-ai/api-client';
import { z } from 'zod';
import {
  finalidadeSchema,
  modalidadesCredito,
} from '../../../shared/lib/simulacao-credito';
import { formatoTaxaMensal } from '../../../shared/lib/taxa-mensal';
import { maximoBytes, statusPedido, tiposMime } from './pedido';

const id = z.string().regex(/^[1-9][0-9]{0,17}$/);
const instante = z.iso.datetime();
const inteiroPositivo = z.int().positive();
const valorCredito = z.int().min(100_000).max(5_000_000);
const parcelas = z.int().min(6).max(48);
const renda = z.int().min(1).max(100_000_000);
const taxa = z.string().regex(formatoTaxaMensal);
const status = z.enum(
  Object.keys(statusPedido) as [
    keyof typeof statusPedido,
    ...(keyof typeof statusPedido)[],
  ],
);
const categoria = z.enum(['IDENTIDADE', 'RENDA', 'COMPLEMENTAR']);
const texto = z.string().max(1000).regex(/\S/);
const mascaraRenda = z.literal('R$ ••••,••');

const linha = z.object({
  id,
  status,
  versao: inteiroPositivo,
  modalidade: z.enum(modalidadesCredito),
  valorCentavos: valorCredito,
  parcelas,
  enviadaEm: instante,
});
export const reciboSchema = z.object({
  id,
  status: z.literal('SOLICITADA'),
  versao: z.literal(1),
  enviadaEm: instante,
}) satisfies z.ZodType<components['schemas']['RegistrarSolicitacaoSaida']>;
export const listaSchema = z.object({
  itens: z.array(linha),
  pagina: z.number().int().positive(),
  tamanho: z.int().min(1).max(100),
  total: z.int().nonnegative(),
}) satisfies z.ZodType<components['schemas']['ListarMinhasSolicitacoesSaida']>;
export const temporarioSchema = z.object({
  referencia: z.string().min(1),
  expiraEm: instante,
  tipoMime: z.enum(tiposMime),
  tamanhoBytes: z.int().min(1).max(maximoBytes),
}) satisfies z.ZodType<components['schemas']['EnviarArquivoSaida']>;

const arquivo = z.object({
  arquivoId: id,
  nomeOriginal: z
    .string()
    .regex(/^[^/\\]*[^/\\\s][^/\\]*$/u)
    .refine((nome) => [...nome].length <= 255),
  tipoMime: z.enum(tiposMime),
  tamanhoBytes: z.int().min(1).max(maximoBytes),
  disponivel: z.boolean(),
});
const documento = z.object({
  documentoId: id,
  categoria,
  descricao: texto,
  versoes: z.array(
    z.object({
      versaoDocumentoId: id,
      numero: inteiroPositivo,
      tipo: z.enum([
        'RG',
        'CNH',
        'HOLERITE',
        'EXTRATO_BANCARIO',
        'COMPLEMENTAR',
      ]),
      confirmadaEm: instante,
      arquivos: z.array(arquivo).min(1).max(3),
    }),
  ),
});
const pendencia = z.object({
  pendenciaId: id,
  itens: z
    .array(
      z.object({
        itemId: id,
        documentoId: id,
        categoria,
        descricao: texto,
        instrucao: texto,
        entregue: z.boolean(),
      }),
    )
    .min(1),
});
const proposta = z.object({
  valorCentavos: valorCredito,
  taxaMensal: taxa,
  parcelas,
  parcelaRegularCentavos: inteiroPositivo,
  ultimaParcelaCentavos: inteiroPositivo,
  maiorParcelaCentavos: inteiroPositivo,
  jurosCentavos: z.int().nonnegative(),
  totalCentavos: inteiroPositivo,
  venceEm: instante,
  vencida: z.boolean(),
});
export const detalheSchema = linha.extend({
  visao: z.literal('TITULAR'),
  finalidade: finalidadeSchema,
  versaoModalidade: inteiroPositivo,
  taxaMensal: taxa,
  cpfMascarado: z.literal('•••.•••.•••-••'),
  rendaDeclaradaMascarada: mascaraRenda,
  rendaComprovadaMascarada: mascaraRenda.nullable(),
  documentos: z.array(documento),
  pendencia: pendencia.nullable(),
  proposta: proposta.nullable(),
  podeComentar: z.boolean(),
  cronologia: z
    .array(
      z.object({
        status,
        ocorridoEm: instante,
        mensagemAoCliente: texto.nullable(),
      }),
    )
    .min(1),
}) satisfies z.ZodType<components['schemas']['DetalheTitular']>;
export const revelacaoSchema = z.discriminatedUnion('campo', [
  z.object({ campo: z.literal('CPF'), cpf: z.string().regex(/^[0-9]{11}$/) }),
  z.object({ campo: z.literal('RENDA_DECLARADA'), valorCentavos: renda }),
  z.object({ campo: z.literal('RENDA_COMPROVADA'), valorCentavos: renda }),
]) satisfies z.ZodType<components['schemas']['RevelarCampoSaida']>;

export type DetalheTitular = z.output<typeof detalheSchema>;
export type Campo = z.output<typeof revelacaoSchema>['campo'];
