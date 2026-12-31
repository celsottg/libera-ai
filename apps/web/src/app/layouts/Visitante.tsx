import { PaginaAcesso } from '../../features/identidade/pages/PaginaAcesso';
import { Inicio } from '../pages/Inicio';
import type { AppRoute } from '../routes/model';

export default function Visitante({
  route,
  title,
}: {
  route: AppRoute;
  title: string;
}) {
  return route.id === 'inicio' ? <Inicio /> : <PaginaAcesso title={title} />;
}
