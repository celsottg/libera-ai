import type { paths } from '@libera-ai/api-client';

type Pagination = NonNullable<
  paths['/minhas-solicitacoes']['get']['parameters']['query']
>;
type QueueFilters = NonNullable<
  paths['/solicitacoes']['get']['parameters']['query']
>;
type AuditPagination = NonNullable<
  paths['/solicitacoes/{id}/auditoria']['get']['parameters']['query']
>;
type Period = NonNullable<paths['/indicadores']['get']['parameters']['query']>;

type QueryKeys = {
  contexto: () => readonly ['contexto'];
  modalidades: () => readonly ['modalidades'];
  minhasSolicitacoes: (
    pagina: Pagination,
  ) => readonly ['minhas-solicitacoes', Pagination];
  fila: (filtros: QueueFilters) => readonly ['fila', QueueFilters];
  analistasAtivos: () => readonly ['analistas-ativos'];
  solicitacao: (id: string) => readonly ['solicitacao', string];
  comentarios: (
    id: string,
    pagina: Pagination,
  ) => readonly ['solicitacao', string, 'comentarios', Pagination];
  auditoria: (
    id: string,
    paginas: AuditPagination,
  ) => readonly ['solicitacao', string, 'auditoria', AuditPagination];
  indicadores: (periodo: Period) => readonly ['indicadores', Period];
};

export type ApiQueryKey = ReturnType<QueryKeys[keyof QueryKeys]>;

export const queryKeys: QueryKeys = {
  contexto: () => ['contexto'],
  modalidades: () => ['modalidades'],
  minhasSolicitacoes: (pagina) => ['minhas-solicitacoes', { ...pagina }],
  fila: (filtros) => ['fila', { ...filtros }],
  analistasAtivos: () => ['analistas-ativos'],
  solicitacao: (id) => ['solicitacao', id],
  comentarios: (id, pagina) => [
    'solicitacao',
    id,
    'comentarios',
    { ...pagina },
  ],
  auditoria: (id, paginas) => ['solicitacao', id, 'auditoria', { ...paginas }],
  indicadores: (periodo) => ['indicadores', { ...periodo }],
};
