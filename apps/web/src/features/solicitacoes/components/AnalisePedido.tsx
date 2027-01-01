import type { ReactNode } from 'react';
import { formatarCentavos } from '../../../shared/lib/centavos';
import { dataHoraEmBrasilia } from '../../../shared/lib/datas';
import { formatarPrazo } from '../../../shared/lib/prazo';
import { formatarTaxaMensal } from '../../../shared/lib/taxa-mensal';
import { Aviso } from '../../../shared/ui/Aviso';
import { ResumoPares } from '../../../shared/ui/ResumoPares';
import { Selo } from '../../../shared/ui/Selo';
import { riscoPedido } from '../model/fila';
import { nomesModalidades } from '../model/pedido';
import type { DetalheResponsavel } from '../model/respostas';
import { DadosProtegidos } from './DadosProtegidos';

export function AnalisePedido({
  pedido,
  nomeResponsavel,
  reler,
  transferencia,
}: {
  pedido: DetalheResponsavel;
  nomeResponsavel: string;
  reler: () => void;
  transferencia: ReactNode;
}) {
  const { conferencia, alertaInicial, relogio } = pedido;
  const intervalo = relogio.ultimoIntervalo;
  const estadoTempo = !intervalo
    ? 'A análise ainda não começou.'
    : intervalo.encerradoEm
      ? `Pausada desde ${dataHoraEmBrasilia(intervalo.encerradoEm)}.`
      : `Em contagem desde ${dataHoraEmBrasilia(intervalo.iniciadoEm)}.`;
  return (
    <>
      {conferencia ? (
        <Aviso
          variant={conferencia.excedeLimite ? 'warning' : 'success'}
          title={
            conferencia.excedeLimite
              ? 'Renda conferida · pedido acima do limite'
              : 'Renda conferida · pedido dentro do limite'
          }
        >
          {conferencia.excedeLimite
            ? 'A maior parcela do valor solicitado passa de 30% da renda comprovada.'
            : 'A maior parcela do valor solicitado está dentro do limite de 30% da renda comprovada.'}
        </Aviso>
      ) : (
        alertaInicial && (
          <Aviso variant="warning" title="Alerta inicial de renda">
            A maior parcela do pedido passa de 30% da renda declarada.
          </Aviso>
        )
      )}
      <div className="analise-pedido">
        <section className="cartao analise-tempo">
          <h2>Tempo de análise</h2>
          <p className="analise-relogio">
            {formatarTempo(relogio.tempoAtivoMs)}
          </p>
          <p className="texto-suave">{estadoTempo}</p>
        </section>
        <section className="cartao analise-risco">
          <h2>Risco</h2>
          <div>
            <Selo {...riscoPedido[pedido.risco ?? 'SEM_CLASSIFICACAO']} />
          </div>
        </section>
        <div className="analise-cliente">
          <DadosProtegidos
            key={String(!!pedido.rendaComprovadaMascarada)}
            pedido={pedido}
            reler={reler}
          />
          <section className="cartao">
            <h2>Pedido</h2>
            <ResumoPares
              itens={[
                {
                  rotulo: 'Modalidade',
                  valor: nomesModalidades[pedido.modalidade],
                },
                {
                  rotulo: 'Valor solicitado',
                  valor: formatarCentavos(pedido.valorCentavos),
                },
                { rotulo: 'Prazo', valor: formatarPrazo(pedido.parcelas) },
                {
                  rotulo: 'Taxa do catálogo',
                  valor: formatarTaxaMensal(pedido.taxaMensal),
                },
                { rotulo: 'Finalidade', valor: pedido.finalidade },
              ]}
            />
          </section>
        </div>
        <section className="cartao analise-responsavel">
          <div>
            <h2>Responsável</h2>
            <p>{nomeResponsavel} · você</p>
          </div>
          {transferencia}
        </section>
      </div>
    </>
  );
}

function formatarTempo(milissegundos: number) {
  const segundos = Math.floor(milissegundos / 1000);
  return [
    Math.floor(segundos / 3600),
    Math.floor(segundos / 60) % 60,
    segundos % 60,
  ]
    .map((valor) => String(valor).padStart(2, '0'))
    .join(':');
}
