import { codigoSeguro } from './diagnostico';

it('preserva o SQLSTATE 23505 como identificador de diagnóstico', () => {
  expect(codigoSeguro({ code: '23505' })).toBe('23505');
});
