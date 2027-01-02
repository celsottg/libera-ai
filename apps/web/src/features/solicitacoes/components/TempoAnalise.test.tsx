import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { RelogioAnalise } from './TempoAnalise';

afterEach(() => vi.useRealTimers());

test('mostra imediatamente o tempo passado desde a leitura e atualiza a cada segundo', () => {
  vi.useFakeTimers();
  vi.setSystemTime(5_000);
  render(<RelogioAnalise tempoAtivoMs={720_000} recebidoEm={1_000} contando />);
  expect(screen.getByRole('timer')).toHaveTextContent('00:12:04');

  act(() => vi.advanceTimersByTime(2000));
  expect(screen.getByRole('timer')).toHaveTextContent('00:12:06');
});

test('pausar desmonta o temporizador e fixa a resposta do servidor', () => {
  vi.useFakeTimers();
  vi.setSystemTime(5_000);
  const { rerender } = render(
    <RelogioAnalise tempoAtivoMs={720_000} recebidoEm={1_000} contando />,
  );
  rerender(
    <RelogioAnalise
      tempoAtivoMs={724_000}
      recebidoEm={5_000}
      contando={false}
    />,
  );
  expect(vi.getTimerCount()).toBe(0);
  act(() => vi.advanceTimersByTime(2000));
  expect(screen.getByRole('timer')).toHaveTextContent('00:12:04');
});
