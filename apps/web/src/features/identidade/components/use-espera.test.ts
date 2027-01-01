import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useEspera } from './use-espera';

afterEach(() => vi.useRealTimers());

it('libera pela hora final, mesmo quando o navegador atrasa a contagem', () => {
  vi.useFakeTimers();
  const fim = vi.fn();
  const { result } = renderHook(() => useEspera(fim));

  act(() => result.current.iniciar(3));
  expect(result.current.seconds).toBe(3);
  act(() => vi.advanceTimersByTime(1000));
  expect(result.current.seconds).toBe(2);

  vi.setSystemTime(Date.now() + 10_000);
  act(() => vi.advanceTimersByTime(1000));
  expect(result.current.seconds).toBe(0);
  expect(fim).toHaveBeenCalledTimes(1);
  act(() => vi.advanceTimersByTime(3000));
  expect(fim).toHaveBeenCalledTimes(1);
});

it('não inicia com prazo zero e cancela quando o formulário desmonta', () => {
  vi.useFakeTimers();
  const fim = vi.fn();
  const { result, unmount } = renderHook(() => useEspera(fim));
  act(() => result.current.iniciar(0));
  expect(result.current.seconds).toBe(0);
  act(() => result.current.iniciar(2));
  unmount();
  act(() => vi.advanceTimersByTime(3000));
  expect(fim).not.toHaveBeenCalled();
});
