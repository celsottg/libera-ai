const data = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const hora = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function dataEmBrasilia(iso: string) {
  return data.format(new Date(iso));
}

export function dataHoraEmBrasilia(iso: string) {
  return (
    dataEmBrasilia(iso) + ' · ' + hora.format(new Date(iso)).replace(':', 'h')
  );
}
