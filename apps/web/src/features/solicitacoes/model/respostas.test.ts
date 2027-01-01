import { expect, it } from 'vitest';
import { apiExample } from '../../../../tests/msw/examples';
import { analistasAtivosSchema, detalheSchema } from './respostas';

it('S03 distingue a resposta do responsável e descarta campos desconhecidos', () => {
  const exemplo = apiExample('S03', 200, 'responsavel').body as object;
  const resultado = detalheSchema.parse({
    ...exemplo,
    justificativa: 'Interna',
  });
  expect(resultado.visao).toBe('RESPONSAVEL');
  expect(resultado).not.toHaveProperty('justificativa');
});

it('S03 rejeita resposta do responsável que não tem relógio', () => {
  const exemplo = apiExample('S03', 200, 'responsavel').body as object;
  expect(
    detalheSchema.safeParse({ ...exemplo, relogio: undefined }).success,
  ).toBe(false);
});

it('AP2 e S03 contam pontos de código no limite do nome', () => {
  const nome = '𠮷'.repeat(150);
  const dados = { itens: [{ id: '9', nome }] };
  const pedido = apiExample('S03', 200, 'responsavel').body as object;
  expect(analistasAtivosSchema.safeParse(dados).success).toBe(true);
  expect(
    detalheSchema.safeParse({ ...pedido, nomeCliente: nome }).success,
  ).toBe(true);
  expect(
    detalheSchema.safeParse({ ...pedido, nomeCliente: nome + '𠮷' }).success,
  ).toBe(false);
});
