import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useRef, useState } from 'react';
import { expect, it } from 'vitest';
import { PainelAcao } from './PainelAcao';

function Exemplo({ ocupado = false }: { ocupado?: boolean }) {
  const [aberto, setAberto] = useState(false);
  const origem = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={origem} onClick={() => setAberto(true)}>
        Abrir
      </button>
      {aberto && (
        <PainelAcao
          titulo="Confirmar ação"
          descricao="Confira os dados do pedido."
          ocupado={ocupado}
          fechar={() => setAberto(false)}
          restaurarFoco={() => origem.current?.focus()}
        >
          <button disabled={ocupado}>Confirmar</button>
          <button disabled={ocupado}>Cancelar</button>
        </PainelAcao>
      )}
    </>
  );
}

it('liga título e descrição, prende o foco e devolve o foco ao fechar com Esc', async () => {
  const pessoa = userEvent.setup();
  render(<Exemplo />);
  const origem = screen.getByRole('button', { name: 'Abrir' });
  await pessoa.click(origem);
  const painel = screen.getByRole('dialog', {
    name: 'Confirmar ação',
    description: 'Confira os dados do pedido.',
  });
  const confirmar = within(painel).getByRole('button', { name: 'Confirmar' });
  expect(confirmar).toHaveFocus();
  await pessoa.tab();
  expect(
    within(painel).getByRole('button', { name: 'Cancelar' }),
  ).toHaveFocus();
  await pessoa.tab();
  expect(confirmar).toHaveFocus();
  await pessoa.keyboard('{Escape}');
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(origem).toHaveFocus();
});

it('mantém o painel aberto com Esc durante uma gravação', async () => {
  const pessoa = userEvent.setup();
  render(<Exemplo ocupado />);
  await pessoa.click(screen.getByRole('button', { name: 'Abrir' }));
  await pessoa.keyboard('{Escape}');
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});
