import type { Ref } from 'react';
import { formatarCentavos } from '../../../shared/lib/centavos';
import type { TermosSimulados } from '../../../shared/lib/simulacao-credito';
import { formatarTaxaMensal } from '../../../shared/lib/taxa-mensal';
import { Botao } from '../../../shared/ui/Botao';
import { ResumoPares } from '../../../shared/ui/ResumoPares';

type Props = {
  cartao: Ref<HTMLElement>;
  visivel: boolean;
  resultado: TermosSimulados['simulacao'] | undefined;
  condicoesAlteradas: boolean;
  novaVersao: boolean;
  bloqueado: boolean;
  onSolicitar: () => void;
};

export function ResultadoSimulacao({
  cartao,
  visivel,
  resultado,
  condicoesAlteradas,
  novaVersao,
  bloqueado,
  onSolicitar,
}: Props) {
  return (
    <section
      className="cartao resultado-simulacao"
      aria-live="polite"
      hidden={!visivel}
      ref={cartao}
    >
      <h2>Resultado da simulação</h2>
      {resultado ? (
        <>
          {novaVersao && (
            <p>
              As condições da modalidade foram atualizadas. Confira os valores.
            </p>
          )}
          <ResumoPares
            itens={[
              {
                rotulo: `${resultado.parcelas - 1} parcelas de`,
                valor: formatarCentavos(resultado.parcelaRegularCentavos),
                estilo: 'destaque',
              },
              {
                rotulo: 'Última parcela',
                valor: formatarCentavos(resultado.ultimaParcelaCentavos),
              },
              {
                rotulo: 'Taxa',
                valor: formatarTaxaMensal(resultado.taxaMensal),
              },
              {
                rotulo: 'Juros',
                valor: formatarCentavos(resultado.jurosCentavos),
              },
              {
                rotulo: 'Total a pagar',
                valor: formatarCentavos(resultado.totalCentavos),
                estilo: 'total',
              },
            ]}
          />
          <p className="texto-suave">
            Cálculo pela Tabela Price. A simulação ainda não é uma proposta.
          </p>
          <Botao disabled={bloqueado} onClick={onSolicitar}>
            Solicitar este crédito
          </Botao>
        </>
      ) : (
        <p className="texto-suave">
          {condicoesAlteradas
            ? 'As condições mudaram. Simule novamente.'
            : 'As parcelas e o custo total aparecem aqui depois da simulação.'}
        </p>
      )}
    </section>
  );
}
