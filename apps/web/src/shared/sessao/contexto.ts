import type { components } from '@libera-ai/api-client';
import { createApiRequest, invalidResponse } from '../api/request';

export type Contexto = components['schemas']['ContextoNavegador'];
export type Usuario = NonNullable<Contexto['usuario']>;
export type LoginEntrada = components['schemas']['AutenticarUsuarioEntrada'];

const request = createApiRequest({ getCsrfToken: () => undefined });
const questionCodes = ['NOME_MAE', 'PRIMEIRO_ANIMAL', 'FILME_FAVORITO'];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUsuario(value: unknown): value is Usuario {
  return (
    isObject(value) &&
    typeof value.id === 'string' &&
    /^[1-9]\d{0,17}$/.test(value.id) &&
    typeof value.nome === 'string' &&
    value.nome.trim().length > 0 &&
    [...value.nome].length <= 150 &&
    ((value.perfil === 'CLIENTE' && value.configurarPergunta === false) ||
      (value.perfil === 'ANALISTA' &&
        typeof value.configurarPergunta === 'boolean'))
  );
}

export function lerLogin(
  value: unknown,
): Pick<Contexto, 'usuario' | 'csrfToken'> & { usuario: Usuario } {
  if (!isObject(value)) throw invalidResponse(200);
  const { csrfToken, expiraEm } = value;
  if (
    !isUsuario(value) ||
    typeof csrfToken !== 'string' ||
    !csrfToken ||
    typeof expiraEm !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(expiraEm) ||
    !Number.isFinite(Date.parse(expiraEm))
  ) {
    throw invalidResponse(200);
  }
  const { id, nome, perfil, configurarPergunta } = value;
  return { usuario: { id, nome, perfil, configurarPergunta }, csrfToken };
}

function isContexto(value: unknown): value is Contexto {
  return (
    isObject(value) &&
    (value.usuario === null || isUsuario(value.usuario)) &&
    typeof value.csrfToken === 'string' &&
    value.csrfToken.length > 0 &&
    Array.isArray(value.perguntas) &&
    value.perguntas.length === questionCodes.length &&
    value.perguntas.every(
      (p: unknown) => isObject(p) && typeof p.texto === 'string',
    ) &&
    questionCodes.every((code) =>
      (value.perguntas as unknown[]).some(
        (p) => isObject(p) && p.codigo === code,
      ),
    )
  );
}

export async function obterContexto(signal?: AbortSignal): Promise<Contexto> {
  const data: unknown = await request((api, options) =>
    api.GET('/contexto', { ...options, signal }),
  );
  if (!isContexto(data)) throw invalidResponse(200);
  return data;
}
