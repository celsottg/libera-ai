import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../../shared/api/keys';
import { invalidResponse, type ApiRequest } from '../../../shared/api/request';
import { useApiRequest } from '../../../shared/api/use-api';
import type { FiltrosFila } from '../model/fila';
import {
  analistasAtivosSchema,
  atribuicaoSchema,
  filaSchema,
  transferenciaSchema,
} from '../model/respostas';

export function useFila(filtros: FiltrosFila) {
  const request = useApiRequest();
  return useQuery({
    queryKey: queryKeys.fila(filtros),
    async queryFn({ signal }) {
      return request(async (api, opcoes) => {
        const resultado = await api.GET('/solicitacoes', {
          ...opcoes,
          params: { query: filtros },
          signal,
        });
        const resposta = filaSchema.safeParse(resultado.data);
        if (
          resultado.response.status !== 200 ||
          !resposta.success ||
          resposta.data.pagina !== filtros.pagina
        )
          throw invalidResponse(resultado.response.status);
        return { ...resultado, data: resposta.data };
      });
    },
  });
}

export function useAnalistasAtivos() {
  const request = useApiRequest();
  return useQuery({
    queryKey: queryKeys.analistasAtivos(),
    refetchOnMount: 'always',
    async queryFn({ signal }) {
      return request(async (api, opcoes) => {
        const resultado = await api.GET('/analistas/ativos', {
          ...opcoes,
          signal,
        });
        const resposta = analistasAtivosSchema.safeParse(resultado.data);
        if (resultado.response.status !== 200 || !resposta.success)
          throw invalidResponse(resultado.response.status);
        return { ...resultado, data: resposta.data.itens };
      });
    },
  });
}

type MudancaResponsavel = { id: string; versao: number; analistaId: string };
const reler = [queryKeys.fila({})];

export function atribuirPedido(
  request: ApiRequest,
  { id, versao, analistaId }: MudancaResponsavel,
) {
  return request(
    async (api, opcoes) => {
      const resultado = await api.POST('/solicitacoes/{id}/atribuicoes', {
        ...opcoes,
        params: { path: { id } },
        body: { versao, analistaId },
      });
      const resposta = atribuicaoSchema.safeParse(resultado.data);
      if (
        resultado.response.status !== 200 ||
        !resposta.success ||
        resposta.data.id !== id ||
        resposta.data.versao !== versao + 1 ||
        resposta.data.responsavel.id !== analistaId
      )
        throw invalidResponse(resultado.response.status);
      return { ...resultado, data: resposta.data };
    },
    { reler },
  );
}

export function transferirPedido(
  request: ApiRequest,
  { id, versao, analistaId }: MudancaResponsavel,
) {
  return request(
    async (api, opcoes) => {
      const resultado = await api.POST('/solicitacoes/{id}/transferencias', {
        ...opcoes,
        params: { path: { id } },
        body: { versao, analistaId },
      });
      const resposta = transferenciaSchema.safeParse(resultado.data);
      if (
        resultado.response.status !== 200 ||
        !resposta.success ||
        resposta.data.id !== id ||
        resposta.data.versao !== versao + 1
      )
        throw invalidResponse(resultado.response.status);
      return { ...resultado, data: resposta.data };
    },
    { reler },
  );
}
