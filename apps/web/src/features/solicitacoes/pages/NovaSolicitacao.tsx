import { useLayoutEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { formatarCentavos } from '../../../shared/lib/centavos';
import { formatarPrazo } from '../../../shared/lib/prazo';
import { termosSimuladosSchema } from '../../../shared/lib/simulacao-credito';
import { ResumoPares } from '../../../shared/ui/ResumoPares';

export function NovaSolicitacao({
  title,
  simular,
}: {
  title: string;
  simular: string;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [termos] = useState(() =>
    termosSimuladosSchema.safeParse(location.state),
  );
  const historicoLimpo = useRef(false);

  useLayoutEffect(() => {
    if (termos.success && !historicoLimpo.current) {
      historicoLimpo.current = true;
      void navigate(location.pathname, {
        replace: true,
        state: null,
        preventScrollReset: true,
      });
    }
  }, [location.pathname, navigate, termos.success]);

  if (!termos.success) return <Navigate replace to={simular} />;
  const { nomeModalidade, simulacao } = termos.data;
  return (
    <div className="nova-solicitacao">
      <h1>{title}</h1>
      <section className="cartao">
        <h2>Crédito simulado</h2>
        <ResumoPares
          itens={[
            {
              rotulo: nomeModalidade,
              valor: formatarCentavos(simulacao.valorCentavos),
            },
            {
              rotulo: formatarPrazo(simulacao.parcelas),
              valor: `${simulacao.parcelas - 1} × ${formatarCentavos(simulacao.parcelaRegularCentavos)}`,
            },
          ]}
        />
        <Link to={simular}>Alterar a simulação</Link>
      </section>
      <p className="texto-suave">
        O envio do pedido estará disponível na próxima etapa.
      </p>
    </div>
  );
}
