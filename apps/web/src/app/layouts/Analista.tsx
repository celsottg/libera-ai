import { PaginaAcesso } from '../../features/identidade/pages/PaginaAcesso';
import { Indicadores } from '../../features/indicadores/pages/Indicadores';
import { PaginaSolicitacoes } from '../../features/solicitacoes/pages/PaginaSolicitacoes';
import type { AppRoute } from '../routes/model';

export default function Analista({
  route,
  title,
}: {
  route: AppRoute;
  title: string;
}) {
  if (route.id === 'primeiro') return <PaginaAcesso title={title} />;
  if (route.id === 'indicadores') return <Indicadores title={title} />;
  return <PaginaSolicitacoes title={title} />;
}
