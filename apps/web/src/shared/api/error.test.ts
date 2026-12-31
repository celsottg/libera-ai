import { describe, expect, it } from 'vitest';
import { ApiError, classifyError, httpError, parseRetryAfter } from './error';

describe('conversão de falhas da API', () => {
  it('preserva status, código, mensagem, campos e espera', () => {
    const erros = [
      {
        campo: 'valorCentavos',
        codigo: 'FORA_DA_FAIXA',
        mensagem: 'Confira o valor.',
      },
    ];
    expect(
      httpError(
        422,
        { codigo: 'CAMPO_INVALIDO', mensagem: 'Confira os campos.', erros },
        '27',
      ),
    ).toMatchObject({
      status: 422,
      codigo: 'CAMPO_INVALIDO',
      mensagem: 'Confira os campos.',
      erros,
      retryAfter: 27,
      reaction: 'invalid-fields',
    });
  });

  it.each([
    null,
    '',
    '<html>erro</html>',
    { codigo: 52 },
    { codigo: 'CSRF_INVALIDO', mensagem: ['erro'] },
  ])('substitui envelope ilegível %j por aviso genérico', (body) => {
    expect(httpError(502, body)).toMatchObject({
      status: 502,
      codigo: null,
      mensagem: 'Não foi possível concluir a operação.',
      erros: [],
    });
  });

  it('reconhece 413 sem envelope', () => {
    expect(httpError(413, null)).toMatchObject({
      status: 413,
      mensagem: 'O arquivo passa de 5 MB.',
      reaction: 'file-too-large',
    });
  });

  it('mantém mensagem de código desconhecido e não encerra por credencial inválida', () => {
    expect(
      httpError(422, {
        codigo: 'OUTRO_CODIGO',
        mensagem: 'Orientação fictícia.',
      }),
    ).toMatchObject({ mensagem: 'Orientação fictícia.', reaction: 'message' });
    expect(
      classifyError({
        kind: 'http',
        status: 401,
        codigo: 'CREDENCIAIS_INVALIDAS',
      }),
    ).toBe('message');
    expect(
      classifyError({ kind: 'http', status: 422, codigo: 'SESSAO_INVALIDA' }),
    ).toBe('message');
  });

  it('reconhece rede e resposta inválida sem código', () => {
    for (const kind of ['network', 'invalid-response'] as const) {
      expect(
        new ApiError({ kind, status: null, codigo: null, mensagem: 'Falha.' })
          .reaction,
      ).toBe('unavailable');
    }
  });

  it('converte Retry-After com segundos ou data e descarta inválidos', () => {
    const now = Date.UTC(2030, 0, 1, 0, 0, 0, 500);
    expect(parseRetryAfter('60', now)).toBe(60);
    expect(parseRetryAfter('Tue, 01 Jan 2030 00:00:02 GMT', now)).toBe(2);
    expect(parseRetryAfter('Mon, 31 Dec 2029 23:59:59 GMT', now)).toBe(0);
    expect(parseRetryAfter('1.5', now)).toBeNull();
    expect(parseRetryAfter('-1', now)).toBeNull();
  });
});
