import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { App } from './App';

describe('aplicação web', () => {
  it('apresenta o nome no conteúdo principal', () => {
    render(<App />);
    const main = screen.getByRole('main');
    expect(
      main.contains(screen.getByRole('heading', { name: 'Libera Aí' })),
    ).toBe(true);
  });
});
