import { validarContrato } from './suporte/contrato';

const corpo = { pronta: true };
const resposta = () => ({
  status: 200,
  headers: { 'cache-control': 'no-store', 'content-type': 'application/json' },
  body: { ...corpo },
});

describe('validador do contrato OP1', () => {
  it('aceita resposta conforme o contrato', () =>
    expect(() => validarContrato('OP1', resposta())).not.toThrow());
  it('rejeita campo adicional', () =>
    expect(() =>
      validarContrato('OP1', {
        ...resposta(),
        body: { ...corpo, extra: true },
      }),
    ).toThrow('Corpo inválido'));
  it('rejeita campo ausente', () =>
    expect(() => validarContrato('OP1', { ...resposta(), body: {} })).toThrow(
      'Corpo inválido',
    ));
  it('rejeita status não declarado', () =>
    expect(() =>
      validarContrato('OP1', { ...resposta(), status: 418 }),
    ).toThrow('Status não declarado'));
  it('rejeita cabeçalho obrigatório ausente', () =>
    expect(() =>
      validarContrato('OP1', {
        ...resposta(),
        headers: { 'content-type': 'application/json' },
      }),
    ).toThrow('Cabeçalho obrigatório ausente'));
  it('rejeita tipo de conteúdo não declarado', () => {
    expect(() =>
      validarContrato('OP1', {
        ...resposta(),
        headers: { 'cache-control': 'no-store', 'content-type': 'text/plain' },
        text: 'ok',
      }),
    ).toThrow('Content-Type não declarado');
  });
});
