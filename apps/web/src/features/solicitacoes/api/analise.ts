import type { components } from '@libera-ai/api-client';
import type { ZodType } from 'zod';
import { invalidResponse, type ApiRequest } from '../../../shared/api/request';
import {
  classificarRiscoSchema,
  conferirRendaSchema,
  inicioAnaliseSchema,
  pausaAnaliseSchema,
  retomadaAnaliseSchema,
  type DetalheResponsavel,
} from '../model/respostas';

type Intervalo = components['schemas']['Intervalo'];
type Nivel = components['schemas']['ClassificarRiscoEntrada']['risco'];

export type ComandoAnalise =
  | { tipo: 'iniciar' }
  | { tipo: 'pausar'; intervalo: Intervalo }
  | { tipo: 'retomar'; intervalo: Intervalo }
  | { tipo: 'classificar'; risco: Nivel }
  | ({ tipo: 'conferir' } & Omit<
      components['schemas']['ConferirRendaEntrada'],
      'versao'
    >);

interface ResultadoAnalise {
  relogio?: DetalheResponsavel['relogio'];
  conferencia?: NonNullable<DetalheResponsavel['conferencia']>;
}

export function escreverAnalise(
  request: ApiRequest,
  { id, versao, risco: riscoAnterior }: DetalheResponsavel,
  comando: ComandoAnalise,
  avisoCsrfAtivo: () => boolean,
): Promise<ResultadoAnalise> {
  const params = { path: { id } };
  return request<ResultadoAnalise>(
    async (api, opcoes) => {
      switch (comando.tipo) {
        case 'iniciar': {
          const resultado = await api.POST(
            '/solicitacoes/{id}/analise/inicio',
            {
              ...opcoes,
              params,
              body: { versao },
            },
          );
          validar(
            resultado,
            inicioAnaliseSchema,
            (dados) => dados.id === id && dados.versao === versao + 1,
          );
          return { response: resultado.response, data: {} };
        }
        case 'pausar': {
          const { intervaloId, iniciadoEm } = comando.intervalo;
          const resultado = await api.POST(
            '/solicitacoes/{id}/analise/pausas',
            {
              ...opcoes,
              params,
              body: { intervaloId },
            },
          );
          const { intervalo, tempoAtivoMs } = validar(
            resultado,
            pausaAnaliseSchema,
            (dados) =>
              dados.intervalo.intervaloId === intervaloId &&
              Date.parse(dados.intervalo.iniciadoEm) ===
                Date.parse(iniciadoEm) &&
              Date.parse(dados.intervalo.encerradoEm) >= Date.parse(iniciadoEm),
          ).data;
          return {
            response: resultado.response,
            data: { relogio: { ultimoIntervalo: intervalo, tempoAtivoMs } },
          };
        }
        case 'retomar': {
          const { intervaloId, encerradoEm } = comando.intervalo;
          const resultado = await api.POST(
            '/solicitacoes/{id}/analise/retomadas',
            {
              ...opcoes,
              params,
              body: { intervaloId },
            },
          );
          const { intervalo, tempoAtivoMs } = validar(
            resultado,
            retomadaAnaliseSchema,
            (dados) =>
              dados.intervalo.intervaloId !== intervaloId &&
              encerradoEm !== null &&
              Date.parse(dados.intervalo.iniciadoEm) >= Date.parse(encerradoEm),
          ).data;
          return {
            response: resultado.response,
            data: { relogio: { ultimoIntervalo: intervalo, tempoAtivoMs } },
          };
        }
        case 'classificar': {
          const { risco } = comando;
          const resultado = await api.PUT('/solicitacoes/{id}/risco', {
            ...opcoes,
            params,
            body: { versao, risco },
          });
          validar(
            resultado,
            classificarRiscoSchema,
            (dados) =>
              dados.id === id &&
              dados.risco === risco &&
              dados.versao === versao + Number(risco !== riscoAnterior),
          );
          return { response: resultado.response, data: {} };
        }
        case 'conferir': {
          const { versaoDocumentoId, rendaComprovadaCentavos, justificativa } =
            comando;
          const resultado = await api.POST(
            '/solicitacoes/{id}/conferencias-renda',
            {
              ...opcoes,
              params,
              body: {
                versao,
                versaoDocumentoId,
                rendaComprovadaCentavos,
                ...(justificativa === undefined ? {} : { justificativa }),
              },
            },
          );
          return validar(
            resultado,
            conferirRendaSchema,
            (dados) =>
              dados.id === id &&
              dados.versao === versao + 1 &&
              dados.conferencia.versaoDocumentoId === versaoDocumentoId,
          );
        }
      }
    },
    { avisoCsrfAtivo },
  );
}

function validar<T>(
  resultado: { response: Response; data?: unknown },
  schema: ZodType<T>,
  dadosCorrespondem: (dados: T) => boolean,
) {
  const resposta = schema.safeParse(resultado.data);
  if (
    resultado.response.status !== 200 ||
    !resposta.success ||
    !dadosCorrespondem(resposta.data)
  )
    throw invalidResponse(resultado.response.status);
  return { response: resultado.response, data: resposta.data };
}
