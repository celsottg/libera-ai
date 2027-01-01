import assert from 'node:assert/strict';
import test from 'node:test';
import * as api from '../../apps/api/src/modules/identidade/domain/validacao.ts';
import {
  normalizarEmail,
  normalizarNome,
  normalizarResposta,
} from '../../apps/web/src/shared/lib/normalizacao.ts';
import { formatarCpf, validarCpf } from '../../apps/web/src/shared/lib/cpf.ts';
import { senhaExcedeBytes } from '../../apps/web/src/shared/lib/senha.ts';

const normalizacoes = [
  [
    'e-mail',
    normalizarEmail,
    api.validarEmail,
    ' CLIENTE@example.test ',
    'cliente@example.test',
  ],
  [
    'nome',
    normalizarNome,
    api.validarNome,
    ' Luísa  Exemplo\r\nCAFE\u0301\rFinal ',
    'Luísa  Exemplo\nCAFÉ\nFinal',
  ],
  [
    'resposta',
    normalizarResposta,
    api.validarResposta,
    '  MEU\tCAFE\u0301,\r\n  sim! ',
    'meu café, sim!',
  ],
  [
    'resposta sem acento',
    normalizarResposta,
    api.validarResposta,
    'CAFE!',
    'cafe!',
  ],
];

for (const [campo, web, dominio, valor, esperado] of normalizacoes) {
  test(`normaliza ${campo} na mesma ordem da API`, () => {
    assert.equal(web(valor), esperado);
    assert.equal(dominio(valor), esperado);
  });
}

test('mede o limite da senha em bytes UTF-8 sem modificar o texto', () => {
  for (const senha of ['é'.repeat(36), '🙂'.repeat(18), '  E\u0301  ']) {
    assert.equal(senhaExcedeBytes(senha), false);
    assert.equal(api.validarSenha(senha, 'senha', 1), senha);
  }
  for (const senha of ['é'.repeat(36) + 'a', '🙂'.repeat(19), 'a'.repeat(73)]) {
    assert.equal(senhaExcedeBytes(senha), true);
    assert.throws(() => api.validarSenha(senha, 'senha', 1), {
      codigo: 'SENHA_EXCEDE_BYTES',
    });
  }
});

test('valida ambos os dígitos de CPF e mantém apenas os dígitos', () => {
  for (const cpf of ['12345678909', '123.456.789-09']) {
    assert.equal(validarCpf(cpf), '12345678909');
    assert.equal(api.validarCpf(cpf), '12345678909');
    assert.equal(formatarCpf(cpf), '123.456.789-09');
  }
  for (const cpf of [
    '12345678999',
    '12345678900',
    '11111111111',
    '123456789',
    '123.456789-09',
    ' 12345678909 ',
    '１２３４５６７８９０９',
  ]) {
    assert.equal(validarCpf(cpf), undefined);
    assert.throws(() => api.validarCpf(cpf), { campo: 'cpf' });
    assert.equal(formatarCpf(cpf), cpf);
  }
});
