import { expect, it } from 'vitest';
import { ApiError } from '../api/error';
import { lerLogin } from './contexto';

const login = {
  id: '123456789012345678',
  nome: 'Pessoa Exemplo',
  perfil: 'ANALISTA',
  configurarPergunta: true,
  csrfToken: 'token-ficticio',
  expiraEm: '2026-12-31T23:00:00Z',
};

it('extrai usuário e CSRF de ID04 sem carregar dados adicionais', () => {
  expect(lerLogin(login)).toEqual({
    usuario: {
      id: login.id,
      nome: login.nome,
      perfil: 'ANALISTA',
      configurarPergunta: true,
    },
    csrfToken: login.csrfToken,
  });
  expect(
    lerLogin({
      ...login,
      perfil: 'CLIENTE',
      configurarPergunta: false,
    }).usuario.perfil,
  ).toBe('CLIENTE');
});

it.each([
  null,
  [],
  { ...login, id: 22 },
  { ...login, id: '0003' },
  { ...login, nome: ' ' },
  { ...login, nome: 'a'.repeat(151) },
  { ...login, csrfToken: '' },
  { ...login, perfil: 'OUTRO' },
  { ...login, configurarPergunta: 'true' },
  { ...login, perfil: 'CLIENTE' },
  { ...login, expiraEm: 'dezembro' },
  { ...login, expiraEm: '2026-12-31T23:00:00-03:00' },
])('recusa ID04 fora do formato', (value) => {
  expect(() => lerLogin(value)).toThrowError(ApiError);
});
