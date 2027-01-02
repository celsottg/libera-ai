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
const nome = z.string().max(150).regex(/\S/u);
export const riscoSchema = z.enum(['BAIXO', 'MEDIO', 'ALTO']);
const analista = z.object({ id, nome });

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
export const filaSchema = listaSchema.extend({
  itens: z.array(
    linha.extend({
      risco: riscoSchema.nullable(),
      alertaInicial: z.boolean(),
      responsavel: analista.nullable(),
    }),
  ),
}) satisfies z.ZodType<components['schemas']['ConsultarFilaSaida']>;
export const analistasAtivosSchema = z.object({
  itens: z.array(analista),
}) satisfies z.ZodType<components['schemas']['AnalistasAtivos']>;
export const atribuicaoSchema = z.object({
  id,
  versao: inteiroPositivo.min(2),
  status: z.literal('SOLICITADA'),
  responsavel: analista,
}) satisfies z.ZodType<components['schemas']['AtribuirResponsavelSaida']>;
export const transferenciaSchema = z.object({
  id,
  versao: inteiroPositivo.min(2),
  transferida: z.literal(true),
}) satisfies z.ZodType<components['schemas']['TransferirSolicitacaoSaida']>;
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
const detalheComum = linha.extend({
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
});
const detalheTitular = detalheComum.extend({
  visao: z.literal('TITULAR'),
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
const intervalo = z.object({
  intervaloId: id,
  iniciadoEm: instante,
  encerradoEm: instante.nullable(),
});
const conferencia = z.object({
  versaoDocumentoId: id,
  conferidaEm: instante,
  excedeLimite: z.boolean(),
});
const tempoAtivoMs = z.int().nonnegative();

export const inicioAnaliseSchema = z.object({
  id,
  versao: inteiroPositivo,
  status: z.literal('EM_ANALISE'),
  intervalo: intervalo.extend({ encerradoEm: z.null() }),
}) satisfies z.ZodType<components['schemas']['IniciarAnaliseSaida']>;

export const pausaAnaliseSchema = z.object({
  intervalo: intervalo.extend({ encerradoEm: instante }),
  tempoAtivoMs,
}) satisfies z.ZodType<components['schemas']['PausarAnaliseSaida']>;

export const retomadaAnaliseSchema = z.object({
  intervalo: intervalo.extend({ encerradoEm: z.null() }),
  tempoAtivoMs,
}) satisfies z.ZodType<components['schemas']['RetomarAnaliseSaida']>;

export const classificarRiscoSchema = z.object({
  id,
  versao: inteiroPositivo,
  risco: riscoSchema,
}) satisfies z.ZodType<components['schemas']['ClassificarRiscoSaida']>;

export const conferirRendaSchema = z.object({
  id,
  versao: inteiroPositivo,
  conferencia,
  minutaExcedeLimite: z.boolean().nullable(),
}) satisfies z.ZodType<components['schemas']['ConferirRendaSaida']>;

const detalheResponsavel = detalheComum.extend({
  visao: z.literal('RESPONSAVEL'),
  nomeCliente: nome,
  risco: riscoSchema.nullable(),
  alertaInicial: z.boolean(),
  conferencia: conferencia.nullable(),
  relogio: z.object({
    ultimoIntervalo: intervalo.nullable(),
    tempoAtivoMs,
  }),
  minuta: z
    .object({ valorCentavos: valorCredito, taxaMensal: taxa, parcelas })
    .nullable(),
}) satisfies z.ZodType<components['schemas']['DetalheResponsavel']>;
export const detalheSchema = z.discriminatedUnion('visao', [
  detalheTitular,
  detalheResponsavel,
]);
export const revelacaoSchema = z.discriminatedUnion('campo', [
  z.object({ campo: z.literal('CPF'), cpf: z.string().regex(/^[0-9]{11}$/) }),
  z.object({ campo: z.literal('RENDA_DECLARADA'), valorCentavos: renda }),
  z.object({ campo: z.literal('RENDA_COMPROVADA'), valorCentavos: renda }),
]) satisfies z.ZodType<components['schemas']['RevelarCampoSaida']>;

export type DetalhePedido = z.output<typeof detalheSchema>;
export type DetalheTitular = z.output<typeof detalheTitular>;
export type DetalheResponsavel = z.output<typeof detalheResponsavel>;
export type ItemFila = z.output<typeof filaSchema>['itens'][number];
export type Campo = z.output<typeof revelacaoSchema>['campo'];
