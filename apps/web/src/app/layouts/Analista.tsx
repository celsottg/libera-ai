import { useParams } from 'react-router';
import { PrimeiroAcesso } from '../../features/identidade/pages/PrimeiroAcesso';
import { Indicadores } from '../../features/indicadores/pages/Indicadores';
import { PaginaFila } from '../../features/solicitacoes/pages/PaginaFila';
import { PaginaPedido } from '../../features/solicitacoes/pages/PaginaPedido';
import { pathFor, type AppRoute } from '../routes/model';

const pedido = (id: string) => pathFor('resumo').replace(':id', id);

export default function Analista({
  route,
  title,
}: {
  route: AppRoute;
  title: string;
}) {
  const { id } = useParams();
  if (route.id === 'primeiro') return <PrimeiroAcesso />;
  if (route.id === 'indicadores') return <Indicadores title={title} />;
  if (route.id === 'fila') return <PaginaFila title={title} pedido={pedido} />;
  if (id && (route.id === 'resumo' || route.id === 'documentos'))
    return (
      <PaginaPedido
        key={`${id}:${route.id}`}
        id={id}
        aba={route.id}
        voltar={pathFor('fila')}
        resumo={pedido(id)}
        documentos={pathFor('documentos').replace(':id', id)}
        decisao={pathFor('decisao').replace(':id', id)}
      />
    );
  return <h1>{title}</h1>;
}
