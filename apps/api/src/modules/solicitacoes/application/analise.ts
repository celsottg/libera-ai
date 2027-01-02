import { idLocal } from '../domain/arquivo';
import type { StatusPedido } from '../domain/pedido';
import {
  instanteNaoAnterior,
  intervaloPublico,
  tempoAtivoMs,
  type IntervaloAnalise,
} from '../domain/tempo-analise';
import { campoInvalido, FalhaSolicitacoes } from './falha';

type Risco = 'BAIXO' | 'MEDIO' | 'ALTO';

interface Minuta {
  valorCentavos: number;
  taxaMensalBps: number;
  meses: number;
}

interface DadosRenda {
  rendaDeclaradaCentavos: number;
  maiorParcelaCentavos: number;
  minuta: Minuta | null;
}

interface Conferencia {
  versaoDocumentoId: string;
  rendaComprovadaCentavos: number;
  justificativa?: string;
}

interface CreditoDaAnalise {
  excedeLimite(maiorParcelaCentavos: number, rendaCentavos: number): boolean;
  avaliarMinuta(
    termos: Minuta,
    rendaCentavos: number,
  ): { excedeLimite: boolean };
}

export interface AnaliseBloqueada {
  pedido: {
    status: StatusPedido;
    responsavelId: string | null;
    versao: number;
  } | null;
  intervalos(): Promise<readonly IntervaloAnalise[]>;
  iniciar(
    autorId: string,
    versao: number,
    instante: Date,
  ): Promise<IntervaloAnalise>;
  encerrar(intervaloId: string, instante: Date): Promise<void>;
  abrir(autorId: string, instante: Date): Promise<IntervaloAnalise>;
  riscoAtual(): Promise<Risco | null>;
  classificar(risco: Risco, versao: number): Promise<void>;
  versaoAtualDoComprovante(versaoDocumentoId: string): Promise<string | null>;
  dadosRenda(): Promise<DadosRenda>;
  conferir(
    autorId: string,
    conferencia: Conferencia,
    versao: number,
    instante: number,
  ): Promise<Date>;
}

export interface RegistroAnalise {
  sobBloqueio<T>(
    id: string,
    executar: (analise: AnaliseBloqueada) => Promise<T>,
  ): Promise<T>;
}

export class Analise {
  constructor(
    private readonly registro: RegistroAnalise,
    private readonly agora: () => number,
    private readonly credito: CreditoDaAnalise,
  ) {}

  iniciar(autorId: string, id: string, entrada: unknown) {
    return this.comResponsavel(
      autorId,
      id,
      async ({ pedido, intervalos, iniciar }) => {
        const { versao } = validarCampos(entrada, { versao: lerVersao });
        exigirEstado(pedido.status, 'SOLICITADA');
        exigirVersao(pedido.versao, versao);
        if (
          (await intervalos()).some(({ encerradoEm }) => encerradoEm === null)
        )
          throw new FalhaSolicitacoes('ESTADO_INVALIDO');
        const novaVersao = versao + 1;
        const intervalo = await iniciar(
          autorId,
          novaVersao,
          new Date(this.agora()),
        );
        return {
          id,
          status: 'EM_ANALISE' as const,
          versao: novaVersao,
          intervalo: intervaloPublico(intervalo),
        };
      },
    );
  }

  pausar(autorId: string, id: string, entrada: unknown) {
    return this.comResponsavel(autorId, id, async (analise) => {
      const { ultimo, anteriores } = await lerIntervaloAtual(analise, entrada);
      const agora = this.agora();
      const encerradoEm =
        ultimo.encerradoEm ?? instanteNaoAnterior(agora, ultimo.iniciadoEm);
      if (!ultimo.encerradoEm)
        await analise.encerrar(ultimo.intervaloId, encerradoEm);
      const intervalo = { ...ultimo, encerradoEm };
      return {
        intervalo: intervaloPublico(intervalo),
        tempoAtivoMs: tempoAtivoMs([intervalo, ...anteriores], +encerradoEm),
      };
    });
  }

  retomar(autorId: string, id: string, entrada: unknown) {
    return this.comResponsavel(autorId, id, async (analise) => {
      const { ultimo, anteriores } = await lerIntervaloAtual(analise, entrada);
      if (!ultimo.encerradoEm) throw new FalhaSolicitacoes('ESTADO_INVALIDO');
      const agora = this.agora();
      const intervalo = await analise.abrir(
        autorId,
        instanteNaoAnterior(agora, ultimo.encerradoEm),
      );
      return {
        intervalo: intervaloPublico(intervalo),
        tempoAtivoMs: tempoAtivoMs(
          [intervalo, ultimo, ...anteriores],
          +intervalo.iniciadoEm,
        ),
      };
    });
  }

  classificarRisco(autorId: string, id: string, entrada: unknown) {
    return this.comResponsavel(autorId, id, async (analise) => {
      const { versao, risco } = validarCampos(entrada, {
        versao: lerVersao,
        risco: lerRisco,
      });
      exigirEstado(analise.pedido.status, 'EM_ANALISE');
      exigirVersao(analise.pedido.versao, versao);
      if ((await analise.riscoAtual()) === risco) return { id, versao, risco };
      const novaVersao = versao + 1;
      await analise.classificar(risco, novaVersao);
      return { id, versao: novaVersao, risco };
    });
  }

  conferirRenda(autorId: string, id: string, entrada: unknown) {
    return this.comResponsavel(autorId, id, async (analise) => {
      const { versao, ...conferencia } = validarCampos<
        { versao: number } & Conferencia
      >(
        entrada,
        {
          versao: lerVersao,
          versaoDocumentoId: lerId,
          rendaComprovadaCentavos: lerCentavos,
          justificativa: lerJustificativa,
        },
        ['justificativa'],
      );
      exigirEstado(analise.pedido.status, 'EM_ANALISE');
      exigirVersao(analise.pedido.versao, versao);
      const { versaoDocumentoId, rendaComprovadaCentavos, justificativa } =
        conferencia;
      const atual = await analise.versaoAtualDoComprovante(versaoDocumentoId);
      if (!atual) throw new FalhaSolicitacoes('EVIDENCIA_INVALIDA');
      if (atual !== versaoDocumentoId)
        throw new FalhaSolicitacoes('DOCUMENTO_SUPERADO');
      const { rendaDeclaradaCentavos, maiorParcelaCentavos, minuta } =
        await analise.dadosRenda();
      if (
        rendaComprovadaCentavos !== rendaDeclaradaCentavos &&
        justificativa === undefined
      )
        throw new FalhaSolicitacoes('JUSTIFICATIVA_OBRIGATORIA');
      const excedeLimite = this.credito.excedeLimite(
        maiorParcelaCentavos,
        rendaComprovadaCentavos,
      );
      const minutaExcedeLimite = minuta
        ? this.credito.avaliarMinuta(minuta, rendaComprovadaCentavos)
            .excedeLimite
        : null;
      const novaVersao = versao + 1;
      const conferidaEm = await analise.conferir(
        autorId,
        conferencia,
        novaVersao,
        this.agora(),
      );
      return {
        id,
        versao: novaVersao,
        conferencia: {
          versaoDocumentoId,
          conferidaEm: conferidaEm.toISOString(),
          excedeLimite,
        },
        minutaExcedeLimite,
      };
    });
  }

  private comResponsavel<T>(
    autorId: string,
    id: string,
    executar: (
      analise: AnaliseBloqueada & {
        pedido: NonNullable<AnaliseBloqueada['pedido']>;
      },
    ) => Promise<T>,
  ) {
    return this.registro.sobBloqueio(id, (analise) => {
      const { pedido } = analise;
      if (!pedido) throw new FalhaSolicitacoes('NAO_ENCONTRADO');
      if (pedido.responsavelId !== autorId)
        throw new FalhaSolicitacoes('ACESSO_NEGADO');
      return executar({ ...analise, pedido });
    });
  }
}

async function lerIntervaloAtual(
  analise: AnaliseBloqueada & {
    pedido: NonNullable<AnaliseBloqueada['pedido']>;
  },
  entrada: unknown,
) {
  const { intervaloId } = validarCampos(entrada, { intervaloId: lerId });
  exigirEstado(analise.pedido.status, 'EM_ANALISE');
  const [ultimo, ...anteriores] = await analise.intervalos();
  if (!ultimo || ultimo.intervaloId !== intervaloId)
    throw new FalhaSolicitacoes('INTERVALO_ALTERADO');
  return { ultimo, anteriores };
}

function lerId(valor: unknown) {
  return idLocal(valor) ? valor : undefined;
}

function exigirEstado(atual: StatusPedido, esperado: StatusPedido) {
  if (atual !== esperado) throw new FalhaSolicitacoes('ESTADO_INVALIDO');
}

function exigirVersao(atual: number, esperada: number) {
  if (atual !== esperada) throw new FalhaSolicitacoes('VERSAO_DESATUALIZADA');
}

function lerVersao(valor: unknown) {
  return typeof valor === 'number' && Number.isSafeInteger(valor) && valor >= 1
    ? valor
    : undefined;
}

function lerRisco(valor: unknown) {
  return valor === 'BAIXO' || valor === 'MEDIO' || valor === 'ALTO'
    ? valor
    : undefined;
}

function lerCentavos(valor: unknown) {
  return typeof valor === 'number' &&
    Number.isInteger(valor) &&
    valor >= 1 &&
    valor <= 100_000_000
    ? valor
    : undefined;
}

function lerJustificativa(valor: unknown) {
  if (typeof valor !== 'string') return;
  const texto = valor.replace(/\r\n?/g, '\n').normalize('NFC').trim();
  if (
    !/[^\s\u0085]/u.test(texto) ||
    texto.includes('\0') ||
    /[\uD800-\uDFFF]/u.test(texto) ||
    [...texto].length > 1000
  )
    return;
  return texto;
}

function validarCampos<T extends object>(
  entrada: unknown,
  regras: { [K in keyof T]: (valor: unknown) => T[K] | undefined },
  opcionais: readonly string[] = [],
): T {
  const corpo =
    entrada && typeof entrada === 'object' && !Array.isArray(entrada)
      ? (entrada as Record<string, unknown>)
      : {};
  const valores: Record<string, unknown> = {};
  const erros = [];
  for (const [campo, ler] of Object.entries<(valor: unknown) => unknown>(
    regras,
  )) {
    if (!Object.hasOwn(corpo, campo) && opcionais.includes(campo)) continue;
    const valor = ler(corpo[campo]);
    if (valor === undefined) erros.push(campoInvalido(campo));
    else valores[campo] = valor;
  }
  // Não devolve nomes arbitrários recebidos no corpo.
  if (Object.keys(corpo).some((campo) => !Object.hasOwn(regras, campo)))
    erros.push(campoInvalido('corpo'));
  if (erros.length) throw new FalhaSolicitacoes('CAMPO_INVALIDO', erros);
  return valores as T;
}
