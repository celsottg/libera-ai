import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { formatarCentavos } from '../../../shared/lib/centavos';
import { dataEmBrasilia } from '../../../shared/lib/datas';
import { formatarPrazo } from '../../../shared/lib/prazo';
import { Aviso } from '../../../shared/ui/Aviso';
import { Carregando } from '../../../shared/ui/Carregando';
import { EstadoVazio } from '../../../shared/ui/EstadoVazio';
import { FalhaApi } from '../../../shared/ui/FalhaApi';
import { ListaPedidos } from '../../../shared/ui/ListaPedidos';
import { Paginacao } from '../../../shared/ui/Paginacao';
import { ResumoPares } from '../../../shared/ui/ResumoPares';
import { Selo } from '../../../shared/ui/Selo';
import { useMinhasSolicitacoes } from '../api/solicitacoes';
import { nomesModalidades, paginaDaUrl, statusPedido } from '../model/pedido';

export function PaginaSolicitacoes({
  title,
  simular,
  pedido,
}: {
  title: string;
  simular: string;
  pedido: (id: string) => string;
}) {
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const pagina = paginaDaUrl(search);
  const consulta = useMinhasSolicitacoes(pagina);
  const titulo = useRef<HTMLHeadingElement>(null);
  const paginaAnterior = useRef(pagina);

  useLayoutEffect(() => {
    if (paginaAnterior.current === pagina) return;
    paginaAnterior.current = pagina;
    titulo.current?.focus();
  }, [pagina]);
  const [chaveReutilizada] = useState(state?.chaveReutilizada === true);
  const limpouEstado = useRef(false);
  const urlPagina = (numero: number) =>
    numero === 1 ? pathname : pathname + '?pagina=' + numero;

  useLayoutEffect(() => {
    const parametros = new URLSearchParams(search);
    const paginas = parametros.getAll('pagina');
    const invalida =
      paginas.length > 0 &&
      (paginas.length !== 1 || paginas[0] !== String(pagina));
    const limparAviso = chaveReutilizada && !limpouEstado.current;
    if (!invalida && !limparAviso) return;
    limpouEstado.current = true;
    if (invalida) parametros.set('pagina', String(pagina));
    const novaBusca = parametros.toString();
    void navigate(
      { pathname, search: novaBusca ? '?' + novaBusca : '' },
      { replace: true, state: null },
    );
  }, [chaveReutilizada, navigate, pagina, pathname, search]);

  const dados = consulta.data;
  return (
    <>
      <div className="titulo-pedido">
        <h1 ref={titulo} tabIndex={-1}>
          {title}
        </h1>
        {!!dados?.total && (
          <Link className="botao botao-secondary" to={simular}>
            Nova simulação
          </Link>
        )}
      </div>
      {chaveReutilizada && (
        <Aviso variant="warning">
          Esta chave já identifica uma solicitação. Confira seus pedidos antes
          de enviar outro.
        </Aviso>
      )}
      {consulta.isError && (
        <FalhaApi
          erro={consulta.error}
          onRetry={() => void consulta.refetch()}
        />
      )}
      {!dados && consulta.isPending && <Carregando />}
      {dados && !dados.total && (
        <EstadoVazio
          title="Você ainda não tem solicitações"
          action={
            <Link className="botao" to={simular}>
              Simular crédito
            </Link>
          }
        >
          Simule um crédito para conhecer as parcelas antes de pedir.
        </EstadoVazio>
      )}
      {dados && dados.total > 0 && !dados.itens.length && (
        <EstadoVazio
          title="Página sem solicitações"
          action={
            <Link className="botao botao-secondary" to={urlPagina(1)}>
              Voltar à primeira página
            </Link>
          }
        >
          Não há solicitações nesta página.
        </EstadoVazio>
      )}
      {dados && !!dados.itens.length && (
        <>
          <ListaPedidos
            rotulo="Minhas solicitações"
            colunas={[
              'Pedido',
              'Modalidade',
              'Valor solicitado',
              'Prazo',
              'Enviada em',
              'Status',
            ]}
            linhas={dados.itens.map((item) => {
              const link = pedido(item.id);
              const modalidade = nomesModalidades[item.modalidade];
              const valor = formatarCentavos(item.valorCentavos);
              const prazo = formatarPrazo(item.parcelas);
              const data = dataEmBrasilia(item.enviadaEm);
              return {
                id: item.id,
                celulas: [
                  <Link to={link}>#{item.id}</Link>,
                  modalidade,
                  valor,
                  prazo,
                  data,
                  <Selo {...statusPedido[item.status]} />,
                ],
                cartao: (
                  <Link className="cartao cartao-pedido-link" to={link}>
                    <div className="titulo-pedido">
                      <strong>
                        #{item.id} · {modalidade}
                      </strong>
                      <Selo {...statusPedido[item.status]} />
                    </div>
                    <ResumoPares
                      itens={[
                        { rotulo: 'Valor solicitado', valor },
                        { rotulo: 'Prazo', valor: prazo },
                        { rotulo: 'Enviada em', valor: data },
                      ]}
                    />
                  </Link>
                ),
              };
            })}
          />
          <p className="texto-suave">
            {dados.total === 1
              ? '1 solicitação'
              : `${dados.total} solicitações`}
          </p>
          <Paginacao
            pagina={pagina}
            paginas={Math.ceil(dados.total / dados.tamanho)}
            endereco={urlPagina}
          />
        </>
      )}
    </>
  );
}
