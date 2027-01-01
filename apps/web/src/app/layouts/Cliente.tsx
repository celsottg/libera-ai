import { SimularCredito } from '../../features/credito/pages/SimularCredito';
import { NovaSolicitacao } from '../../features/solicitacoes/pages/NovaSolicitacao';
import { PaginaSolicitacoes } from '../../features/solicitacoes/pages/PaginaSolicitacoes';
import { pathFor, type AppRoute } from '../routes/model';

export default function Cliente({
  route,
  title,
}: {
  route: AppRoute;
  title: string;
}) {
  if (route.id === 'simular')
    return <SimularCredito title={title} novaSolicitacao={pathFor('nova')} />;
  if (route.id === 'nova')
    return <NovaSolicitacao title={title} simular={pathFor('simular')} />;
  return <PaginaSolicitacoes title={title} />;
}
