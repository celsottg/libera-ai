import type { components } from '@libera-ai/api-client';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../../../shared/api/keys';
import { invalidResponse, type ApiRequest } from '../../../shared/api/request';
import { useApiRequest } from '../../../shared/api/use-api';
import { simulacaoCreditoSchema } from '../../../shared/lib/simulacao-credito';
import { catalogoSchema } from '../model/simulacao';

export function useCatalogoCredito() {
  const request = useApiRequest();
  return useQuery({
    queryKey: queryKeys.modalidades(),
    async queryFn({ signal }) {
      const dados: unknown = await request((api, opcoes) =>
        api.GET('/modalidades', { ...opcoes, signal }),
      );
      const resposta = catalogoSchema.safeParse(dados);
      if (!resposta.success) throw invalidResponse(200);
      return resposta.data;
    },
  });
}

export async function simular(
  request: ApiRequest,
  entrada: components['schemas']['SimularCreditoEntrada'],
  signal: AbortSignal,
) {
  const dados: unknown = await request((api, opcoes) =>
    api.POST('/simulacoes', { ...opcoes, body: entrada, signal }),
  );
  const resposta = simulacaoCreditoSchema.safeParse(dados);
  if (!resposta.success) throw invalidResponse(200);
  const simulacao = resposta.data;
  if (
    simulacao.modalidade !== entrada.modalidade ||
    simulacao.valorCentavos !== entrada.valorCentavos ||
    simulacao.parcelas !== entrada.parcelas
  )
    throw invalidResponse(200);
  return simulacao;
}
