import { Link } from 'react-router';
import { formatarCentavos } from '../../../shared/lib/centavos';
import { dataHoraEmBrasilia } from '../../../shared/lib/datas';
import { formatarPrazo } from '../../../shared/lib/prazo';
import { Botao } from '../../../shared/ui/Botao';
import { ListaPedidos } from '../../../shared/ui/ListaPedidos';
import { Selo } from '../../../shared/ui/Selo';
import { riscoPedido } from '../model/fila';
import { nomesModalidades, statusPedido } from '../model/pedido';
import type { ItemFila } from '../model/respostas';

type Props = {
  itens: ItemFila[];
  atorId: string;
  pedido: (id: string) => string;
  assumir: (item: ItemFila) => void;
  atribuir: (item: ItemFila, origem: HTMLButtonElement) => void;
  assumindo?: string;
  bloquearEscritas: boolean;
};

export function ResultadosFila({
  itens,
  atorId,
  pedido,
  assumir,
  atribuir,
  assumindo,
  bloquearEscritas,
}: Props) {
  return (
    <div
      className="fila-resultados"
      role="region"
      aria-label="Resultados da fila"
      tabIndex={0}
    >
      <ListaPedidos
        rotulo="Solicitações da equipe"
        colunas={[
          'Pedido',
          'Enviada em',
          'Modalidade',
          'Valor',
          'Prazo',
          'Status',
          'Risco',
          'Responsável',
        ]}
        linhas={itens.map((item) => {
          const { id, status, responsavel } = item;
          const meu = responsavel?.id === atorId;
          const livre = !responsavel && status === 'SOLICITADA';
          const encerrado =
            status === 'REPROVADA' ||
            status === 'CONTRATADA' ||
            status === 'CANCELADA';
          const nome = meu ? 'Você' : (responsavel?.nome ?? 'Sem responsável');
          const responsavelNoCartao = responsavel
            ? `responsável: ${meu ? 'você' : responsavel.nome}`
            : 'sem responsável';
          const modalidade = nomesModalidades[item.modalidade];
          const enviadaEm = dataHoraEmBrasilia(item.enviadaEm);
          const valor = formatarCentavos(item.valorCentavos);
          const prazo = formatarPrazo(item.parcelas);
          const seloStatus = <Selo {...statusPedido[status]} />;
          const seloRisco = (
            <Selo {...riscoPedido[item.risco ?? 'SEM_CLASSIFICACAO']} />
          );
          const alerta = item.alertaInicial && (
            <Selo rotulo="Alerta de renda" variante="atencao" />
          );
          const acoes = (rotuloAtribuir: string) =>
            livre ? (
              <>
                <Botao
                  variant="secondary"
                  disabled={bloquearEscritas}
                  busy={assumindo === id}
                  busyLabel="Assumindo…"
                  onClick={() => assumir(item)}
                >
                  Assumir
                </Botao>
                <Botao
                  variant="text"
                  data-atribuir={id}
                  disabled={bloquearEscritas}
                  onClick={(evento) => atribuir(item, evento.currentTarget)}
                >
                  {rotuloAtribuir}
                </Botao>
              </>
            ) : meu ? (
              <Link
                className={`botao botao-${encerrado ? 'secondary' : 'primary'} fila-abrir`}
                to={pedido(id)}
              >
                Abrir
              </Link>
            ) : null;
          const acoesNoCartao = acoes('Atribuir a um colega');
          return {
            id,
            celulas: [
              <div className="fila-identificacao">
                <strong>#{id}</strong>
                {alerta}
              </div>,
              <span className="fila-data">{enviadaEm}</span>,
              modalidade,
              valor,
              prazo,
              seloStatus,
              seloRisco,
              <div className="fila-responsavel">
                {!livre && <span>{nome}</span>}
                {acoes('Atribuir')}
              </div>,
            ],
            cartao: (
              <article className="cartao fila-cartao">
                <div className="fila-cartao-linha">
                  <strong>
                    #{id} · {modalidade}
                  </strong>
                  {seloStatus}
                </div>
                <div className="fila-cartao-linha">
                  <span>
                    {valor} · {prazo}
                  </span>
                  {seloRisco}
                </div>
                {alerta && <div>{alerta}</div>}
                <p className="texto-suave">
                  Enviada em {enviadaEm} · {responsavelNoCartao}
                </p>
                {acoesNoCartao && (
                  <div className="fila-cartao-acoes">{acoesNoCartao}</div>
                )}
              </article>
            ),
          };
        })}
      />
    </div>
  );
}
