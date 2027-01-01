import { PrimeiroAcesso } from '../../features/identidade/pages/PrimeiroAcesso';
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
  if (route.id === 'primeiro') return <PrimeiroAcesso />;
  if (route.id === 'indicadores') return <Indicadores title={title} />;
  return <PaginaSolicitacoes title={title} />;
}
