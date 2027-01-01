import { LimpezaTemporarios } from './limpeza';

const hora = 3_600_000;
const agora = 2 * hora;
function cenario(buscar = jest.fn(async () => ['envios/vinculado'])) {
  const remover = jest.fn(async () => {});
  const limpeza = new LimpezaTemporarios(
    {
      async *listar() {
        for (const [objeto, criadoEm] of [
          ['envios/vinculado', 0],
          ['envios/orfao', 0],
          ['envios/em-confirmacao', 0],
          ['envios/recente', agora - hora],
          ['outro/velho', 0],
        ] as const)
          yield { objeto, criadoEm };
      },
      remover,
    },
    buscar,
    (objeto) => objeto === 'envios/em-confirmacao',
    () => agora,
    100,
    () => {},
  );
  return { limpeza, remover };
}

test('remove apenas temporário vencido sem vínculo ou confirmação em curso', async () => {
  const { limpeza, remover } = cenario();
  await limpeza.executar();
  expect(remover).toHaveBeenCalledTimes(1);
  expect(remover).toHaveBeenCalledWith(['envios/orfao']);
});

test('não remove nenhum objeto se a consulta ao banco falhar', async () => {
  const { limpeza, remover } = cenario(
    jest.fn(async () => {
      throw new Error('banco indisponível');
    }),
  );
  await limpeza.executar();
  expect(remover).not.toHaveBeenCalled();
});

test('com validade de 45 minutos, conserva 80 minutos e remove 91 minutos', async () => {
  const minuto = hora / 60;
  const remover = jest.fn();
  const limpeza = new LimpezaTemporarios(
    {
      async *listar() {
        yield { objeto: 'envios/recente', criadoEm: agora - 80 * minuto };
        yield { objeto: 'envios/vencido', criadoEm: agora - 91 * minuto };
      },
      remover,
    },
    async () => [],
    () => false,
    () => agora,
    45 * minuto,
    () => {},
  );
  await limpeza.executar();
  expect(remover).toHaveBeenCalledTimes(1);
  expect(remover).toHaveBeenCalledWith(['envios/vencido']);
});
