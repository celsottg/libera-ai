import { useLayoutEffect, useRef } from 'react';
import { Link } from 'react-router';
import { formatarCentavos } from '../../../shared/lib/centavos';
import { focoLivre } from '../../../shared/lib/foco';
import { formatarPrazo } from '../../../shared/lib/prazo';
import { formatarTaxaMensal } from '../../../shared/lib/taxa-mensal';
import { Aviso } from '../../../shared/ui/Aviso';
import { ResumoPares } from '../../../shared/ui/ResumoPares';
import { acoesDoPedido, nomesModalidades } from '../model/pedido';
import type { DetalheResponsavel } from '../model/respostas';
import { AvisoDaAnalise } from './AvisoDaAnalise';
import { ConferenciaPedido } from './ConferenciaPedido';
import { DadosProtegidos } from './DadosProtegidos';
import { RiscoAnalise } from './RiscoAnalise';
import { TempoAnalise } from './TempoAnalise';
import { TransferenciaPedido } from './TransferenciaPedido';
import { useAcoesAnalise } from './use-acoes-analise';

export function AnalisePedido({
  pedido,
  nomeResponsavel,
  reler,
  recebidoEm,
  consultaFalhou,
  documentos,
  decisao,
  voltar,
  naoEncontrado,
}: {
  pedido: DetalheResponsavel;
  nomeResponsavel: string;
  reler: () => Promise<boolean>;
  recebidoEm: number;
  consultaFalhou: boolean;
  documentos: string;
  decisao?: string;
  voltar: string;
  naoEncontrado: () => void;
}) {
  const acoes = acoesDoPedido(
    pedido.visao,
    pedido.status,
    !!pedido.proposta?.vencida,
    pedido.relogio.ultimoIntervalo,
  );
  const {
    bloqueada,
    emCurso,
    enviando,
    executar,
    ocupar,
    retorno,
    revisaoRenda,
    conferenciaParaFoco,
  } = useAcoesAnalise(pedido, consultaFalhou, naoEncontrado, reler);
  const conferencia = pedido.conferencia;
  const avisoConferencia = useRef<HTMLDivElement>(null);
  const editarRenda = acoes.includes('conferir');
  const linkDecisao = pedido.status === 'EM_ANALISE' && decisao;

  useLayoutEffect(() => {
    if (conferencia && conferencia === conferenciaParaFoco && focoLivre())
      avisoConferencia.current?.focus();
  }, [conferencia, conferenciaParaFoco]);

  return (
    <>
      {conferencia ? (
        <Aviso
          ref={avisoConferencia}
          variant={conferencia.excedeLimite ? 'warning' : 'success'}
          title={
            conferencia.excedeLimite
              ? 'Renda conferida · pedido acima do limite'
              : 'Renda conferida · pedido dentro do limite'
          }
        >
          <p>
            {conferencia.excedeLimite
              ? 'A maior parcela do valor solicitado passa de 30% da renda comprovada.'
              : 'A maior parcela do valor solicitado está dentro do limite de 30% da renda comprovada.'}
            {conferencia.excedeLimite &&
              linkDecisao &&
              ' Ajuste a oferta na aba Decisão.'}
          </p>
          {conferencia.excedeLimite && linkDecisao && (
            <Link className="analise-link-decisao" to={linkDecisao}>
              Ir para a Decisão
            </Link>
          )}
        </Aviso>
      ) : (
        pedido.alertaInicial && (
          <Aviso variant="warning" title="Alerta inicial de renda">
            A maior parcela do pedido passa de 30% da renda declarada.
          </Aviso>
        )
      )}
      {!editarRenda && retorno?.cartao === 'renda' && (
        <AvisoDaAnalise retorno={retorno} />
      )}
      <div className="analise-pedido">
        <TempoAnalise
          pedido={pedido}
          acoes={acoes}
          recebidoEm={recebidoEm}
          enviando={enviando}
          bloqueada={bloqueada}
          retorno={retorno?.cartao === 'tempo' ? retorno : undefined}
          executar={(comando) => void executar('tempo', comando)}
        />
        <RiscoAnalise
          pedido={pedido}
          editar={acoes.includes('classificar')}
          enviando={enviando === 'classificar'}
          bloqueada={bloqueada}
          retorno={retorno?.cartao === 'risco' ? retorno : undefined}
          classificar={(risco, aoConfirmar) =>
            void executar('risco', { tipo: 'classificar', risco }, aoConfirmar)
          }
        />
        <div className="analise-cliente">
          {editarRenda && (
            <ConferenciaPedido
              pedido={pedido}
              conferencia={conferencia}
              documentos={documentos}
              enviando={enviando === 'conferir'}
              gravando={emCurso === 'renda'}
              temEscrita={emCurso !== undefined}
              bloqueada={bloqueada}
              retorno={retorno?.cartao === 'renda' ? retorno : undefined}
              conferir={(comando, aoConfirmar) =>
                void executar('renda', comando, aoConfirmar)
              }
            />
          )}
          <DadosProtegidos
            key={JSON.stringify([
              pedido.rendaComprovadaMascarada,
              pedido.conferencia?.versaoDocumentoId,
              pedido.conferencia?.conferidaEm,
              revisaoRenda,
            ])}
            pedido={pedido}
            reler={() => void reler()}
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
          <TransferenciaPedido
            pedido={pedido}
            voltar={voltar}
            reler={reler}
            naoEncontrado={naoEncontrado}
            bloqueada={bloqueada}
            permitida={acoes.includes('transferir')}
            outraEscrita={emCurso !== undefined && emCurso !== 'transferir'}
            ocupar={(execucao) => ocupar('transferir', execucao)}
          />
        </section>
      </div>
    </>
  );
}
