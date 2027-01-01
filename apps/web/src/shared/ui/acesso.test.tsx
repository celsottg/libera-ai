import { createRef } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it } from 'vitest';
import { Passos } from './Passos';
import { Selecao } from './Selecao';

it('expõe seleção nativa sem escolha inicial e liga ajuda e erro ao controle', async () => {
  const opcoes = [
    {
      value: 'ANIMAL',
      label: 'Qual era o nome do seu primeiro animal de estimação?',
    },
    { value: 'FILME', label: 'Qual é o seu filme favorito?' },
  ];
  const ref = createRef<HTMLSelectElement>();
  const user = userEvent.setup();
  render(
    <Selecao
      ref={ref}
      label="Pergunta"
      opcoes={opcoes}
      ajuda="Escolha uma pergunta."
      erro="Selecione uma pergunta."
    />,
  );
  const campo = screen.getByRole('combobox', { name: 'Pergunta' });
  expect(campo).toBe(ref.current);
  expect(campo).toHaveValue('');
  expect(campo).toBeInvalid();
  expect(campo).toHaveAccessibleDescription(
    'Escolha uma pergunta. Selecione uma pergunta.',
  );
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Selecione uma pergunta.',
  );
  expect(
    within(campo)
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['Selecione uma opção', ...opcoes.map(({ label }) => label)]);
  await user.selectOptions(campo, 'FILME');
  expect(campo).toHaveValue('FILME');
});

it('indica a etapa atual como parte de uma lista ordenada', () => {
  render(
    <Passos
      label="Etapas da recuperação"
      etapas={['E-mail', 'Pergunta', 'Nova senha']}
      atual={2}
    />,
  );
  const passos = screen.getByRole('list', { name: 'Etapas da recuperação' });
  expect(passos.tagName).toBe('OL');
  const itens = within(passos).getAllByRole('listitem');
  expect(itens).toHaveLength(3);
  expect(itens[0]).toHaveTextContent('1. E-mail');
  expect(itens[1]).toHaveAttribute('aria-current', 'step');
  expect(itens[2]).not.toHaveAttribute('aria-current');
});
