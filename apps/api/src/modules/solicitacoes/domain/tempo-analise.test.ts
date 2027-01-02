import { instanteNaoAnterior, tempoAtivoMs } from './tempo-analise';

const horario = (hora: string) => new Date(`2026-12-17T${hora}:00-03:00`);
const primeiro = {
  intervaloId: '45',
  iniciadoEm: horario('09:00'),
  encerradoEm: horario('09:12'),
};
const segundo = {
  intervaloId: '46',
  iniciadoEm: horario('09:42'),
  encerradoEm: null,
};

test('soma 30 minutos de trabalho entre 09h00 e 10h00, excluindo a pausa', () => {
  expect(
    tempoAtivoMs(
      [primeiro, { ...segundo, encerradoEm: horario('10:00') }],
      +horario('10:30'),
    ),
  ).toBe(1_800_000);
});

test('às 09h50 inclui os oito minutos do intervalo aberto no total', () => {
  expect(tempoAtivoMs([primeiro, segundo], +horario('09:50'))).toBe(1_200_000);
});

test('preserva o tempo acumulado se o relógio recuar durante um intervalo aberto', () => {
  expect(tempoAtivoMs([primeiro, segundo], +horario('09:40'))).toBe(720_000);
});

test('mantém o limite anterior quando o relógio recua e usa o instante atual quando avança', () => {
  expect(instanteNaoAnterior(+horario('09:10'), horario('09:12'))).toEqual(
    horario('09:12'),
  );
  expect(instanteNaoAnterior(+horario('09:13'), horario('09:12'))).toEqual(
    horario('09:13'),
  );
});
