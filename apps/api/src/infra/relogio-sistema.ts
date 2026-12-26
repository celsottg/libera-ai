import type { Relogio } from '../application/relogio';

const calendario = new Intl.DateTimeFormat('en', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export class RelogioSistema implements Relogio {
  agora(): number {
    return Date.now();
  }

  dataEmSaoPaulo(instante: number): string {
    const partes = Object.fromEntries(
      calendario
        .formatToParts(instante)
        .map(({ type, value }) => [type, value]),
    );
    return `${partes.year}-${partes.month}-${partes.day}`;
  }
}
