import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { AreaTexto } from './AreaTexto';

test('dedica rótulo, ajuda persistente e erro acessível à área de texto', () => {
  render(
    <AreaTexto
      label="Justificativa"
      ajuda="Informe a divergência."
      erro="Revise o texto."
      autoComplete="off"
    />,
  );
  const entrada = screen.getByRole('textbox', { name: 'Justificativa' });
  expect(entrada.tagName).toBe('TEXTAREA');
  expect(entrada).toHaveAccessibleDescription(
    'Informe a divergência. Revise o texto.',
  );
  expect(entrada).toHaveAttribute('aria-invalid', 'true');
  expect(entrada).toHaveAttribute('autocomplete', 'off');
  expect(entrada).not.toHaveAttribute('maxlength');
});
