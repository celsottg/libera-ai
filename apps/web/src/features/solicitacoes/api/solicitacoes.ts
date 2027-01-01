import type { components } from '@libera-ai/api-client';
import { useQuery } from '@tanstack/react-query';
import { paraFormData } from '../../../shared/api/form-data';
import { queryKeys } from '../../../shared/api/keys';
import { invalidResponse, type ApiRequest } from '../../../shared/api/request';
import { useApiRequest } from '../../../shared/api/use-api';
import { tiposMime, type TipoMime } from '../model/pedido';
import {
  detalheSchema,
  listaSchema,
  reciboSchema,
  revelacaoSchema,
  temporarioSchema,
  type Campo,
  type DetalhePedido,
} from '../model/respostas';

export function useMinhasSolicitacoes(pagina: number) {
  const request = useApiRequest();
  const query = { pagina };
  return useQuery({
    queryKey: queryKeys.minhasSolicitacoes(query),
    async queryFn({ signal }) {
      const dados: unknown = await request((api, opcoes) =>
        api.GET('/minhas-solicitacoes', {
          ...opcoes,
          params: { query },
          signal,
        }),
      );
      const resposta = listaSchema.safeParse(dados);
      if (!resposta.success || resposta.data.pagina !== pagina)
        throw invalidResponse(200);
      return resposta.data;
    },
  });
}

export function useDetalhePedido(id: string, visao: DetalhePedido['visao']) {
  const request = useApiRequest();
  return useQuery({
    queryKey: queryKeys.solicitacao(id),
    async queryFn({ signal }) {
      const dados: unknown = await request((api, opcoes) =>
        api.GET('/solicitacoes/{id}', {
          ...opcoes,
          params: { path: { id } },
          signal,
        }),
      );
      const resposta = detalheSchema.safeParse(dados);
      if (
        !resposta.success ||
        resposta.data.id !== id ||
        resposta.data.visao !== visao
      )
        throw invalidResponse(200);
      return resposta.data;
    },
  });
}

export async function enviarArquivo(
  request: ApiRequest,
  body: components['schemas']['UploadInicial'],
  signal: AbortSignal,
) {
  const dados: unknown = await request((api, opcoes) =>
    api.POST('/arquivos-temporarios', {
      ...opcoes,
      body,
      bodySerializer: paraFormData,
      signal,
    }),
  );
  const resposta = temporarioSchema.safeParse(dados);
  if (
    !resposta.success ||
    resposta.data.tamanhoBytes !== body.arquivo.size ||
    resposta.data.tipoMime !== body.arquivo.type
  )
    throw invalidResponse(201);
  return resposta.data;
}

export async function registrarPedido(
  request: ApiRequest,
  body: components['schemas']['RegistrarSolicitacaoEntrada'],
  signal: AbortSignal,
) {
  const { dados, status } = await request(async (api, opcoes) => {
    const resposta = await api.POST('/solicitacoes', {
      ...opcoes,
      body,
      signal,
    });
    return {
      response: resposta.response,
      data: { dados: resposta.data, status: resposta.response.status },
    };
  });
  const resposta = reciboSchema.safeParse(dados);
  if (!resposta.success || (status !== 200 && status !== 201))
    throw invalidResponse(status);
  return resposta.data;
}

export async function revelarCampo(
  request: ApiRequest,
  id: string,
  campo: Campo,
  signal: AbortSignal,
) {
  const dados: unknown = await request((api, opcoes) =>
    api.POST('/solicitacoes/{id}/revelacoes', {
      ...opcoes,
      body: { campo },
      params: { path: { id } },
      signal,
    }),
  );
  const resposta = revelacaoSchema.safeParse(dados);
  if (!resposta.success || resposta.data.campo !== campo)
    throw invalidResponse(200);
  return resposta.data;
}

export async function baixarArquivo(
  request: ApiRequest,
  id: string,
  arquivoId: string,
  tipoEsperado: TipoMime,
  signal: AbortSignal,
) {
  const dados = await request((api, opcoes) =>
    api.GET('/solicitacoes/{id}/arquivos/{arquivoId}', {
      ...opcoes,
      params: { path: { id, arquivoId } },
      signal,
      parseAs: 'blob',
    }),
  );
  if (
    !(dados instanceof Blob) ||
    dados.type !== tipoEsperado ||
    !tiposMime.some((tipo) => tipo === dados.type) ||
    !dados.size
  )
    throw invalidResponse(200);
  return new Blob([dados], { type: tipoEsperado });
}
