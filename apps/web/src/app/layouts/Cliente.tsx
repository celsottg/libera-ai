import { SimularCredito } from '../../features/credito/pages/SimularCredito';
import { PaginaSolicitacoes } from '../../features/solicitacoes/pages/PaginaSolicitacoes';
import type { AppRoute } from '../routes/model';

export default function Cliente({
  route,
  title,
}: {
  route: AppRoute;
  title: string;
}) {
  return route.id === 'simular' ? (
    <SimularCredito title={title} />
  ) : (
    <PaginaSolicitacoes title={title} />
  );
}
