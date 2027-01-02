import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { expect, test } from 'vitest';
import { apiExample } from '../../../../tests/msw/examples';
import { detalheSchema, type DetalheResponsavel } from '../model/respostas';
import { ConferenciaPedido } from './ConferenciaPedido';

function cartao(pedido: DetalheResponsavel) {
  return (
    <MemoryRouter>
      <ConferenciaPedido
        pedido={pedido}
        conferencia={pedido.conferencia}
        documentos="/solicitacoes/1042/documentos"
        gravando={false}
        temEscrita={false}
        bloqueada={false}
        conferir={() => {}}
      />
    </MemoryRouter>
  );
}

test('substituir o comprovante e invalidar a conferência preserva só a justificativa', async () => {
  const pedido = detalheSchema.parse(
    apiExample('S03', 200, 'responsavel').body,
  );
  if (pedido.visao !== 'RESPONSAVEL')
    throw new Error('Use a visão do analista.');
  const usuario = userEvent.setup();
  const { rerender } = render(cartao(pedido));
  await usuario.click(
    screen.getByRole('button', { name: 'Registrar nova conferência' }),
  );
  await usuario.type(
    screen.getByLabelText('Renda mensal líquida comprovada'),
    '3900',
  );
  await usuario.type(
    screen.getByLabelText('Justificativa'),
    'Divergência fictícia.',
  );

  const documentos = pedido.documentos.map((documento) => {
    const [anterior] = documento.versoes;
    return documento.categoria === 'RENDA' && anterior
      ? {
          ...documento,
          versoes: [
            ...documento.versoes,
            { ...anterior, numero: 3, versaoDocumentoId: '83' },
          ],
        }
      : documento;
  });
  rerender(
    cartao({
      ...pedido,
      documentos,
      conferencia: null,
      rendaComprovadaMascarada: null,
    }),
  );

  expect(screen.getByLabelText('Comprovante conferido')).toHaveValue('83');
  expect(screen.getByLabelText('Renda mensal líquida comprovada')).toHaveValue(
    '',
  );
  expect(screen.getByLabelText('Justificativa')).toHaveValue(
    'Divergência fictícia.',
  );
  expect(screen.getByRole('alert')).toHaveTextContent('O comprovante mudou.');
});
