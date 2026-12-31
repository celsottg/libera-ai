import { ControleTentativas } from '../application/limites';
import { LimitadorEmMemoria } from '../../../infra/limitador-memoria';

test('reservas concorrentes respeitam as duas cotas e sucesso devolve ambas', () => {
  const relogio = { agora: () => 0 };
  const limites = new ControleTentativas(
    new LimitadorEmMemoria(relogio),
    (chave) => chave,
    {
      loginConta: { maximo: 1, janelaMs: 1000 },
      loginOrigem: { maximo: 2, janelaMs: 1000 },
    },
  );
  const a = limites.reservarLogin('a', 'origem');
  expect(() => limites.reservarLogin('a', 'origem')).toThrow(
    'LIMITE_TENTATIVAS',
  );
  const b = limites.reservarLogin('b', 'origem');
  expect(() => limites.reservarLogin('c', 'origem')).toThrow(
    'LIMITE_TENTATIVAS',
  );
  a.devolver();
  expect(() => limites.reservarLogin('a', 'origem')).not.toThrow();
  expect(() => limites.reservarRecuperacao('b', 'origem')).not.toThrow();
  b.devolver();
});
