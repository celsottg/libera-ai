import { lazy } from 'react';
import { useOutletContext } from 'react-router';
import { routeTitle, type AppRoute, type Perfil } from './model';

const areas = {
  VISITANTE: lazy(() => import('../layouts/Visitante')),
  CLIENTE: lazy(() => import('../layouts/Cliente')),
  ANALISTA: lazy(() => import('../layouts/Analista')),
};

export function PaginaRota({ route }: { route: AppRoute }) {
  const perfil = useOutletContext<Perfil>();
  const Pagina = areas[perfil];
  return <Pagina route={route} title={routeTitle(route, perfil)} />;
}
