import { Analise, type RegistroAnalise } from './application/analise';
import { AnalisePrisma } from './infra/analise-prisma';
import { createHash, randomUUID } from 'node:crypto';
import type { Relogio } from '../../application/relogio';
import type { PrismaClient } from '../../generated/prisma/client';
import {
  avaliarCondicoesCredito,
  excedeComprometimento,
  modalidades,
  validarTermosDoEnvio,
  type ConferirCondicoesDoEnvio,
} from '../credito/publico';
import { AcessosPedido, type RegistroAcessos } from './application/acessos';
import {
  Acompanhamento,
  type ConsultasPedido,
} from './application/acompanhamento';
import {
  EnviarArquivo,
  type DestinoPendente,
} from './application/enviar-arquivo';
import { FalhaSolicitacoes } from './application/falha';
import { ConsultarFila, type LeituraFila } from './application/fila';
import { intervaloLimpezaMs, LimpezaTemporarios } from './application/limpeza';
import type {
  RegistroPedidos,
  StorageComprovantes,
} from './application/portas';
import { RegistroSolicitacao } from './application/registro';
import {
  Responsabilidade,
  type RegistroResponsabilidade,
} from './application/responsabilidade';
import { AcessosPrisma } from './infra/acessos-prisma';
import { ConsultasPrisma } from './infra/consultas-prisma';
import { ReferenciasCifradas } from './infra/referencias';
import { RegistroPrisma } from './infra/registro-prisma';
import { ResponsabilidadePrisma } from './infra/responsabilidade-prisma';
import { StorageSupabase } from './infra/storage';

export interface ConfiguracaoSolicitacoes {
  segredoIdentidade: string;
  supabaseUrl?: string;
  supabaseServiceRoleKey?: string;
  referenciaArquivoValidadeMs?: number;
}

export interface OpcoesSolicitacoes {
  storage?: StorageComprovantes;
  registro?: RegistroPedidos;
  consultas?: ConsultasPedido & DestinoPendente;
  acessos?: RegistroAcessos;
  responsabilidade?: RegistroResponsabilidade;
  analise?: RegistroAnalise;
  fila?: LeituraFila;
  agendarLimpeza?: boolean;
}

export function comporSolicitacoes(
  configuracao: ConfiguracaoSolicitacoes,
  prisma: PrismaClient | undefined,
  relogio: Relogio,
  conferirCondicoesDoEnvio: ConferirCondicoesDoEnvio,
  opcoes: OpcoesSolicitacoes = {},
) {
  const validadeMs = configuracao.referenciaArquivoValidadeMs ?? 30 * 60 * 1000;
  if (
    !Number.isSafeInteger(validadeMs) ||
    validadeMs < 1 ||
    validadeMs > 2_147_483_647
  )
    throw new Error(
      'Configure API_REFERENCIA_ARQUIVO_VALIDADE_MS com um inteiro positivo de até 2147483647.',
    );
  const agora = () => relogio.agora();
  const consultasPrisma = prisma && new ConsultasPrisma(prisma);
  const consultas = opcoes.consultas ??
    consultasPrisma ?? {
      listar: indisponivel,
      detalhe: indisponivel,
      detalheResponsavel: indisponivel,
      destinoPendente: indisponivel,
    };
  const acessos =
    opcoes.acessos ??
    (prisma
      ? new AcessosPrisma(prisma)
      : {
          revelar: indisponivel,
          autorizarArquivo: indisponivel,
        });
  const registro =
    opcoes.registro ??
    (prisma
      ? new RegistroPrisma(prisma)
      : {
          buscarEnvio: indisponivel,
          gravar: indisponivel,
        });
  const responsabilidade =
    opcoes.responsabilidade ??
    (prisma
      ? new ResponsabilidadePrisma(prisma)
      : { sobBloqueio: indisponivel });
  const storage =
    opcoes.storage ??
    (configuracao.supabaseUrl && configuracao.supabaseServiceRoleKey
      ? new StorageSupabase(
          configuracao.supabaseUrl,
          configuracao.supabaseServiceRoleKey,
        )
      : semStorage);
  const referencias = new ReferenciasCifradas(configuracao.segredoIdentidade);
  const confirmacoes = new Map<string, number>();
  const limpeza = new LimpezaTemporarios(
    storage,
    consultas instanceof ConsultasPrisma
      ? (objetos) => consultas.vinculados(objetos)
      : indisponivel,
    (objeto) => confirmacoes.has(objeto),
    agora,
    validadeMs,
    () => console.warn('Falha na limpeza de arquivos temporários.'),
  );

  let timer: NodeJS.Timeout | undefined;
  const agendar =
    opcoes.agendarLimpeza ?? (!!prisma && storage instanceof StorageSupabase);
  return {
    envio: new EnviarArquivo(
      consultas,
      storage,
      referencias,
      agora,
      validadeMs,
      () => 'envios/' + randomUUID(),
      sha256,
    ),
    registro: new RegistroSolicitacao(
      registro,
      referencias,
      storage,
      {
        validar: validarTermosDoEnvio,
        async conferir(termos, instante) {
          const resultado = await conferirCondicoesDoEnvio(
            { ...termos },
            instante,
          );
          if (resultado.tipo === 'reconfirmar') return resultado;
          return {
            tipo: 'confirmada',
            modalidadeVersaoId: resultado.modalidadeVersaoId,
            maiorParcelaCentavos: resultado.simulacao.maiorParcelaCentavos,
          };
        },
        excedeLimite: excedeComprometimento,
      },
      sha256,
      agora,
      async (arquivos, executar) => {
        for (const { objeto } of arquivos)
          confirmacoes.set(objeto, (confirmacoes.get(objeto) ?? 0) + 1);
        try {
          return await executar();
        } finally {
          for (const { objeto } of arquivos) {
            const total = confirmacoes.get(objeto)!;
            if (total === 1) confirmacoes.delete(objeto);
            else confirmacoes.set(objeto, total - 1);
          }
        }
      },
    ),
    acompanhamento: new Acompanhamento(consultas, agora, excedeComprometimento),
    fila: new ConsultarFila(
      opcoes.fila ?? consultasPrisma ?? { lerFila: indisponivel },
      modalidades,
    ),
    acessos: new AcessosPedido(acessos, storage, agora),
    responsabilidade: new Responsabilidade(responsabilidade, agora),
    analise: new Analise(
      opcoes.analise ??
        (prisma ? new AnalisePrisma(prisma) : { sobBloqueio: indisponivel }),
      agora,
      {
        excedeLimite: excedeComprometimento,
        avaliarMinuta: avaliarCondicoesCredito,
      },
    ),
    limpeza,
    cicloLimpeza: {
      onApplicationBootstrap() {
        if (!agendar) return;
        void limpeza.executar();
        timer = setInterval(() => void limpeza.executar(), intervaloLimpezaMs);
        timer.unref();
      },
      onModuleDestroy() {
        clearInterval(timer);
        return limpeza.encerrar();
      },
    },
  };
}

function sha256(dados: string | Uint8Array) {
  return createHash('sha256').update(dados).digest('hex');
}

async function indisponivel(): Promise<never> {
  throw new FalhaSolicitacoes('SERVICO_INDISPONIVEL');
}

const semStorage: StorageComprovantes = {
  guardar: indisponivel,
  tamanho: indisponivel,
  ler: indisponivel,
  remover: indisponivel,
  async *listar() {
    yield await indisponivel();
  },
};
