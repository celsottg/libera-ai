import { useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  ApiError,
  isCancellation,
  isUncertainWrite,
} from '../../../shared/api/error';
import { queryKeys } from '../../../shared/api/keys';
import { descartarPedido } from '../../../shared/api/query-client';
import { useApiRequest } from '../../../shared/api/use-api';
import { useContextoSessao } from '../../../shared/sessao/sessao-context';
import { focoLivre } from '../../../shared/lib/foco';
import { Aviso } from '../../../shared/ui/Aviso';
import { Botao } from '../../../shared/ui/Botao';
import { transferirPedido } from '../api/equipe';
import type { DetalheResponsavel } from '../model/respostas';
import { PainelResponsavel } from './PainelResponsavel';

export function TransferenciaPedido({
  pedido,
  voltar,
  reler,
  naoEncontrado,
  bloqueada,
  permitida,
  outraEscrita,
  ocupar,
}: {
  pedido: DetalheResponsavel;
  voltar: string;
  reler: () => Promise<unknown>;
  naoEncontrado: () => void;
  bloqueada: boolean;
  permitida: boolean;
  outraEscrita: boolean;
  ocupar: (executar: () => Promise<void>) => Promise<void>;
}) {
  const request = useApiRequest();
  const cache = useQueryClient();
  const navigate = useNavigate();
  const { key } = useLocation();
  const { contexto, actionsBlocked } = useContextoSessao();
  const [painel, setPainel] = useState<{ versao: number; entrada: string }>();
  const [aviso, setAviso] = useState<{ mensagem: string }>();
  const entradaAtual = useRef<string | undefined>(key);
  const descartarAoSair = useRef(false);
  const origem = useRef<HTMLButtonElement>(null);
  const avisoRef = useRef<HTMLDivElement>(null);
  const preferirAviso = useRef(false);
  const id = pedido.id;

  useLayoutEffect(() => {
    entradaAtual.current = key;
    return () => {
      entradaAtual.current = undefined;
      if (descartarAoSair.current) descartarPedido(cache, id);
    };
  }, [cache, id, key]);

  useLayoutEffect(() => {
    if (outraEscrita) setAviso(undefined);
  }, [outraEscrita]);

  useLayoutEffect(() => {
    if (aviso && !painel && focoLivre()) avisoRef.current?.focus();
  }, [aviso, painel]);

  async function gravar(
    versao: number,
    entrada: string,
    destino: { id: string; nome: string },
  ) {
    const queryKey = queryKeys.solicitacao(id);
    try {
      await transferirPedido(request, { id, versao, analistaId: destino.id });
      if (entradaAtual.current !== entrada) {
        void cache.resetQueries({ queryKey });
        return;
      }
      // O descarte acontece ao sair da página, depois de iniciar a navegação.
      descartarAoSair.current = true;
      void navigate(voltar, {
        replace: true,
        state: {
          avisoTransferencia: `Pedido #${id} transferido para ${destino.nome}.`,
        },
      });
    } catch (falha) {
      if (isCancellation(falha)) return;
      const erro = falha instanceof ApiError ? falha : undefined;
      const incerta = !erro || isUncertainWrite(erro);
      if (entradaAtual.current !== entrada) {
        if (incerta) {
          void cache.resetQueries({ queryKey });
          void cache.invalidateQueries({ queryKey: queryKeys.fila({}) });
        }
        return;
      }
      if (erro?.status === 404) {
        setPainel(undefined);
        naoEncontrado();
      } else if (erro?.status === 409) {
        anunciar(
          erro.codigo === 'ESTADO_INVALIDO'
            ? 'Esta ação não está mais disponível.'
            : 'O pedido mudou. Confira os dados atuais.',
        );
        await reler();
      } else if (incerta) {
        await reler();
        if (entradaAtual.current === entrada)
          anunciar(
            'Não foi possível confirmar a transferência. Confira o pedido atualizado.',
          );
      } else {
        throw erro;
      }
    }
  }

  function anunciar(mensagem: string) {
    preferirAviso.current = true;
    setAviso({ mensagem });
    setPainel(undefined);
  }

  const painelAtual = painel?.entrada === key ? painel : undefined;
  return (
    <>
      {permitida && (
        <Botao
          variant="secondary"
          ref={origem}
          disabled={actionsBlocked || bloqueada}
          onClick={() => {
            preferirAviso.current = false;
            setAviso(undefined);
            setPainel({ versao: pedido.versao, entrada: key });
          }}
        >
          Transferir
        </Botao>
      )}
      {aviso && (
        <div className="analise-aviso-transferencia">
          <Aviso variant="warning" ref={avisoRef}>
            {aviso.mensagem}
          </Aviso>
        </div>
      )}
      {painelAtual && (
        <PainelResponsavel
          modo="transferir"
          atorId={contexto.usuario?.id ?? ''}
          pedidoId={id}
          fechar={() => setPainel(undefined)}
          restaurarFoco={() => {
            if (entradaAtual.current !== painelAtual.entrada) return;
            if (preferirAviso.current && !focoLivre()) return;
            const controle = preferirAviso.current
              ? avisoRef.current
              : origem.current;
            (controle ?? document.getElementById('titulo-pedido'))?.focus();
          }}
          gravar={(destino) =>
            ocupar(() =>
              gravar(painelAtual.versao, painelAtual.entrada, destino),
            )
          }
        />
      )}
    </>
  );
}
