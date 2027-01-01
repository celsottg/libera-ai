import { useQueryClient } from '@tanstack/react-query';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  ApiError,
  GENERIC_ERROR,
  isCancellation,
  isUncertainWrite,
} from '../../../shared/api/error';
import { queryKeys } from '../../../shared/api/keys';
import { useApiRequest } from '../../../shared/api/use-api';
import { useContextoSessao } from '../../../shared/sessao/sessao-context';
import { Aviso } from '../../../shared/ui/Aviso';
import { Botao } from '../../../shared/ui/Botao';
import { Carregando } from '../../../shared/ui/Carregando';
import { EstadoVazio } from '../../../shared/ui/EstadoVazio';
import { FalhaApi } from '../../../shared/ui/FalhaApi';
import { Paginacao } from '../../../shared/ui/Paginacao';
import { atribuirPedido, useFila } from '../api/equipe';
import { FiltrosDaFila } from '../components/FiltrosDaFila';
import { PainelResponsavel } from '../components/PainelResponsavel';
import { ResultadosFila } from '../components/ResultadosFila';
import {
  buscaDaFila,
  contarFiltros,
  filtrosDaUrl,
  type FiltrosFila,
} from '../model/fila';
import type { ItemFila } from '../model/respostas';

type AvisoDaFila = {
  mensagem: string;
  variant: 'success' | 'warning' | 'error';
};

export function PaginaFila({
  title,
  pedido,
}: {
  title: string;
  pedido: (id: string) => string;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { contexto, actionsBlocked } = useContextoSessao();
  const atorId = contexto.usuario?.id ?? '';
  const request = useApiRequest();
  const cache = useQueryClient();
  const filtros = filtrosDaUrl(location.search);
  const consulta = useFila(filtros);
  const ativos = contarFiltros(filtros);
  const faixaDaApi =
    consulta.error instanceof ApiError &&
    consulta.error.codigo === 'FAIXA_INVALIDA';
  const busca = buscaDaFila(filtros);
  const idFiltros = useId();

  const [aberto, setAberto] = useState(false);
  const [painel, setPainel] = useState<{
    id: string;
    versao: number;
    origem: HTMLButtonElement;
    entrada: string;
  }>();
  const [assumindo, setAssumindo] = useState<string>();
  const [aviso, setAviso] = useState<AvisoDaFila>();
  const escrevendo = useRef(false);
  const titulo = useRef<HTMLHeadingElement>(null);
  const avisoRef = useRef<HTMLDivElement>(null);
  const preferirAviso = useRef(false);
  const entradaAtual = useRef<string | undefined>(location.key);
  const buscaAnterior = useRef(busca);
  const paginaAnterior = useRef(filtros.pagina);

  useLayoutEffect(() => {
    entradaAtual.current = location.key;
    return () => {
      entradaAtual.current = undefined;
    };
  }, [location.key]);

  useLayoutEffect(() => {
    if (buscaAnterior.current !== busca) {
      buscaAnterior.current = busca;
      setAviso(undefined);
    }
    const transferiu = typeof location.state?.avisoTransferencia === 'string';
    if (transferiu)
      setAviso({
        variant: 'success',
        mensagem: location.state.avisoTransferencia,
      });
    if (busca !== location.search || transferiu)
      void navigate(
        { pathname: location.pathname, search: busca },
        { replace: true, state: null },
      );
  }, [busca, location.pathname, location.search, location.state, navigate]);

  useLayoutEffect(() => {
    if (paginaAnterior.current === filtros.pagina) return;
    paginaAnterior.current = filtros.pagina;
    titulo.current?.focus();
  }, [filtros.pagina]);

  useLayoutEffect(() => {
    if (aviso && !painel) avisoRef.current?.focus();
  }, [aviso, painel]);

  function navegar(proximos: FiltrosFila) {
    setAviso(undefined);
    titulo.current?.focus();
    void navigate({
      pathname: location.pathname,
      search: buscaDaFila(proximos),
    });
  }
  function relerFila() {
    titulo.current?.focus();
    void consulta.refetch();
  }
  function fecharPainel() {
    setPainel(undefined);
  }
  function restaurarFoco() {
    if (!painel || entradaAtual.current !== painel.entrada) return;
    if (preferirAviso.current) {
      (avisoRef.current ?? titulo.current)?.focus();
      return;
    }
    const candidatos = [
      painel.origem,
      ...document.querySelectorAll<HTMLButtonElement>(
        `[data-atribuir="${painel.id}"]`,
      ),
    ];
    (candidatos.find(visivel) ?? avisoRef.current ?? titulo.current)?.focus();
  }

  async function atribuir(
    id: string,
    versao: number,
    analistaId: string,
    assumir: boolean,
  ) {
    if (escrevendo.current || actionsBlocked) return;
    escrevendo.current = true;
    const entrada = location.key;
    if (assumir) setAssumindo(id);
    function concluir(proximo: AvisoDaFila) {
      if (entradaAtual.current !== entrada) return;
      preferirAviso.current = true;
      setAviso(proximo);
      fecharPainel();
    }
    try {
      const resultado = await atribuirPedido(request, {
        id,
        versao,
        analistaId,
      });
      concluir({
        variant: 'success',
        mensagem: assumir
          ? `Você assumiu o pedido #${id}. A análise só começa quando você iniciar a contagem.`
          : `Pedido #${id} atribuído a ${resultado.responsavel.nome}.`,
      });
    } catch (falha) {
      if (isCancellation(falha)) return;
      const erro = falha instanceof ApiError ? falha : undefined;
      if (erro?.status === 409 || erro?.status === 404) {
        concluir({
          variant: 'warning',
          mensagem:
            erro.status === 404
              ? 'Pedido não encontrado.'
              : erro.codigo === 'RESPONSAVEL_DEFINIDO'
                ? 'Este pedido já foi atribuído.'
                : erro.codigo === 'ESTADO_INVALIDO'
                  ? 'Esta ação não está mais disponível.'
                  : 'O pedido mudou. Confira os dados atuais.',
        });
      } else if (!erro || isUncertainWrite(erro)) {
        void cache.invalidateQueries({ queryKey: queryKeys.fila({}) });
        concluir({
          variant: 'warning',
          mensagem:
            'Não foi possível confirmar a atribuição. Confira a fila atualizada.',
        });
      } else if (assumir) {
        if (
          [500, 503].includes(erro.status ?? 0) ||
          erro.codigo === 'DESTINO_INATIVO'
        )
          void cache.invalidateQueries({ queryKey: queryKeys.fila({}) });
        if (erro.reaction === 'csrf' && entradaAtual.current === entrada) {
          titulo.current?.focus();
        } else if (
          erro.reaction !== 'csrf' &&
          erro.reaction !== 'session-expired' &&
          erro.reaction !== 'access-denied'
        )
          concluir({
            variant: 'error',
            mensagem:
              erro.reaction === 'unavailable' ? GENERIC_ERROR : erro.mensagem,
          });
      } else {
        throw erro;
      }
    } finally {
      escrevendo.current = false;
      setAssumindo(undefined);
    }
  }

  const dados = consulta.data;
  const paginas = dados
    ? Math.max(1, Math.ceil(dados.total / dados.tamanho))
    : 1;
  const primeira = location.pathname + buscaDaFila({ ...filtros, pagina: 1 });
  const painelAtual = painel?.entrada === location.key ? painel : undefined;
  return (
    <>
      <div className="titulo-pedido fila-titulo">
        <h1 ref={titulo} tabIndex={-1}>
          {title}
        </h1>
        <div className="fila-comandos">
          <Botao
            variant="secondary"
            className="fila-abrir-filtros"
            aria-controls={idFiltros}
            aria-expanded={aberto || faixaDaApi}
            onClick={() => setAberto(!aberto)}
          >
            {ativos ? `Filtrar (${ativos})` : 'Filtrar'}
          </Botao>
          <Botao
            variant="secondary"
            busy={consulta.isFetching}
            busyLabel="Atualizando…"
            onClick={relerFila}
          >
            Atualizar
          </Botao>
        </div>
      </div>
      {aviso && (
        <Aviso variant={aviso.variant} ref={avisoRef}>
          {aviso.mensagem}
        </Aviso>
      )}
      <FiltrosDaFila
        key={location.key}
        id={idFiltros}
        filtros={filtros}
        aberto={aberto}
        faixaDaApi={faixaDaApi}
        limpar={ativos ? () => navegar({ pagina: 1 }) : undefined}
        aplicar={navegar}
      />
      {consulta.isError && !faixaDaApi && (
        <FalhaApi erro={consulta.error} onRetry={relerFila} />
      )}
      {consulta.isPending && <Carregando />}
      {dados &&
        !dados.itens.length &&
        (filtros.pagina > paginas ? (
          <EstadoVazio
            title="Página sem solicitações"
            action={
              <Link className="botao botao-secondary" to={primeira}>
                Voltar à primeira página
              </Link>
            }
          >
            Não há solicitações nesta página.
          </EstadoVazio>
        ) : ativos > 0 ? (
          <EstadoVazio title="Nenhum pedido encontrado">
            Ajuste os filtros para consultar outras solicitações.
          </EstadoVazio>
        ) : (
          <EstadoVazio title="A fila está vazia">
            As solicitações enviadas aparecerão aqui.
          </EstadoVazio>
        ))}
      {dados && dados.itens.length > 0 && (
        <>
          <ResultadosFila
            itens={dados.itens}
            atorId={atorId}
            pedido={pedido}
            assumindo={assumindo}
            bloquearEscritas={
              actionsBlocked || assumindo !== undefined || !!painelAtual
            }
            assumir={(item: ItemFila) =>
              void atribuir(item.id, item.versao, atorId, true)
            }
            atribuir={(item, origem) => {
              preferirAviso.current = false;
              setPainel({
                id: item.id,
                versao: item.versao,
                origem,
                entrada: location.key,
              });
            }}
          />
          <p className="texto-suave">
            {dados.total === 1
              ? '1 solicitação'
              : `${dados.total} solicitações`}
            {paginas === 1 && ' · Página 1 de 1'}
          </p>
          <Paginacao
            pagina={filtros.pagina}
            paginas={paginas}
            endereco={(pagina) =>
              location.pathname + buscaDaFila({ ...filtros, pagina })
            }
          />
        </>
      )}
      {painelAtual && (
        <PainelResponsavel
          modo="atribuir"
          atorId={atorId}
          pedidoId={painelAtual.id}
          fechar={fecharPainel}
          restaurarFoco={restaurarFoco}
          gravar={(destino) =>
            atribuir(painelAtual.id, painelAtual.versao, destino.id, false)
          }
        />
      )}
    </>
  );
}

function visivel(botao: HTMLButtonElement) {
  if (!botao.isConnected || botao.disabled) return false;
  for (
    let elemento: HTMLElement | null = botao;
    elemento;
    elemento = elemento.parentElement
  ) {
    const css = getComputedStyle(elemento);
    if (
      elemento.hidden ||
      css.display === 'none' ||
      css.visibility === 'hidden'
    )
      return false;
  }
  return true;
}
