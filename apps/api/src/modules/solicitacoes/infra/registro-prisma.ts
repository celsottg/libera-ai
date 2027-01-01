import type { PrismaClient } from '../../../generated/prisma/client';
import { codigoSeguro } from '../../../infra/diagnostico';
import type {
  EnvioSalvo,
  NovoPedido,
  RegistroPedidos,
} from '../application/portas';
import { bancoDisponivel } from './banco';

const selecaoEnvio = {
  id: true,
  enviadaEm: true,
  resumoEnvioInicial: true,
} as const;

function mapearEnvio(pedido: {
  id: bigint;
  enviadaEm: Date;
  resumoEnvioInicial: string;
}): EnvioSalvo {
  return {
    id: String(pedido.id),
    enviadaEm: pedido.enviadaEm,
    resumo: pedido.resumoEnvioInicial,
  };
}

export class RegistroPrisma implements RegistroPedidos {
  constructor(private readonly prisma: PrismaClient) {}

  async buscarEnvio(titularId: string, chaveEnvio: string) {
    const pedido = await bancoDisponivel(() =>
      this.prisma.solicitacao.findUnique({
        where: {
          clienteId_chaveEnvioInicial: {
            clienteId: BigInt(titularId),
            chaveEnvioInicial: chaveEnvio,
          },
        },
        select: selecaoEnvio,
      }),
    );
    return pedido && mapearEnvio(pedido);
  }

  async gravar(dados: NovoPedido) {
    const clienteId = BigInt(dados.titularId);
    const enviadaEm = new Date(dados.instante);
    try {
      const pedido = await this.prisma.$transaction(async (tx) => {
        const pedido = await tx.solicitacao.create({
          data: {
            clienteId,
            modalidadeVersaoId: BigInt(dados.modalidadeVersaoId),
            valorCentavos: dados.termos.valorCentavos,
            prazoMeses: dados.termos.parcelas,
            finalidade: dados.termos.finalidade,
            rendaDeclaradaCentavos: dados.rendaDeclaradaCentavos,
            maiorParcelaCentavos: dados.maiorParcelaCentavos,
            alertaInicial: dados.alertaInicial,
            chaveEnvioInicial: dados.chaveEnvio,
            resumoEnvioInicial: dados.resumo,
            enviadaEm,
          },
          select: selecaoEnvio,
        });
        const resultadoConfirmacao = {
          id: String(pedido.id),
          status: 'SOLICITADA',
          versao: 1,
          enviadaEm: enviadaEm.toISOString(),
        };
        for (const documento of dados.documentos) {
          const { id: documentoId } = await tx.documento.create({
            data: {
              solicitacaoId: pedido.id,
              categoria: documento.categoria,
              descricao:
                documento.categoria === 'IDENTIDADE' ? 'Identidade' : 'Renda',
            },
            select: { id: true },
          });
          const { id: versaoId } = await tx.versaoDocumento.create({
            data: {
              solicitacaoId: pedido.id,
              documentoId,
              titularId: clienteId,
              numero: 1,
              tipoDocumento: documento.tipo,
              confirmadaEm: enviadaEm,
              chaveIdempotencia: dados.chaveEnvio,
              resumoConteudo: documento.resumo,
              resultadoConfirmacao,
            },
            select: { id: true },
          });
          await tx.arquivo.createMany({
            data: documento.arquivos.map((arquivo, i) => ({
              solicitacaoId: pedido.id,
              versaoId,
              posicao: i + 1,
              objetoStorage: arquivo.objeto,
              nomeOriginal: arquivo.nomeOriginal,
              tipoMime: arquivo.tipoMime,
              tamanhoBytes: arquivo.tamanhoBytes,
              enviadoEm: new Date(arquivo.enviadoEm),
            })),
          });
        }
        await tx.eventoAuditoria.create({
          data: {
            solicitacaoId: pedido.id,
            autorId: clienteId,
            sequencia: 1,
            tipo: 'CRIACAO',
            novoStatus: 'SOLICITADA',
            ocorridoEm: enviadaEm,
            tipoAutor: 'USUARIO',
            perfilAutor: 'CLIENTE',
            versaoPedido: 1,
          },
          select: { id: true },
        });
        return pedido;
      });
      return { criado: true, envio: mapearEnvio(pedido) };
    } catch (erro) {
      if (conflitoDeIntencao(erro)) {
        const envio = await this.buscarEnvio(dados.titularId, dados.chaveEnvio);
        if (envio) return { criado: false, envio };
      }
      return bancoDisponivel<never>(() => {
        throw erro;
      });
    }
  }
}

function conflitoDeIntencao(erro: unknown) {
  if (
    codigoSeguro(erro) !== 'P2002' ||
    !erro ||
    typeof erro !== 'object' ||
    !('meta' in erro)
  )
    return false;
  const meta = erro.meta as
    | {
        target?: unknown;
        driverAdapterError?: {
          cause?: { constraint?: { fields?: unknown; index?: unknown } };
        };
      }
    | undefined;
  const constraint = meta?.driverAdapterError?.cause?.constraint;
  const campos = meta?.target ?? constraint?.fields;
  return (
    constraint?.index === 'solicitacao_cliente_id_chave_envio_inicial_key' ||
    campos === 'solicitacao_cliente_id_chave_envio_inicial_key' ||
    (Array.isArray(campos) &&
      campos.length === 2 &&
      ((campos[0] === 'cliente_id' && campos[1] === 'chave_envio_inicial') ||
        (campos[0] === 'clienteId' && campos[1] === 'chaveEnvioInicial')))
  );
}
