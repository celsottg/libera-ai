import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it } from 'vitest';
import { Inicio } from './Inicio';

it('expõe os dois destinos do Início e a orientação sobre dados fictícios', () => {
  render(
    <MemoryRouter>
      <main>
        <Inicio />
      </main>
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: 'Criar conta' })).toHaveAttribute(
    'href',
    '/cadastro',
  );
  expect(screen.getByRole('link', { name: 'Entrar' })).toHaveAttribute(
    'href',
    '/entrar',
  );
  expect(screen.getByRole('status')).toHaveTextContent(
    'Use apenas nomes, CPFs, respostas e documentos fictícios.',
  );
});
