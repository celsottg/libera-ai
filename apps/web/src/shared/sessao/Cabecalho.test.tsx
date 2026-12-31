import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import { Cabecalho } from './Cabecalho';

it('mantém o nome completo acessível e exibe Sair somente com ação', () => {
  const usuario = 'Pessoa Exemplo Com Nome Fictício Comprido';
  const links = [
    { to: '/fila', label: 'Fila' },
    { to: '/api/docs', label: 'Documentação da API', external: true },
  ];
  const logout = vi.fn();
  const { rerender } = render(
    <MemoryRouter initialEntries={['/fila']}>
      <Cabecalho home="/fila" links={links} usuario={usuario} />
    </MemoryRouter>,
  );
  expect(screen.getByText(usuario)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Sair' })).toBeNull();
  rerender(
    <MemoryRouter initialEntries={['/fila']}>
      <Cabecalho home="/fila" links={links} usuario={usuario} onSair={logout} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Sair' }));
  expect(logout).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('link', { name: 'Fila' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(
    screen.getByRole('link', { name: 'Documentação da API' }),
  ).toHaveAttribute('href', '/api/docs');
});
