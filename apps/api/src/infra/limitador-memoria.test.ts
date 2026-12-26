import { LimitadorEmMemoria } from './limitador-memoria';

describe('limitador em memória', () => {
  let agora: number;
  const relogio = { agora: () => agora };
  const politica = { maximo: 2, janelaMs: 2500 };

  beforeEach(() => {
    agora = 0;
  });

  it('isola chaves e arredonda a espera para cima até reabrir a janela', () => {
    const limite = new LimitadorEmMemoria(relogio);
    expect(limite.consumir('cadastro:1', politica)).toBeUndefined();
    expect(limite.consumir('cadastro:1', politica)).toBeUndefined();
    expect(limite.consumir('cadastro:1', politica)).toBe(3);
    expect(limite.consumir('cadastro:2', politica)).toBeUndefined();
    expect(limite.consumir('login:1', politica)).toBeUndefined();
    agora = 2499;
    expect(limite.consumir('cadastro:1', politica)).toBe(1);
    agora = 2500;
    expect(limite.consumir('cadastro:1', politica)).toBeUndefined();
  });

  it('protege as chaves em uso e recupera capacidade no vencimento', () => {
    const limite = new LimitadorEmMemoria(relogio, 1);
    const porChave = { maximo: 1, janelaMs: 2500 };

    expect(limite.consumir('A', porChave)).toBeUndefined();
    expect(limite.consumir('B', porChave)).toBe(3);
    expect(limite.consumir('A', porChave)).toBe(3);
    agora = 2500;
    expect(limite.consumir('B', porChave)).toBeUndefined();
    expect(limite.consumir('A', porChave)).toBe(3);
  });
});
