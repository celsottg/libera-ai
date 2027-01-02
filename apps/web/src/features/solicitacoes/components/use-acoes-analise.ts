import { useQueryClient } from '@tanstack/react-query';
import { useLayoutEffect, useRef, useState } from 'react';
import {
  ApiError,
  GENERIC_ERROR,
  isCancellation,
  isUncertainWrite,
} from '../../../shared/api/error';
import { queryKeys } from '../../../shared/api/keys';
import { descartarPedido } from '../../../shared/api/query-client';
import { useApiRequest } from '../../../shared/api/use-api';
import { useContextoSessao } from '../../../shared/sessao/sessao-context';
import { escreverAnalise, type ComandoAnalise } from '../api/analise';
import type { DetalhePedido, DetalheResponsavel } from '../model/respostas';

type CartaoAnalise = 'tempo' | 'risco' | 'renda' | 'transferir';
type CampoAnalise =
  'risco' | 'versaoDocumentoId' | 'rendaComprovadaCentavos' | 'justificativa';
export type RetornoAnalise = {
  cartao: CartaoAnalise;
  mensagem?: string;
  variante?: 'warning' | 'error' | 'success';
  codigo?: string;
  campos?: Partial<Record<CampoAnalise, string>>;
  focoNoBotao?: boolean;
};

const mensagens = {
  VERSAO_DESATUALIZADA: 'O pedido mudou. Confira os dados atuais.',
  ESTADO_INVALIDO: 'Esta ação não está mais disponível.',
  INTERVALO_ALTERADO: 'A contagem mudou. Confira o tempo atual.',
  DOCUMENTO_SUPERADO:
    'O comprovante mudou. Confira a versão atual antes de registrar.',
  EVIDENCIA_INVALIDA: 'Selecione o comprovante de novo antes de registrar.',
} as const;

export const comprovanteMudou = mensagens.DOCUMENTO_SUPERADO;

export function useAcoesAnalise(
  pedido: DetalheResponsavel,
  consultaFalhou: boolean,
  naoEncontrado: () => void,
  reler: () => Promise<boolean>,
) {
  const cache = useQueryClient();
  const request = useApiRequest();
  const { actionsBlocked } = useContextoSessao();
  const montado = useRef(false);
  const escrevendo = useRef(false);
  const [emCurso, setEmCurso] = useState<CartaoAnalise>();
  const [enviando, setEnviando] = useState<ComandoAnalise['tipo']>();
  const [retorno, setRetorno] = useState<RetornoAnalise>();
  const [revisaoRenda, setRevisaoRenda] = useState(0);
  const [conferenciaParaFoco, setConferenciaParaFoco] =
    useState<NonNullable<DetalheResponsavel['conferencia']>>();
  const queryKey = queryKeys.solicitacao(pedido.id);
  const bloqueada = consultaFalhou || actionsBlocked || emCurso !== undefined;

  useLayoutEffect(() => {
    montado.current = true;
    return () => {
      montado.current = false;
    };
  }, []);

  async function ocupar(cartao: CartaoAnalise, executar: () => Promise<void>) {
    if (escrevendo.current || bloqueada || !montado.current) return;
    escrevendo.current = true;
    setEmCurso(cartao);
    setRetorno(undefined);
    setConferenciaParaFoco(undefined);
    try {
      await executar();
    } finally {
      escrevendo.current = false;
      if (montado.current) setEmCurso(undefined);
    }
  }

  function anunciar(aviso: RetornoAnalise) {
    if (montado.current) setRetorno(aviso);
  }

  function limparRevelacao() {
    if (montado.current) setRevisaoRenda((revisao) => revisao + 1);
  }

  async function executar(
    cartao: Exclude<CartaoAnalise, 'transferir'>,
    comando: ComandoAnalise,
    aoConfirmar?: () => void,
  ) {
    return ocupar(cartao, async () => {
      setEnviando(comando.tipo);
      try {
        const resultado = await escreverAnalise(
          request,
          pedido,
          comando,
          () => montado.current,
        ).finally(() => {
          if (montado.current) setEnviando(undefined);
        });
        if (comando.tipo === 'conferir') {
          if (montado.current) aoConfirmar?.();
          limparRevelacao();
        }

        if (
          resultado.relogio &&
          (comando.tipo === 'pausar' || comando.tipo === 'retomar')
        ) {
          void cache.cancelQueries({ queryKey, exact: true });
          const atual = cache.getQueryData<DetalhePedido>(queryKey);
          if (
            atual?.visao === 'RESPONSAVEL' &&
            atual.status === 'EM_ANALISE' &&
            atual.relogio.ultimoIntervalo?.intervaloId ===
              comando.intervalo.intervaloId
          )
            cache.setQueryData<DetalhePedido>(queryKey, {
              ...atual,
              relogio: resultado.relogio,
            });
        }

        const [releu] = await Promise.all([
          reler(),
          comando.tipo === 'iniciar' || comando.tipo === 'classificar'
            ? cache.invalidateQueries({ queryKey: queryKeys.fila({}) })
            : undefined,
        ]);
        if (!releu || !montado.current) return;
        if (resultado.conferencia) {
          const atual = cache.getQueryData<DetalhePedido>(queryKey);
          if (atual?.visao === 'RESPONSAVEL')
            setConferenciaParaFoco(atual.conferencia ?? undefined);
        } else if (comando.tipo === 'classificar') {
          aoConfirmar?.();
          anunciar({ cartao, mensagem: 'Risco salvo.', variante: 'success' });
        } else {
          anunciar({ cartao, focoNoBotao: true });
        }
      } catch (falha) {
        if (isCancellation(falha)) return;
        const erro = falha instanceof ApiError ? falha : undefined;
        if (!erro || isUncertainWrite(erro)) {
          if (comando.tipo === 'conferir') limparRevelacao();
          await reler();
          anunciar({
            cartao,
            mensagem:
              'Não foi possível confirmar a ação. Confira o pedido atualizado.',
            codigo: 'SEM_CONFIRMACAO',
          });
          return;
        }
        if (erro.status === 404) {
          if (montado.current) {
            descartarPedido(cache, pedido.id);
            naoEncontrado();
          } else {
            await reler();
          }
          return;
        }
        if (erro.reaction === 'csrf') {
          anunciar({ cartao, focoNoBotao: true });
          return;
        }
        if (erro.status === 401 || erro.status === 403) return;

        const codigo = erro.codigo ?? '';
        if (erro.status === 409 || codigo === 'EVIDENCIA_INVALIDA') {
          await reler();
          const mensagem =
            mensagens[codigo as keyof typeof mensagens] ?? GENERIC_ERROR;
          anunciar({ cartao, codigo, mensagem });
          return;
        }
        if (codigo === 'JUSTIFICATIVA_OBRIGATORIA') {
          anunciar({
            cartao,
            campos: {
              justificativa: 'Informe a justificativa da divergência.',
            },
          });
          return;
        }
        if (codigo === 'CAMPO_INVALIDO') {
          anunciar({ cartao, ...errosDeCampos(cartao, erro) });
          return;
        }
        anunciar({ cartao, mensagem: GENERIC_ERROR, variante: 'error' });
      }
    });
  }

  return {
    bloqueada,
    conferenciaParaFoco,
    emCurso,
    enviando,
    executar,
    ocupar,
    retorno,
    revisaoRenda,
  };
}

function errosDeCampos(cartao: CartaoAnalise, erro: ApiError) {
  const campos: RetornoAnalise['campos'] = {};
  for (const { campo } of erro.erros) {
    if (campo === 'risco' && cartao === 'risco')
      campos.risco = 'Selecione um nível de risco.';
    if (
      cartao === 'renda' &&
      (campo === 'versaoDocumentoId' ||
        campo === 'rendaComprovadaCentavos' ||
        campo === 'justificativa')
    )
      campos[campo] = 'Verifique o valor informado.';
  }
  return Object.keys(campos).length
    ? { campos }
    : { mensagem: 'Revise os dados informados.' };
}
