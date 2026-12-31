import { describe, expect, it } from 'vitest';
import {
  canOpen,
  findRoute,
  initialPath,
  readReturn,
  routeTitle,
  routes,
} from './model';

describe('tabela de rotas', () => {
  it('define as 15 rotas com endereços distintos', () => {
    expect(new Set(routes.map((route) => route.path)).size).toBe(15);
  });

  it.each([
    ['VISITANTE', '/'],
    ['CLIENTE', '/minhas-solicitacoes'],
    ['ANALISTA', '/fila'],
  ] as const)('usa a tela inicial de %s', (profile, path) => {
    expect(initialPath(profile)).toBe(path);
    expect(canOpen(findRoute(path)!, profile)).toBe(true);
  });

  it('distingue rota estática e IDs válidos sem converter para número', () => {
    expect(findRoute('/solicitacoes/nova')?.id).toBe('nova');
    expect(findRoute('/solicitacoes/999999999999999999')?.id).toBe('resumo');
    expect(findRoute('/solicitacoes/1/auditoria')?.id).toBe('auditoria');
  });

  it.each([
    '0',
    '01',
    '-1',
    '1.0',
    '%31',
    '1%0a',
    '1\n',
    '1000000000000000000',
  ])('recusa ID %j', (id) => {
    expect(findRoute(`/solicitacoes/${id}`)).toBeUndefined();
  });

  it('avalia o perfil nas abas do pedido', () => {
    const summary = findRoute('/solicitacoes/1')!;
    expect(canOpen(summary, 'VISITANTE')).toBe(false);
    expect(canOpen(summary, 'CLIENTE')).toBe(true);
    expect(canOpen(summary, 'ANALISTA')).toBe(true);
    expect(routeTitle(summary, 'CLIENTE')).toBe('Resumo');
    expect(routeTitle(summary, 'ANALISTA')).toBe('Análise');
    expect(canOpen(findRoute('/solicitacoes/1/decisao')!, 'CLIENTE')).toBe(
      false,
    );
    expect(canOpen(findRoute('/solicitacoes/1/auditoria')!, 'ANALISTA')).toBe(
      true,
    );
  });
});

describe('retorno do login', () => {
  it.each(['?retorno=/fila', '?retorno=%2Ffila'])('aceita %s', (search) => {
    expect(readReturn(search)).toBe('/fila');
  });

  it('preserva a busca do endereço interno válido', () => {
    const target = '/fila?status=EM_ANALISE&pagina=3';
    expect(
      readReturn(new URLSearchParams({ retorno: target }).toString()),
    ).toBe(target);
  });

  it.each([
    'https://fora.invalid',
    '//fora.invalid',
    '/\\fora.invalid',
    '/%5cfora.invalid',
    '%2F%2Ffora.invalid',
    '/%66ila',
    '/fila\u0000',
    '/fila?status=%0A',
    '/fila#fragmento',
    '/solicitacoes/000',
    '/desconhecida',
    '/entrar',
    '/cadastro',
    '/',
  ])('recusa %j', (target) => {
    expect(
      readReturn(new URLSearchParams({ retorno: target }).toString()),
    ).toBeUndefined();
  });

  it('preserva a barra final e a busca do retorno', () => {
    const target = '/solicitacoes/1042/documentos/?pagina=2';
    expect(
      readReturn(new URLSearchParams({ retorno: target }).toString()),
    ).toBe(target);
  });

  it.each(['//', '/fila//', '/solicitacoes//1042/'])(
    'recusa barras duplicadas em %s',
    (path) => {
      expect(findRoute(path)).toBeUndefined();
      expect(
        readReturn(new URLSearchParams({ retorno: path }).toString()),
      ).toBeUndefined();
    },
  );

  it('recusa o parâmetro repetido mesmo com chave codificada', () => {
    expect(readReturn('?retorno=/fila&retorn%6F=/fila')).toBeUndefined();
  });
});
