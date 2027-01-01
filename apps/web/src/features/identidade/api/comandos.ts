import type { components } from '@libera-ai/api-client';
import { z } from 'zod';
import { invalidResponse, type ApiRequest } from '../../../shared/api/request';
import { perguntaCodigo } from '../model/formularios';

type Schemas = components['schemas'];
const expiracao = z.iso.datetime();

const tentativaSchema = z.object({
  tentativa: z.string().min(1),
  pergunta: perguntaCodigo,
  expiraEm: expiracao,
});

const autorizacaoSchema = z.object({
  autorizacao: z.string().min(1),
  expiraEm: expiracao,
});

export type Tentativa = z.output<typeof tentativaSchema>;
export type Autorizacao = z.output<typeof autorizacaoSchema>;

function decodificar<T>(
  result: { data?: unknown; response: Response },
  expectedStatus: number,
  schema: z.ZodType<T>,
) {
  if (result.response.status !== expectedStatus)
    throw invalidResponse(result.response.status);
  const data = schema.safeParse(result.data);
  if (!data.success) throw invalidResponse(result.response.status);
  return { data: data.data, response: result.response };
}

const contaSchema = z.object({ contaAtiva: z.literal(true) });

function semConteudo(result: { response: Response }) {
  if (result.response.status !== 204)
    throw invalidResponse(result.response.status);
  return result;
}

export function cadastrar(
  request: ApiRequest,
  body: Schemas['CadastrarClienteEntrada'],
  signal: AbortSignal,
) {
  return request(async (api, options) =>
    decodificar(
      await api.POST('/clientes', { ...options, body, signal }),
      201,
      contaSchema,
    ),
  );
}

export function iniciarRecuperacao(
  request: ApiRequest,
  body: Schemas['IniciarRecuperacaoEntrada'],
  signal: AbortSignal,
) {
  return request(async (api, options) =>
    decodificar(
      await api.POST('/recuperacao/tentativas', { ...options, body, signal }),
      200,
      tentativaSchema,
    ),
  );
}

export function validarResposta(
  request: ApiRequest,
  body: Schemas['ValidarRespostaRecuperacaoEntrada'],
  signal: AbortSignal,
) {
  return request(async (api, options) =>
    decodificar(
      await api.POST('/recuperacao/validacoes', { ...options, body, signal }),
      200,
      autorizacaoSchema,
    ),
  );
}

export function redefinirSenha(
  request: ApiRequest,
  body: Schemas['RedefinirSenhaEntrada'],
  signal: AbortSignal,
) {
  return request(async (api, options) =>
    semConteudo(
      await api.POST('/recuperacao/redefinicoes', { ...options, body, signal }),
    ),
  );
}

export function configurarPergunta(
  request: ApiRequest,
  body: Schemas['ConfigurarPerguntaInicialEntrada'],
  signal: AbortSignal,
) {
  return request(async (api, options) =>
    semConteudo(await api.PUT('/conta/pergunta', { ...options, body, signal })),
  );
}
