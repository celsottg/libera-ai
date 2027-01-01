import { z } from 'zod';
import { validarCpf } from '../../../shared/lib/cpf';
import {
  normalizarEmail,
  normalizarNome,
  normalizarResposta,
} from '../../../shared/lib/normalizacao';
import { senhaExcedeBytes } from '../../../shared/lib/senha';

const formatoEmail =
  /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/i;

const email = z
  .string()
  .transform(normalizarEmail)
  .refine(
    (valor) => valor.length <= 254 && formatoEmail.test(valor),
    'Informe um e-mail válido.',
  );

const resposta = z
  .string()
  .transform(normalizarResposta)
  .refine(
    (valor) => valor.length > 0 && [...valor].length <= 200,
    'Informe uma resposta de até 200 caracteres.',
  );

export const perguntaCodigo = z.enum(
  ['NOME_MAE', 'PRIMEIRO_ANIMAL', 'FILME_FAVORITO'],
  'Selecione uma pergunta.',
);

const nome = z
  .string()
  .transform(normalizarNome)
  .refine(
    (valor) =>
      valor.length > 0 && [...valor].length <= 150 && !valor.includes('\0'),
    'Informe um nome de até 150 caracteres, sem caracteres inválidos.',
  );

const cpf = z.string().transform((valor, ctx) => {
  const digitos = validarCpf(valor.trim());
  if (!digitos) {
    ctx.issues.push({
      code: 'custom',
      input: valor,
      message: 'Informe um CPF válido.',
    });
    return z.NEVER;
  }
  return digitos;
});

const senha = (minimo: 1 | 15) =>
  z
    .string()
    .refine(
      (valor) => [...valor].length >= minimo,
      minimo === 1 ? 'Informe a senha.' : 'Use pelo menos 15 caracteres.',
    )
    .refine(
      (valor) => !senhaExcedeBytes(valor),
      'A senha deve ter até 72 bytes.',
    );

export const entrarSchema = z.object({ email, senha: senha(1) });

export const perguntaSchema = z.object({
  pergunta: z.string().pipe(perguntaCodigo),
  resposta,
});

const respostaESenha = z.object({ resposta: z.string(), senha: z.string() });

export const cadastroSchema = z
  .object({
    nome,
    email,
    cpf,
    senha: senha(15),
    ...perguntaSchema.shape,
  })
  .refine((valores) => valores.resposta !== normalizarResposta(valores.senha), {
    path: ['resposta'],
    message: 'Use uma resposta diferente da senha.',
    when: ({ value }) => respostaESenha.safeParse(value).success,
  });

export const emailRecuperacaoSchema = z.object({ email });
export const respostaRecuperacaoSchema = z.object({ resposta });
export const redefinirSchema = z
  .object({
    novaSenha: senha(15),
    confirmacaoSenha: z.string(),
  })
  .refine(({ novaSenha, confirmacaoSenha }) => novaSenha === confirmacaoSenha, {
    path: ['confirmacaoSenha'],
    message: 'As senhas devem ser iguais.',
  });
