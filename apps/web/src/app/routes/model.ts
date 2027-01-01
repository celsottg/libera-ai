import type { components } from '@libera-ai/api-client';

export type Usuario = NonNullable<
  components['schemas']['ContextoNavegador']['usuario']
>;
export type Perfil = 'VISITANTE' | Usuario['perfil'];
type Area = 'visitante' | 'cliente' | 'analista' | 'pedido';

type Route = {
  id: string;
  path: string;
  title: string;
  area: Area;
  profiles: readonly Perfil[];
  menu?: string;
  home?: boolean;
};

export const routes = [
  {
    id: 'inicio',
    path: '/',
    title: 'Início',
    area: 'visitante',
    profiles: ['VISITANTE'],
    menu: 'Início',
    home: true,
  },
  {
    id: 'entrar',
    path: '/entrar',
    title: 'Entrar',
    area: 'visitante',
    profiles: ['VISITANTE'],
    menu: 'Entrar',
  },
  {
    id: 'cadastro',
    path: '/cadastro',
    title: 'Criar conta',
    area: 'visitante',
    profiles: ['VISITANTE'],
    menu: 'Criar conta',
  },
  {
    id: 'recuperar',
    path: '/recuperar-senha',
    title: 'Esqueci minha senha',
    area: 'visitante',
    profiles: ['VISITANTE'],
  },
  {
    id: 'minhas',
    path: '/minhas-solicitacoes',
    title: 'Minhas solicitações',
    area: 'cliente',
    profiles: ['CLIENTE'],
    menu: 'Minhas solicitações',
    home: true,
  },
  {
    id: 'simular',
    path: '/simular',
    title: 'Simular crédito',
    area: 'cliente',
    profiles: ['CLIENTE'],
    menu: 'Simular crédito',
  },
  {
    id: 'nova',
    path: '/solicitacoes/nova',
    title: 'Nova solicitação',
    area: 'cliente',
    profiles: ['CLIENTE'],
  },
  {
    id: 'resumo',
    path: '/solicitacoes/:id',
    title: 'Resumo ou Análise',
    area: 'pedido',
    profiles: ['CLIENTE', 'ANALISTA'],
  },
  {
    id: 'documentos',
    path: '/solicitacoes/:id/documentos',
    title: 'Documentos',
    area: 'pedido',
    profiles: ['CLIENTE', 'ANALISTA'],
  },
  {
    id: 'conversa',
    path: '/solicitacoes/:id/conversa',
    title: 'Conversa',
    area: 'pedido',
    profiles: ['CLIENTE', 'ANALISTA'],
  },
  {
    id: 'decisao',
    path: '/solicitacoes/:id/decisao',
    title: 'Decisão',
    area: 'pedido',
    profiles: ['ANALISTA'],
  },
  {
    id: 'auditoria',
    path: '/solicitacoes/:id/auditoria',
    title: 'Auditoria',
    area: 'pedido',
    profiles: ['ANALISTA'],
  },
  {
    id: 'fila',
    path: '/fila',
    title: 'Fila da equipe',
    area: 'analista',
    profiles: ['ANALISTA'],
    menu: 'Fila',
    home: true,
  },
  {
    id: 'indicadores',
    path: '/indicadores',
    title: 'Indicadores',
    area: 'analista',
    profiles: ['ANALISTA'],
    menu: 'Indicadores',
  },
  {
    id: 'primeiro',
    path: '/primeiro-acesso',
    title: 'Primeiro acesso',
    area: 'analista',
    profiles: ['ANALISTA'],
  },
] as const satisfies readonly Route[];

export type AppRoute = (typeof routes)[number];

export function pathFor(id: AppRoute['id']): string {
  return routes.find((route) => route.id === id)!.path;
}

const requestId = /^[1-9][0-9]{0,17}$/;

export function findRoute(path: string): AppRoute | undefined {
  if (path.includes('//')) return undefined;
  const normalized =
    path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  const exact = routes.find((route) => route.path === normalized);
  if (exact) return exact;

  const parts = normalized.split('/');
  return routes.find((route) => {
    const pattern = route.path.split('/');
    if (pattern.length !== parts.length || !pattern.includes(':id'))
      return false;
    return pattern.every((part, index) => {
      const value = parts[index];
      return part === ':id'
        ? value !== undefined && requestId.test(value)
        : value === part;
    });
  });
}

export function canOpen(route: AppRoute, profile: Perfil): boolean {
  return (route.profiles as readonly Perfil[]).includes(profile);
}

export function initialPath(profile: Perfil): string {
  return routes.find((route) => 'home' in route && canOpen(route, profile))!
    .path;
}

export function safeReturn(target: string): string | undefined {
  if (
    !target.startsWith('/') ||
    target.includes('\\') ||
    target.includes('#') ||
    [...target].some(
      (character) =>
        character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127,
    ) ||
    /%(?:25)*(?:0[0-9a-f]|1[0-9a-f]|7f)/i.test(target)
  )
    return;

  const [path] = target.split('?', 1);
  const route = findRoute(path ?? '');
  if (route && route.area !== 'visitante') return target;
}

export function readReturn(search: string): string | undefined {
  const values = new URLSearchParams(search).getAll('retorno');
  return values.length === 1 && values[0] ? safeReturn(values[0]) : undefined;
}

export function loginPath(target: string): string {
  const retorno = safeReturn(target);
  const entrar = pathFor('entrar');
  return retorno ? `${entrar}?${new URLSearchParams({ retorno })}` : entrar;
}

export function accessPath(
  id: 'entrar' | 'cadastro' | 'recuperar',
  search: string,
) {
  const path = pathFor(id);
  const retorno = readReturn(search);
  return retorno ? `${path}?${new URLSearchParams({ retorno })}` : path;
}

export function routeTitle(route: AppRoute, profile: Perfil): string {
  return route.id === 'resumo'
    ? profile === 'ANALISTA'
      ? 'Análise'
      : 'Resumo'
    : route.title;
}

export type RouteDecision =
  | { kind: 'page'; route: AppRoute }
  | { kind: 'redirect'; to: string }
  | { kind: 'not-found' | 'access-denied' };

function resumoDoTitular(
  path: string,
  route: AppRoute | undefined,
  profile: Perfil,
) {
  if (
    profile === 'CLIENTE' &&
    (route?.id === 'decisao' || route?.id === 'auditoria')
  )
    return path.replace(/\/(decisao|auditoria)\/?$/, '');
}

export function decideRoute(
  path: string,
  search: string,
  usuario: Usuario | null,
): RouteDecision {
  const route = findRoute(path);
  const profile = usuario?.perfil ?? 'VISITANTE';

  if (usuario?.configurarPergunta && route?.id !== 'primeiro')
    return { kind: 'redirect', to: pathFor('primeiro') };
  if (!route) return { kind: 'not-found' };
  if (!usuario && route.area !== 'visitante')
    return { kind: 'redirect', to: loginPath(path + search) };
  if (usuario && route.area === 'visitante') {
    const target = route.id === 'entrar' ? readReturn(search) : undefined;
    const targetPath = target?.split('?')[0] ?? '';
    const destination = target ? findRoute(targetPath) : undefined;
    const resumo = resumoDoTitular(targetPath, destination, profile);
    if (resumo) return { kind: 'redirect', to: resumo };
    const allowed =
      destination &&
      destination.id !== 'primeiro' &&
      canOpen(destination, profile);
    return {
      kind: 'redirect',
      to: target && allowed ? target : initialPath(profile),
    };
  }
  const resumo = resumoDoTitular(path, route, profile);
  if (resumo) return { kind: 'redirect', to: resumo };
  if (!canOpen(route, profile)) return { kind: 'access-denied' };
  if (route.id === 'primeiro' && !usuario?.configurarPergunta)
    return { kind: 'redirect', to: initialPath(profile) };
  return { kind: 'page', route };
}
