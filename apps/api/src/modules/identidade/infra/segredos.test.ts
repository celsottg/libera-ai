import { Segredos } from './segredos';

const chave = 'identidade-ficticia-apenas-em-teste-12345';

test('as referências reais e fictícias são opacas e têm o mesmo comprimento', () => {
  const segredos = new Segredos(chave);
  const tentativa = {
    id: segredos.uuid(),
    pergunta: 'FILME_FAVORITO' as const,
    chaveConta: segredos.chaveLimite('exemplo@example.test'),
    expiraEm: 300_000,
  };
  const real = segredos.emitirDesafio({ ...tentativa, usuarioId: 123456n });
  const ficticia = segredos.emitirDesafio({ ...tentativa, usuarioId: null });
  expect(real).toHaveLength(ficticia.length);
  expect(segredos.validarDesafio(real)).toEqual({
    ...tentativa,
    usuarioId: 123456n,
  });
  expect(segredos.validarDesafio(ficticia)).toEqual({
    ...tentativa,
    usuarioId: null,
  });
  expect(new Segredos(chave + 'diferente').validarDesafio(real)).toBeNull();
});

test('os tokens só abrem com os dados associados à sessão original', () => {
  const segredos = new Segredos(chave);
  const tokens = {
    accessToken: 'acesso-ficticio',
    refreshToken: 'renovacao-ficticia',
    expiraEm: 360_000,
  };
  const hash = segredos.hashToken(segredos.token());
  const cifra = segredos.cifrarTokens(tokens, hash);
  expect(Buffer.from(cifra).includes(tokens.accessToken)).toBe(false);
  expect(segredos.decifrarTokens(cifra, hash)).toEqual(tokens);
  expect(() => segredos.decifrarTokens(cifra, 'outra-sessao')).toThrow();
});
