import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';

// O documento OpenAPI é heterogêneo e validado pelo próprio contrato.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Objeto = Record<string, any>;
type Resposta = {
  status: number;
  headers: Record<string, unknown>;
  body: unknown;
  text?: string;
};
const contrato: Objeto = JSON.parse(
  readFileSync(resolve(__dirname, '../../../../docs/api/openapi.json'), 'utf8'),
);

function resolverReferencia(valor: Objeto): Objeto {
  if (!valor.$ref) return valor;
  const caminho = String(valor.$ref).split('/').slice(1);
  return caminho.reduce(
    (atual: Objeto, parte: string) =>
      atual[parte.replace(/~1/g, '/').replace(/~0/g, '~')],
    contrato,
  );
}

/** Valida status, cabeçalhos e corpo pela operação identificada por x-caso. */
export function validarContrato(caso: string, resposta: Resposta): void {
  const operacoes = Object.values(contrato.paths as Objeto).flatMap((caminho) =>
    Object.values(caminho as Objeto),
  ) as Objeto[];
  const operacao = operacoes.find((item) => item['x-caso'] === caso);
  if (!operacao) throw new Error(`Operação não encontrada: ${caso}`);
  const declaracao =
    operacao.responses[String(resposta.status)] ?? operacao.responses.default;
  if (!declaracao) throw new Error(`Status não declarado: ${resposta.status}`);
  const especificacao = resolverReferencia(declaracao);
  const ajv = new Ajv2020({ strict: false, allErrors: true });
  addFormats(ajv);
  ajv.addSchema(contrato, 'contrato');
  for (const [nome, header] of Object.entries(especificacao.headers ?? {}) as [
    string,
    Objeto,
  ][]) {
    const definicao = resolverReferencia(header);
    const cabecalho = resposta.headers[nome.toLowerCase()];
    const valor =
      nome.toLowerCase() === 'set-cookie' &&
      Array.isArray(cabecalho) &&
      cabecalho.every((item) => typeof item === 'string') &&
      cabecalho.length > 0
        ? cabecalho.join('\n')
        : cabecalho;
    // Cache-Control é prescrito pelo contrato mesmo quando o campo required é omitido.
    const obrigatorio =
      definicao.required === true ||
      (['cache-control', 'retry-after'].includes(nome.toLowerCase()) &&
        definicao.required !== false);
    if (valor === undefined) {
      if (obrigatorio)
        throw new Error(`Cabeçalho obrigatório ausente: ${nome}`);
      continue;
    }
    const valorTipado =
      definicao.schema?.type === 'integer' &&
      typeof valor === 'string' &&
      /^[0-9]+$/.test(valor)
        ? Number(valor)
        : valor;
    if (definicao.schema && !ajv.validate(definicao.schema, valorTipado))
      throw new Error(`Cabeçalho inválido: ${nome}`);
  }
  const conteudos = especificacao.content ?? {};
  if (!Object.keys(conteudos).length) return;
  const tipo = String(resposta.headers['content-type'] ?? '')
    .split(';')[0]!
    .trim()
    .toLowerCase();
  const conteudo = conteudos[tipo];
  if (!conteudo) throw new Error(`Content-Type não declarado: ${tipo}`);
  const corpo =
    tipo === 'application/json' || tipo.endsWith('+json')
      ? resposta.body
      : resposta.text;
  const esquema = { ...conteudo.schema, components: contrato.components };
  if (!ajv.validate(esquema, corpo))
    throw new Error(`Corpo inválido: ${ajv.errorsText(ajv.errors)}`);
}
