import { afterEach, expect, test, vi } from 'vitest';
import { apiExample } from '../../../../tests/msw/examples';
import { createApiRequest } from '../../../shared/api/request';
import { detalheSchema } from '../model/respostas';
import { escreverAnalise, type ComandoAnalise } from './analise';

const detalhe = detalheSchema.parse(apiExample('S03', 200, 'responsavel').body);
if (detalhe.visao !== 'RESPONSAVEL')
  throw new Error('Use a visão do analista.');
const pedido = { ...detalhe, risco: 'BAIXO' as const };
const request = createApiRequest({ getCsrfToken: () => 'csrf-ficticio' });
const aberto = {
  intervaloId: '45',
  iniciadoEm: '2026-12-17T12:00:00.000Z',
  encerradoEm: null,
};
const pausado = { ...aberto, encerradoEm: '2026-12-17T12:12:00.000Z' };
const retomado = {
  ...aberto,
  intervaloId: '46',
  iniciadoEm: '2026-12-17T12:42:00.000Z',
};
const inicio = {
  id: pedido.id,
  status: 'EM_ANALISE',
  versao: pedido.versao + 1,
  intervalo: aberto,
};
const risco = { id: pedido.id, versao: pedido.versao + 1, risco: 'MEDIO' };
const conferencia = {
  id: pedido.id,
  versao: pedido.versao + 1,
  conferencia: {
    versaoDocumentoId: '82',
    conferidaEm: pausado.encerradoEm,
    excedeLimite: true,
  },
  minutaExcedeLimite: null,
};
const conferir: ComandoAnalise = {
  tipo: 'conferir',
  versaoDocumentoId: '82',
  rendaComprovadaCentavos: 390_000,
};

afterEach(() => vi.unstubAllGlobals());

function responder(corpo: object, status = 200) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json(corpo, { status })),
  );
}

const casos: { nome: string; comando: ComandoAnalise; corpo: object }[] = [
  {
    nome: 'S07 de outro pedido',
    comando: { tipo: 'iniciar' },
    corpo: { ...inicio, id: '999' },
  },
  {
    nome: 'S07 com versão antiga',
    comando: { tipo: 'iniciar' },
    corpo: { ...inicio, versao: pedido.versao },
  },
  {
    nome: 'S07 com intervalo fechado',
    comando: { tipo: 'iniciar' },
    corpo: { ...inicio, intervalo: pausado },
  },
  {
    nome: 'S08 com id diferente',
    comando: { tipo: 'pausar', intervalo: aberto },
    corpo: {
      intervalo: { ...pausado, intervaloId: '999' },
      tempoAtivoMs: 720_000,
    },
  },
  {
    nome: 'S08 com início trocado',
    comando: { tipo: 'pausar', intervalo: aberto },
    corpo: {
      intervalo: { ...pausado, iniciadoEm: pausado.encerradoEm },
      tempoAtivoMs: 720_000,
    },
  },
  {
    nome: 'S08 com fim anterior ao início',
    comando: { tipo: 'pausar', intervalo: aberto },
    corpo: {
      intervalo: { ...pausado, encerradoEm: '2026-12-17T11:59:00.000Z' },
      tempoAtivoMs: 0,
    },
  },
  {
    nome: 'S09 com id reutilizado',
    comando: { tipo: 'retomar', intervalo: pausado },
    corpo: {
      intervalo: { ...retomado, intervaloId: pausado.intervaloId },
      tempoAtivoMs: 720_000,
    },
  },
  {
    nome: 'S09 com sobreposição',
    comando: { tipo: 'retomar', intervalo: pausado },
    corpo: {
      intervalo: { ...retomado, iniciadoEm: aberto.iniciadoEm },
      tempoAtivoMs: 720_000,
    },
  },
  {
    nome: 'S10 de outro pedido',
    comando: { tipo: 'classificar', risco: 'MEDIO' },
    corpo: { ...risco, id: '999' },
  },
  {
    nome: 'S10 com outro risco',
    comando: { tipo: 'classificar', risco: 'MEDIO' },
    corpo: { ...risco, risco: 'ALTO' },
  },
  {
    nome: 'S10 sem avançar a versão de risco diferente',
    comando: { tipo: 'classificar', risco: 'MEDIO' },
    corpo: { ...risco, versao: pedido.versao },
  },
  {
    nome: 'S10 avançando a versão do mesmo risco',
    comando: { tipo: 'classificar', risco: 'BAIXO' },
    corpo: { ...risco, risco: 'BAIXO' },
  },
  {
    nome: 'S11 de outro pedido',
    comando: conferir,
    corpo: { ...conferencia, id: '999' },
  },
  {
    nome: 'S11 com versão antiga',
    comando: conferir,
    corpo: { ...conferencia, versao: pedido.versao },
  },
  {
    nome: 'S11 com outro comprovante',
    comando: conferir,
    corpo: {
      ...conferencia,
      conferencia: { ...conferencia.conferencia, versaoDocumentoId: '83' },
    },
  },
  {
    nome: 'S11 sem resultado da minuta',
    comando: conferir,
    corpo: { ...conferencia, minutaExcedeLimite: undefined },
  },
];

test.each(casos)(
  'trata $nome como escrita sem confirmação',
  async ({ comando, corpo }) => {
    responder(corpo);
    await expect(
      escreverAnalise(request, pedido, comando, () => true),
    ).rejects.toMatchObject({ kind: 'invalid-response', status: 200 });
  },
);

test('aceita o mesmo risco com a versão preservada', async () => {
  responder({ ...risco, risco: pedido.risco, versao: pedido.versao });
  await expect(
    escreverAnalise(
      request,
      pedido,
      { tipo: 'classificar', risco: pedido.risco },
      () => true,
    ),
  ).resolves.toEqual({});
});

test('descarta os dados de renda extras em uma confirmação válida', async () => {
  responder({
    ...conferencia,
    conferencia: {
      ...conferencia.conferencia,
      rendaComprovadaCentavos: 390_000,
      justificativa: 'Dado fictício',
    },
  });
  const resposta = await escreverAnalise(request, pedido, conferir, () => true);
  expect(resposta).toEqual(conferencia);
});

test('trata um 201 com corpo válido como escrita sem confirmação', async () => {
  responder(inicio, 201);
  await expect(
    escreverAnalise(request, pedido, { tipo: 'iniciar' }, () => true),
  ).rejects.toMatchObject({ kind: 'invalid-response', status: 201 });
});
