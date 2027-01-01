import type { TermosSimulados } from '../../../shared/lib/simulacao-credito';
import { formatarCentavos } from '../../../shared/lib/centavos';
import { formatarPrazo } from '../../../shared/lib/prazo';
import { formatarTaxaMensal } from '../../../shared/lib/taxa-mensal';
import { Aviso } from '../../../shared/ui/Aviso';
import { ResumoPares } from '../../../shared/ui/ResumoPares';

export function RevisaoPedido({
  termos,
  renda,
  identidade,
  comprovantes,
  reconfirmar,
}: {
  termos: TermosSimulados;
  renda: number;
  identidade: number;
  comprovantes: number;
  reconfirmar: boolean;
}) {
  const { simulacao, nomeModalidade, finalidade } = termos;
  return (
    <>
      {reconfirmar && (
        <Aviso variant="warning" title="As condições mudaram">
          Confira as novas condições e confirme para enviar.
        </Aviso>
      )}
      <section className="cartao" aria-label="Confira antes de enviar">
        <ResumoPares
          itens={[
            { rotulo: 'Modalidade', valor: nomeModalidade },
            {
              rotulo: 'Valor',
              valor: formatarCentavos(simulacao.valorCentavos),
            },
            { rotulo: 'Prazo', valor: formatarPrazo(simulacao.parcelas) },
            { rotulo: 'Taxa', valor: formatarTaxaMensal(simulacao.taxaMensal) },
            {
              rotulo: 'Parcelas',
              valor: `${simulacao.parcelas - 1} × ${formatarCentavos(simulacao.parcelaRegularCentavos)}`,
            },
            {
              rotulo: 'Última parcela',
              valor: formatarCentavos(simulacao.ultimaParcelaCentavos),
            },
            {
              rotulo: 'Juros',
              valor: formatarCentavos(simulacao.jurosCentavos),
            },
            {
              rotulo: 'Total a pagar',
              valor: formatarCentavos(simulacao.totalCentavos),
              estilo: 'total',
            },
            { rotulo: 'Finalidade', valor: finalidade },
            { rotulo: 'Renda mensal líquida', valor: formatarCentavos(renda) },
            { rotulo: 'Identidade', valor: quantidadeArquivos(identidade) },
            { rotulo: 'Renda', valor: quantidadeArquivos(comprovantes) },
          ]}
        />
      </section>
      <Aviso>
        Depois do envio, os documentos só podem ser corrigidos quando o analista
        pedir.
      </Aviso>
    </>
  );
}

function quantidadeArquivos(quantidade: number) {
  return quantidade === 1 ? '1 arquivo' : `${quantidade} arquivos`;
}
