import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ApiError } from '../../../shared/api/error';
import { formatarCentavos } from '../../../shared/lib/centavos';
import { dataHoraEmBrasilia } from '../../../shared/lib/datas';
import { formatarPrazo } from '../../../shared/lib/prazo';
import { formatarTaxaMensal } from '../../../shared/lib/taxa-mensal';
import { Abas } from '../../../shared/ui/Abas';
import { Aviso } from '../../../shared/ui/Aviso';
import { Carregando } from '../../../shared/ui/Carregando';
import { Cronologia } from '../../../shared/ui/Cronologia';
import { FalhaApi } from '../../../shared/ui/FalhaApi';
import { ResumoPares } from '../../../shared/ui/ResumoPares';
import { Selo } from '../../../shared/ui/Selo';
import { useDetalhePedido } from '../api/solicitacoes';
import { DadosProtegidos } from '../components/DadosProtegidos';
import { DocumentosPedido } from '../components/DocumentosPedido';
import { nomesModalidades, statusPedido } from '../model/pedido';

type Props = {
  id: string;
  aba: 'resumo' | 'documentos';
  resumo: string;
  documentos: string;
  minhas: string;
};

export function PaginaPedido({ id, aba, resumo, documentos, minhas }: Props) {
  const consulta = useDetalhePedido(id);
  const { pathname, state } = useLocation();
  const navigate = useNavigate();
  const [enviado] = useState(
    aba === 'resumo' && state?.protocoloEnviado === id,
  );
  const limpouEstado = useRef(false);
  useLayoutEffect(() => {
    if (enviado && !limpouEstado.current) {
      limpouEstado.current = true;
      void navigate(pathname, {
        replace: true,
        state: null,
        preventScrollReset: true,
      });
    }
  }, [enviado, navigate, pathname]);

  if (consulta.error instanceof ApiError && consulta.error.status === 404) {
    return (
      <>
        <h1>Pedido não encontrado</h1>
        <p>Confira o número do pedido ou volte para Minhas solicitações.</p>
        <div>
          <Link className="botao botao-secondary" to={minhas}>
            Minhas solicitações
          </Link>
        </div>
      </>
    );
  }
  if (consulta.isError && !consulta.data) {
    return (
      <>
        <h1>Solicitação #{id}</h1>
        <FalhaApi
          erro={consulta.error}
          onRetry={() => void consulta.refetch()}
        />
      </>
    );
  }
  const pedido = consulta.data;
  if (!pedido) return <Carregando />;
  const oferta = pedido.proposta;
  return (
    <>
      {enviado && (
        <Aviso variant="success">{`Solicitação enviada. Seu protocolo é #${id}.`}</Aviso>
      )}
      <div className="titulo-pedido">
        <h1>Solicitação #{id}</h1>
        <Selo {...statusPedido[pedido.status]} />
      </div>
      <Abas
        rotulo="Seções do pedido"
        abas={[
          { rotulo: 'Resumo', endereco: resumo, ativo: aba === 'resumo' },
          {
            rotulo: 'Documentos',
            endereco: documentos,
            ativo: aba === 'documentos',
          },
        ]}
      />
      {consulta.isError && (
        <FalhaApi
          erro={consulta.error}
          onRetry={() => void consulta.refetch()}
        />
      )}
      {aba === 'documentos' ? (
        <DocumentosPedido pedido={pedido} />
      ) : (
        <div className="resumo-pedido">
          <div className="grupo-pedido">
            <section className="cartao">
              <h2>Seu pedido</h2>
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
                    rotulo: 'Taxa',
                    valor: formatarTaxaMensal(pedido.taxaMensal),
                  },
                  { rotulo: 'Finalidade', valor: pedido.finalidade },
                  {
                    rotulo: 'Enviada em',
                    valor: dataHoraEmBrasilia(pedido.enviadaEm),
                  },
                ]}
              />
            </section>
            <DadosProtegidos
              key={String(!!pedido.rendaComprovadaMascarada)}
              pedido={pedido}
              reler={() => void consulta.refetch()}
            />
            {oferta && (
              <section className="cartao">
                <h2>Proposta</h2>
                {oferta.vencida && (
                  <Aviso variant="warning" title="Proposta vencida">
                    O prazo terminou em {dataHoraEmBrasilia(oferta.venceEm)}.
                  </Aviso>
                )}
                <ResumoPares
                  itens={[
                    {
                      rotulo: 'Valor',
                      valor: formatarCentavos(oferta.valorCentavos),
                    },
                    { rotulo: 'Prazo', valor: formatarPrazo(oferta.parcelas) },
                    {
                      rotulo: 'Taxa',
                      valor: formatarTaxaMensal(oferta.taxaMensal),
                    },
                    {
                      rotulo: 'Parcelas',
                      valor: `${oferta.parcelas - 1} × ${formatarCentavos(oferta.parcelaRegularCentavos)}`,
                    },
                    {
                      rotulo: 'Última parcela',
                      valor: formatarCentavos(oferta.ultimaParcelaCentavos),
                    },
                    {
                      rotulo: 'Juros',
                      valor: formatarCentavos(oferta.jurosCentavos),
                    },
                    {
                      rotulo: 'Total a pagar',
                      valor: formatarCentavos(oferta.totalCentavos),
                    },
                    {
                      rotulo: 'Vencimento',
                      valor: dataHoraEmBrasilia(oferta.venceEm),
                    },
                  ]}
                />
              </section>
            )}
          </div>
          <section className="cartao">
            <h2>Andamento</h2>
            <Cronologia
              marcos={pedido.cronologia.map((marco) => ({
                titulo: statusPedido[marco.status].rotulo,
                dataHora: dataHoraEmBrasilia(marco.ocorridoEm),
                mensagem: marco.mensagemAoCliente,
              }))}
            />
          </section>
        </div>
      )}
    </>
  );
}
