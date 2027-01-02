import { expect, test } from 'vitest';
import {
  acoesDoPedido,
  formatarTamanho,
  paginaDaUrl,
  validarArquivo,
  indicesParaReenvio,
} from './pedido';

test('validar arquivo usa limite inclusivo decimal e impede um quarto envio', () => {
  expect(
    validarArquivo({ name: 'rg.JPG', type: 'image/jpeg', size: 5_000_000 }, 2),
  ).toBeUndefined();
  expect(
    validarArquivo({ name: 'rg.jpg', type: 'image/jpeg', size: 5_000_001 }, 2),
  ).toBe('Acima de 5 MB');
  expect(
    validarArquivo({ name: 'rg.jpg', type: 'image/jpeg', size: 1 }, 3),
  ).toMatch(/3 arquivos/);
  expect(
    validarArquivo({ name: 'rg.jpg', type: 'application/pdf', size: 1 }, 0),
  ).toMatch(/formato/i);
  expect(
    validarArquivo({ name: 'rg.jpg', type: 'image/jpeg', size: 0 }, 0),
  ).toMatch(/vazio/);
  expect(formatarTamanho(1_200_000)).toBe('1,2 MB');
});

test('erros de evidência usam a posição no conjunto enviado e indicam todos sem índice válido', () => {
  const enviados = { identidade: [2, 4], renda: [5] };
  expect(indicesParaReenvio(['identidade.referencias[1]'], enviados)).toEqual([
    4,
  ]);
  expect(indicesParaReenvio([], enviados)).toEqual([2, 4, 5]);
  expect(indicesParaReenvio(['identidade.referencias'], enviados)).toEqual([
    2, 4,
  ]);
});

test('página inválida vira 1 e ações seguem estado e visão do titular', () => {
  expect(paginaDaUrl('?pagina=3')).toBe(3);
  for (const search of [
    '?pagina=0',
    '?pagina=1e2',
    '?pagina=2&pagina=3',
    '?pagina=-1',
  ])
    expect(paginaDaUrl(search)).toBe(1);
  expect(acoesDoPedido('TITULAR', 'PENDENTE_DOCUMENTACAO', false)).toEqual([
    'entregar',
    'desistir',
  ]);
  expect(acoesDoPedido('TITULAR', 'APROVADA', false)).toEqual([
    'aceitar',
    'recusar',
  ]);
  expect(acoesDoPedido('TITULAR', 'APROVADA', true)).toEqual([]);
  expect(acoesDoPedido('TITULAR', 'CONTRATADA', false)).toEqual([]);
});

test('mostra as ações do responsável conforme o status e o último intervalo', () => {
  expect(acoesDoPedido('RESPONSAVEL', 'SOLICITADA', false)).toEqual([
    'iniciar',
    'transferir',
  ]);
  for (const [intervalo, acao] of [
    [{ encerradoEm: null }, 'pausar'],
    [{ encerradoEm: '2026-12-17T12:12:00.000Z' }, 'retomar'],
  ] as const) {
    expect(
      acoesDoPedido('RESPONSAVEL', 'EM_ANALISE', false, intervalo),
    ).toEqual([acao, 'classificar', 'conferir', 'transferir']);
  }
  expect(acoesDoPedido('RESPONSAVEL', 'EM_ANALISE', false)).toEqual([
    'classificar',
    'conferir',
    'transferir',
  ]);
  for (const status of ['PENDENTE_DOCUMENTACAO', 'APROVADA'] as const)
    expect(acoesDoPedido('RESPONSAVEL', status, true)).toEqual(['transferir']);
  for (const status of ['REPROVADA', 'CONTRATADA', 'CANCELADA'] as const)
    expect(acoesDoPedido('RESPONSAVEL', status, false)).toEqual([]);
});
