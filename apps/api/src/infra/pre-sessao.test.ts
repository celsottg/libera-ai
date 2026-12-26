import { PreSessao } from './pre-sessao';

describe('pré-sessão', () => {
  let agora: number;
  const segredo = 'chave-ficticia-da-suite-com-mais-de-32-caracteres';
  const relogio = { agora: () => agora };

  beforeEach(() => {
    agora = Date.parse('2026-12-22T15:00:00Z');
  });

  it('recusa segredo curto sem reproduzir seu valor', () => {
    expect(() => new PreSessao('curto', relogio)).toThrow(
      'Configure PRE_SESSAO_SECRET',
    );
  });

  it('emite identificadores distintos e recupera o mesmo token a partir do cookie', () => {
    const sessao = new PreSessao(segredo, relogio);
    const primeira = sessao.emitir();
    const segunda = sessao.emitir();

    expect(primeira.cookie).not.toBe(segunda.cookie);
    expect(primeira.token).not.toBe(segunda.token);
    expect(new PreSessao(segredo, relogio).tokenDe(primeira.cookie)).toBe(
      primeira.token,
    );
    expect(sessao.conferir(primeira.token, primeira.token)).toBe(true);
    expect(sessao.conferir(primeira.token, segunda.token)).toBe(false);
    expect(sessao.conferir(primeira.token, primeira.token + 'x')).toBe(false);
    expect(sessao.conferir(primeira.token, undefined)).toBe(false);
  });

  it('rejeita cookie adulterado, outra chave e vencimento exato', () => {
    const sessao = new PreSessao(segredo, relogio);
    const { cookie, token } = sessao.emitir();
    const adulterado = cookie.replace(/^./, (letra) =>
      letra === 'a' ? 'b' : 'a',
    );

    expect(adulterado).not.toBe(cookie);
    expect(sessao.tokenDe(adulterado)).toBeUndefined();
    expect(
      new PreSessao(
        'outra-chave-ficticia-com-mais-de-32-caracteres',
        relogio,
      ).tokenDe(cookie),
    ).toBeUndefined();
    agora += 12 * 60 * 60_000 - 1;
    expect(sessao.tokenDe(cookie)).toBe(token);
    agora++;
    expect(sessao.tokenDe(cookie)).toBeUndefined();
  });
});
