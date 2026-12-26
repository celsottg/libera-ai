import { RelogioSistema } from './relogio-sistema';

describe('calendário de São Paulo', () => {
  it.each([
    ['2026-12-31T02:59:59.999Z', '2026-12-30'],
    ['2026-12-31T03:00:00.000Z', '2026-12-31'],
    ['2018-12-31T02:00:00.000Z', '2018-12-31'],
  ])('converte %s para o dia local %s', (instante, esperado) => {
    expect(new RelogioSistema().dataEmSaoPaulo(Date.parse(instante))).toBe(
      esperado,
    );
  });
});
