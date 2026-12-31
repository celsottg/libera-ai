import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { components } from '@libera-ai/api-client';

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Example = { value: Json };
type Response = {
  $ref?: string;
  headers?: Record<string, { example?: string | number }>;
  content?: { 'application/json'?: { examples?: Record<string, Example> } };
};
type Operation = { 'x-caso': string; responses: Record<string, Response> };
type Contract = {
  paths: Record<string, Record<string, Operation>>;
  components: { responses: Record<string, Response> };
};

const contractPath = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../docs/api/openapi.json',
);
const contract = JSON.parse(readFileSync(contractPath, 'utf8')) as Contract;

const operations = new Map(
  Object.entries(contract.paths).flatMap(([path, operations]) =>
    Object.entries(operations).map(
      ([method, operation]) =>
        [operation['x-caso'], { path, method, operation }] as const,
    ),
  ),
);

export function apiExample(caseId: string, status: number, example?: string) {
  const entry = operations.get(caseId);
  const direct = entry?.operation.responses[status];
  const ref = direct?.$ref?.split('/').at(-1);
  const response = ref ? contract.components.responses[ref] : direct;
  if (!entry || !response)
    throw new Error(`Resposta ausente no OpenAPI (${caseId}, ${status}).`);

  const examples = response.content?.['application/json']?.examples;
  const name = example ?? Object.keys(examples ?? {})[0];
  if (name !== undefined && !examples?.[name]) {
    throw new Error(
      `Exemplo ausente no OpenAPI (${caseId}, ${status}, ${name}).`,
    );
  }
  const headers = Object.fromEntries(
    Object.entries(response.headers ?? {})
      .filter(
        ([header, value]) =>
          header.toLowerCase() !== 'set-cookie' && value.example !== undefined,
      )
      .map(([header, value]) => [header, String(value.example)]),
  );
  return {
    path: entry.path,
    method: entry.method,
    status,
    body: name ? examples?.[name]?.value : undefined,
    headers,
  };
}

export function contextoExample(
  profile: 'visitante' | 'cliente' | 'analista' | 'analistaPrimeiroAcesso',
) {
  const context = apiExample(
    'AP1',
    200,
    profile === 'analista' ? 'analistaPrimeiroAcesso' : profile,
  ).body as components['schemas']['ContextoNavegador'];
  const copy = structuredClone(context);
  if (profile === 'analista' && copy.usuario)
    copy.usuario.configurarPergunta = false;
  return copy;
}
