import { Acompanhamento } from './acompanhamento';
import { propostaVencida, conversaAberta } from '../domain/pedido';

test('valida página e tamanho na mesma resposta', async () => {
  const listar = jest.fn();
  const acompanhamento = new Acompanhamento(
    { listar, detalhe: jest.fn() },
    () => 0,
  );
  await expect(
    acompanhamento.listar('1', { pagina: '0', tamanho: '101' }),
  ).rejects.toMatchObject({
    codigo: 'CAMPO_INVALIDO',
    erros: [
      expect.objectContaining({ campo: 'pagina' }),
      expect.objectContaining({ campo: 'tamanho' }),
    ],
  });
  expect(listar).not.toHaveBeenCalled();
});

test('proposta vence exatamente no prazo e só quando está Aprovada', () => {
  expect(propostaVencida('APROVADA', 1000, 999)).toBe(false);
  expect(propostaVencida('APROVADA', 1000, 1000)).toBe(true);
  expect(propostaVencida('CONTRATADA', 1000, 1000)).toBe(false);
  expect(conversaAberta('APROVADA', true)).toBe(false);
  expect(conversaAberta('APROVADA', false)).toBe(true);
  for (const status of ['REPROVADA', 'CONTRATADA', 'CANCELADA'] as const)
    expect(conversaAberta(status, false)).toBe(false);
});

test('retorna códigos de vínculo diferentes para titular alheio e analista', async () => {
  const detalhe = jest.fn(async () => ({ clienteId: '1' }));
  const acompanhamento = new Acompanhamento(
    { listar: jest.fn(), detalhe },
    () => 0,
  );
  await expect(
    acompanhamento.detalhe({ id: '2', perfil: 'CLIENTE' }, '10'),
  ).rejects.toMatchObject({ codigo: 'NAO_ENCONTRADO' });
  await expect(
    acompanhamento.detalhe({ id: '2', perfil: 'ANALISTA' }, '10'),
  ).rejects.toMatchObject({ codigo: 'ACESSO_NEGADO' });
});
