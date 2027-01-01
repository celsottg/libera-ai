import { expect, test, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { CampoProtegido } from './CampoProtegido';
import { EnvioArquivo } from './EnvioArquivo';
import { Abas } from './Abas';

test('o campo protegido anuncia a ação e mantém o botão ao alternar', () => {
  const alternar = vi.fn();
  const { rerender } = render(
    <dl>
      <CampoProtegido
        rotulo="Renda declarada"
        mascara="R$ ••••,••"
        alternar={alternar}
      />
    </dl>,
  );
  const botao = screen.getByRole('button', { name: 'Mostrar Renda declarada' });
  fireEvent.click(botao);
  expect(alternar).toHaveBeenCalledOnce();
  expect(screen.getByText('R$ ••••,••')).toBeVisible();
  rerender(
    <dl>
      <CampoProtegido
        rotulo="Renda declarada"
        mascara="R$ ••••,••"
        valor="R$ 4.000,00"
        alternar={alternar}
      />
    </dl>,
  );
  expect(botao).toHaveAccessibleName('Ocultar Renda declarada');
  expect(screen.getByText('R$ 4.000,00')).toBeVisible();
});

test('o seletor limpa o valor e aceita outra seleção do mesmo arquivo', async () => {
  const selecionar = vi.fn();
  const user = userEvent.setup();
  render(<EnvioArquivo rotulo="Adicionar arquivo" selecionar={selecionar} />);
  const input = screen.getByLabelText('Adicionar arquivo');
  const arquivo = new File(['bytes'], 'rg.pdf', { type: 'application/pdf' });
  await user.upload(input, arquivo);
  expect(input).toHaveValue('');
  await user.upload(input, arquivo);
  expect(input).toHaveValue('');
  expect(selecionar.mock.calls).toEqual([[arquivo], [arquivo]]);
});

test('as abas são links e anunciam a página atual', () => {
  render(
    <MemoryRouter>
      <Abas
        rotulo="Seções do pedido"
        abas={[
          { rotulo: 'Resumo', endereco: '/solicitacoes/1', ativo: true },
          { rotulo: 'Documentos', endereco: '/solicitacoes/1/documentos' },
        ]}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole('link', { name: 'Resumo' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  expect(screen.getByRole('link', { name: 'Documentos' })).not.toHaveAttribute(
    'aria-current',
  );
});
