import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { expect, it } from 'vitest';
import { CampoValor } from './CampoValor';
import { ResumoPares } from './ResumoPares';

it('preserva a digitação até sair do campo e formata sem perder a edição', async () => {
  function Formulario() {
    const [value, setValue] = useState('');
    return <CampoValor label="Valor" value={value} onValueChange={setValue} />;
  }
  render(<Formulario />);
  const user = userEvent.setup();
  const campo = screen.getByLabelText('Valor');
  await user.type(campo, '30000,5');
  expect(campo).toHaveValue('30000,5');
  await user.tab();
  expect(campo).toHaveValue('R$\u00a030.000,50');
  await user.clear(campo);
  await user.type(campo, '1.00');
  await user.tab();
  expect(campo).toHaveValue('1.00');
});

it('liga ajuda e erro ao campo de valor', () => {
  render(
    <CampoValor
      label="Valor"
      ajuda="Em reais"
      erro="Confira o valor"
      value=""
      onValueChange={() => {}}
    />,
  );
  expect(screen.getByLabelText('Valor')).toHaveAccessibleDescription(
    'Em reais Confira o valor',
  );
  expect(screen.getByLabelText('Valor')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
});

it('usa uma lista de descrições para associar cada rótulo ao seu valor', () => {
  render(
    <ResumoPares
      itens={[
        { rotulo: 'Taxa', valor: '1,00% a.m.' },
        { rotulo: 'Total', valor: 'R$ 30,00', estilo: 'total' },
      ]}
    />,
  );
  expect(screen.getByText('Taxa').tagName).toBe('DT');
  expect(screen.getByText('1,00% a.m.').tagName).toBe('DD');
  expect(screen.getByText('Total').closest('dl')).toBe(
    screen.getByText('R$ 30,00').closest('dl'),
  );
});
