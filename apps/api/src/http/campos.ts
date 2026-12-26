import Ajv, { type ValidateFunction } from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { ErroApi } from './erro-api';

const ajv = new Ajv();
addFormats(ajv);
const validadores = new Map<string, ValidateFunction>();

export type PassoNormalizacao =
  'LF' | 'NFC' | 'APARAR' | 'MINUSCULAS' | 'ESPACOS';

export interface RegraNormalizacao {
  passos: readonly PassoNormalizacao[];
  schema: {
    type: 'string';
    minLength?: number;
    maxLength?: number;
    pattern?: string;
    format?: 'email';
  };
}

export function validarIdCaminho(valor: unknown): string {
  if (typeof valor !== 'string' || !/^[1-9][0-9]{0,17}$/.test(valor))
    throw new ErroApi('NAO_ENCONTRADO');
  return valor;
}

export function validarPagina(valor?: unknown): number {
  if (valor === undefined) return 1;
  if (typeof valor === 'string' && /^[0-9]+$/.test(valor)) {
    const numero = Number(valor);
    if (Number.isSafeInteger(numero) && numero >= 1) return numero;
  }
  throw erroCampo('pagina');
}

const transformacoes: Record<PassoNormalizacao, (texto: string) => string> = {
  LF: (texto) => texto.replace(/\r\n?/g, '\n'),
  NFC: (texto) => texto.normalize('NFC'),
  APARAR: (texto) => texto.trim(),
  MINUSCULAS: (texto) => texto.toLowerCase(),
  ESPACOS: (texto) => texto.replace(/\s+/gu, ' '),
};

export function normalizarCampo(
  valor: unknown,
  passos: readonly PassoNormalizacao[],
): unknown {
  if (typeof valor !== 'string') return valor;
  return passos.reduce((texto, passo) => transformacoes[passo](texto), valor);
}

export function validarCampoNormalizado(
  valor: unknown,
  regra: RegraNormalizacao,
  campo: string,
): string {
  const normalizado = normalizarCampo(valor, regra.passos);
  if (
    typeof normalizado !== 'string' ||
    !validadorPara(regra.schema)(normalizado)
  )
    throw erroCampo(campo);
  return normalizado;
}

function validadorPara(schema: RegraNormalizacao['schema']): ValidateFunction {
  const chave = JSON.stringify(schema);
  let validar = validadores.get(chave);
  if (!validar) {
    // O esquema é definido pela rota. Instâncias equivalentes usam o mesmo código compilado.
    validar = ajv.compile(schema);
    validadores.set(chave, validar);
  }
  return validar;
}

function erroCampo(campo: string): ErroApi {
  return new ErroApi('CAMPO_INVALIDO', [
    {
      campo,
      codigo: 'CAMPO_INVALIDO',
      mensagem: 'Verifique o valor informado.',
    },
  ]);
}
