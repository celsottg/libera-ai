import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { Aviso } from './Aviso';
import { Botao } from './Botao';
import { CampoTexto } from './CampoTexto';
import { Carregando } from './Carregando';
import { EstadoVazio } from './EstadoVazio';

it('bloqueia o botão durante a escrita e anuncia a ação em andamento', () => {
  const click = vi.fn();
  const { rerender } = render(
    <Botao onClick={click} busy busyLabel="Enviando…">
      Enviar
    </Botao>,
  );
  const busy = screen.getByRole('button', { name: 'Enviando…' });
  expect(busy).toBeDisabled();
  fireEvent.click(busy);
  expect(click).not.toHaveBeenCalled();
  rerender(<Botao onClick={click}>Enviar</Botao>);
  fireEvent.click(screen.getByRole('button', { name: 'Enviar' }));
  expect(click).toHaveBeenCalledTimes(1);
});

it('mantém ajuda e erro ligados ao campo e anuncia o erro', () => {
  const { rerender } = render(<CampoTexto label="Renda" ajuda="Use reais." />);
  const input = screen.getByRole('textbox', { name: 'Renda' });
  expect(input).toHaveAccessibleDescription('Use reais.');
  expect(input).not.toBeInvalid();
  rerender(
    <CampoTexto label="Renda" ajuda="Use reais." erro="Informe a renda." />,
  );
  expect(input).toBeInvalid();
  expect(input).toHaveAccessibleDescription('Use reais. Informe a renda.');
  expect(screen.getByRole('alert')).toHaveTextContent('Informe a renda.');
});

it('anuncia falhas de imediato e confirmações sem interromper o leitor', () => {
  const { rerender } = render(
    <Aviso variant="error" title="Falha">
      Tente de novo.
    </Aviso>,
  );
  expect(screen.getByRole('alert')).toHaveTextContent('Falha');
  rerender(<Aviso variant="success">Alteração concluída.</Aviso>);
  expect(screen.getByRole('status')).toHaveTextContent('Alteração concluída.');
});

it('anuncia apenas uma mensagem no esqueleto de carregamento', () => {
  render(<Carregando />);
  expect(
    screen.getByRole('status', { name: 'Carregando' }),
  ).toBeInTheDocument();
});

it('explica o estado vazio e oferece a ação recebida', () => {
  render(
    <EstadoVazio
      title="Ainda sem pedidos"
      action={<a href="/simular">Simular crédito</a>}
    >
      As solicitações aparecerão aqui.
    </EstadoVazio>,
  );
  expect(
    screen.getByRole('heading', { name: 'Ainda sem pedidos' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Simular crédito' })).toHaveAttribute(
    'href',
    '/simular',
  );
});
