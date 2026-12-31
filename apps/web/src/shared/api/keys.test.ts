import { expect, it } from 'vitest';
import { queryKeys } from './keys';

it('conserva os parâmetros nas nove chaves e agrupa as consultas de um pedido', () => {
  const pages = { pagina: 2, tamanho: 10 };
  const audit = { ...pages, paginaAtribuicoes: 4 };
  const filters = { ...pages, risco: 'BAIXO' } as const;
  const period = { inicio: '2030-01-01', fim: '2030-01-31' };
  expect([
    queryKeys.contexto(),
    queryKeys.modalidades(),
    queryKeys.minhasSolicitacoes(pages),
    queryKeys.fila(filters),
    queryKeys.analistasAtivos(),
    queryKeys.solicitacao('17'),
    queryKeys.comentarios('17', pages),
    queryKeys.auditoria('17', audit),
    queryKeys.indicadores(period),
  ]).toEqual([
    ['contexto'],
    ['modalidades'],
    ['minhas-solicitacoes', pages],
    ['fila', filters],
    ['analistas-ativos'],
    ['solicitacao', '17'],
    ['solicitacao', '17', 'comentarios', pages],
    ['solicitacao', '17', 'auditoria', audit],
    ['indicadores', period],
  ]);
});
