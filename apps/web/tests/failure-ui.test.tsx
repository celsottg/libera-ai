import { render, screen, fireEvent } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { ApiError } from '../src/shared/api/error';
import { FalhaApi } from '../src/shared/ui/FalhaApi';

function failure(
  status: number,
  codigo: string,
  retryAfter: number | null = null,
) {
  return new ApiError({
    kind: 'http',
    status,
    codigo,
    mensagem: 'Mensagem fictícia da API',
    retryAfter,
  });
}

it.each([null, undefined])('ausência de erro (%s) não cria alerta', (erro) => {
  const { container } = render(<FalhaApi erro={erro} onRetry={() => {}} />);
  expect(container).toBeEmptyDOMElement();
});

it.each([
  [401, 'SESSAO_INVALIDA'],
  [403, 'CSRF_INVALIDO'],
  [403, 'ACESSO_NEGADO'],
  [409, 'SESSAO_ATIVA'],
] as const)('%s %s já tratado globalmente não é repetido', (status, codigo) => {
  const { container } = render(
    <FalhaApi erro={failure(status, codigo)} onRetry={() => {}} />,
  );
  expect(container).toBeEmptyDOMElement();
});

it.each([
  [500, 'ERRO_INTERNO'],
  [503, 'SERVICO_INDISPONIVEL'],
  [502, 'DESCONHECIDO'],
] as const)(
  '%s %s oferece nova tentativa sob controle da tela',
  (status, codigo) => {
    const retry = vi.fn();
    render(<FalhaApi erro={failure(status, codigo)} onRetry={retry} />);
    expect(screen.getByRole('alert')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(retry).toHaveBeenCalledOnce();
  },
);

it.each(['LIMITE_TENTATIVAS', 'LIMITE_ENVIOS'])(
  '%s mostra a espera devolvida',
  (codigo) => {
    render(<FalhaApi erro={failure(429, codigo, 27)} />);
    expect(screen.getByRole('alert').textContent).toMatch(/27/);
  },
);

it('código desconhecido mostra mensagem recebida uma vez', () => {
  render(<FalhaApi erro={failure(409, 'OUTRO')} />);
  expect(screen.getAllByText('Mensagem fictícia da API')).toHaveLength(1);
});

it('415 de arquivo orienta os formatos aceitos', () => {
  render(<FalhaApi erro={failure(415, 'TIPO_NAO_ACEITO')} envioArquivo />);
  expect(screen.getByRole('alert').textContent).toMatch(/PDF.*JPG.*PNG/);
});

it.each([
  [400, 'REQUISICAO_INVALIDA'],
  [404, 'NAO_ENCONTRADO'],
  [409, 'VERSAO_DESATUALIZADA'],
  [409, 'ESTADO_INVALIDO'],
  [422, 'CAMPO_INVALIDO'],
] as const)(
  '%s %s é mostrado pela tela que possui o estado',
  (status, codigo) => {
    render(<FalhaApi erro={failure(status, codigo)} />);
    const alert = screen.getByRole('alert');
    const expected =
      codigo === 'REQUISICAO_INVALIDA'
        ? 'Não foi possível concluir a operação.'
        : codigo === 'VERSAO_DESATUALIZADA'
          ? 'O pedido mudou'
          : codigo === 'ESTADO_INVALIDO'
            ? 'Esta ação não está mais disponível'
            : 'Mensagem fictícia da API';
    expect(alert.textContent).toContain(expected);
  },
);
