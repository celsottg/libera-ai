import { useLocation, useParams } from 'react-router';
import { SimularCredito } from '../../features/credito/pages/SimularCredito';
import { NovaSolicitacao } from '../../features/solicitacoes/pages/NovaSolicitacao';
import { PaginaPedido } from '../../features/solicitacoes/pages/PaginaPedido';
import { PaginaSolicitacoes } from '../../features/solicitacoes/pages/PaginaSolicitacoes';
import { pathFor, type AppRoute } from '../routes/model';

const pedido = (id: string) => pathFor('resumo').replace(':id', id);

export default function Cliente({
  route,
  title,
}: {
  route: AppRoute;
  title: string;
}) {
  const { id } = useParams();
  const local = useLocation();
  const minhas = pathFor('minhas');
  const simular = pathFor('simular');
  if (route.id === 'simular')
    return (
      <SimularCredito
        key={local.state?.novaSimulacao === true ? local.key : undefined}
        title={title}
        novaSolicitacao={pathFor('nova')}
      />
    );
  if (route.id === 'nova')
    return (
      <NovaSolicitacao
        title={title}
        simular={simular}
        minhas={minhas}
        pedido={pedido}
      />
    );
  if (id && (route.id === 'resumo' || route.id === 'documentos'))
    return (
      <PaginaPedido
        key={`${id}:${route.id}`}
        id={id}
        aba={route.id}
        minhas={minhas}
        resumo={pedido(id)}
        documentos={pathFor('documentos').replace(':id', id)}
      />
    );
  if (route.id === 'conversa') return <h1>{title}</h1>;
  return <PaginaSolicitacoes title={title} simular={simular} pedido={pedido} />;
}
