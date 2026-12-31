import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { axe } from 'vitest-axe';
import { MemoryRouter } from 'react-router';
import { expect, it, vi } from 'vitest';
import { Aviso } from '../src/shared/ui/Aviso';
import { Botao } from '../src/shared/ui/Botao';
import { CampoTexto } from '../src/shared/ui/CampoTexto';
import { Carregando } from '../src/shared/ui/Carregando';
import { EstadoVazio } from '../src/shared/ui/EstadoVazio';
import { Cabecalho } from '../src/shared/sessao/Cabecalho';

it('menu recolhido abre e permite navegar por teclado', async () => {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <Cabecalho
        home="/minhas-solicitacoes"
        usuario="Pessoa Exemplo"
        links={[{ to: '/simular', label: 'Simular crédito' }]}
      />
    </MemoryRouter>,
  );
  const menu = screen.getByRole('button', { name: 'Menu' });
  await user.tab();
  await user.tab();
  expect(document.activeElement).toBe(menu);
  await user.keyboard('{Enter}');
  expect(menu.getAttribute('aria-expanded')).toBe('true');
  await user.tab();
  expect(document.activeElement).toBe(
    screen.getByRole('link', { name: 'Simular crédito' }),
  );
});

it('ação de sair só aparece quando informada e responde ao teclado', async () => {
  const user = userEvent.setup();
  const sair = vi.fn();
  const { rerender } = render(
    <MemoryRouter>
      <Cabecalho home="/fila" usuario="Pessoa Exemplo" />
    </MemoryRouter>,
  );
  expect(screen.queryByRole('button', { name: 'Sair' })).toBeNull();
  rerender(
    <MemoryRouter>
      <Cabecalho home="/fila" usuario="Pessoa Exemplo" onSair={sair} />
    </MemoryRouter>,
  );
  const button = screen.getByRole('button', { name: 'Sair' });
  button.focus();
  await user.keyboard('{Enter}');
  expect(sair).toHaveBeenCalledOnce();
});

it('componentes básicos não apresentam violações axe', async () => {
  const { container } = render(
    <MemoryRouter>
      <Cabecalho home="/" links={[{ to: '/entrar', label: 'Entrar' }]} />
      <main>
        <h1>Exemplo</h1>
        <CampoTexto
          label="Nome"
          ajuda="Informe o nome."
          erro="Campo obrigatório."
        />
        <Botao>Continuar</Botao>
        <Aviso variant="error" title="Falha">
          Confira o campo.
        </Aviso>
        <Carregando />
        <EstadoVazio title="Sem itens" action={<a href="/simular">Simular</a>}>
          Comece uma simulação.
        </EstadoVazio>
      </main>
    </MemoryRouter>,
  );
  const results = await axe(container, {
    rules: { 'color-contrast': { enabled: false } },
  });
  expect(results).toHaveNoViolations();
});
