import { pedidoEncerrado, type StatusPedido } from '../domain/pedido';
import { campoInvalido, FalhaSolicitacoes } from './falha';

export interface AnalistaDaEquipe {
  id: string;
  nome: string;
}

interface Atribuicao {
  autorId: string;
  origemId: string | null;
  destinoId: string;
  versao: number;
  instante: number;
}

export interface PedidoBloqueado {
  pedido: {
    status: StatusPedido;
    responsavelId: string | null;
    versao: number;
  } | null;
  analistaAtivo(id: string): Promise<AnalistaDaEquipe | null>;
  gravar(atribuicao: Atribuicao): Promise<void>;
  fecharIntervalo(instante: number): Promise<void>;
}

export interface RegistroResponsabilidade {
  sobBloqueio<T>(
    id: string,
    executar: (pedido: PedidoBloqueado) => Promise<T>,
  ): Promise<T>;
}

export class Responsabilidade {
  constructor(
    private readonly registro: RegistroResponsabilidade,
    private readonly agora: () => number,
  ) {}

  atribuir(autorId: string, id: string, entrada: unknown) {
    return this.registro.sobBloqueio(
      id,
      async ({ pedido, analistaAtivo, gravar }) => {
        if (!pedido) throw new FalhaSolicitacoes('NAO_ENCONTRADO');
        const { versao, analistaId } = validarEntrada(entrada);
        if (pedido.status !== 'SOLICITADA')
          throw new FalhaSolicitacoes('ESTADO_INVALIDO');
        if (pedido.responsavelId !== null)
          throw new FalhaSolicitacoes('RESPONSAVEL_DEFINIDO');
        if (versao !== pedido.versao)
          throw new FalhaSolicitacoes('VERSAO_DESATUALIZADA');
        const responsavel = await analistaAtivo(analistaId);
        if (!responsavel) throw new FalhaSolicitacoes('DESTINO_INATIVO');
        const novaVersao = versao + 1;
        await gravar({
          autorId,
          origemId: null,
          destinoId: responsavel.id,
          versao: novaVersao,
          instante: this.agora(),
        });
        return { id, versao: novaVersao, status: pedido.status, responsavel };
      },
    );
  }

  transferir(autorId: string, id: string, entrada: unknown) {
    return this.registro.sobBloqueio(
      id,
      async ({ pedido, analistaAtivo, gravar, fecharIntervalo }) => {
        if (!pedido) throw new FalhaSolicitacoes('NAO_ENCONTRADO');
        if (pedido.responsavelId !== autorId)
          throw new FalhaSolicitacoes('ACESSO_NEGADO');
        const { versao, analistaId } = validarEntrada(entrada, autorId);
        if (pedidoEncerrado(pedido.status))
          throw new FalhaSolicitacoes('ESTADO_INVALIDO');
        if (versao !== pedido.versao)
          throw new FalhaSolicitacoes('VERSAO_DESATUALIZADA');
        const destino = await analistaAtivo(analistaId);
        if (!destino) throw new FalhaSolicitacoes('DESTINO_INATIVO');
        const instante = this.agora();
        const novaVersao = versao + 1;
        await fecharIntervalo(instante);
        await gravar({
          autorId,
          origemId: autorId,
          destinoId: destino.id,
          versao: novaVersao,
          instante,
        });
        return { id, versao: novaVersao, transferida: true as const };
      },
    );
  }
}

function validarEntrada(entrada: unknown, origemId?: string) {
  const corpo =
    entrada && typeof entrada === 'object' && !Array.isArray(entrada)
      ? (entrada as Record<string, unknown>)
      : {};
  const { versao, analistaId } = corpo;
  const versaoValida =
    typeof versao === 'number' && Number.isInteger(versao) && versao >= 1;
  const destinoValido =
    typeof analistaId === 'string' &&
    /^[1-9][0-9]{0,17}$/.test(analistaId) &&
    analistaId !== origemId;
  const extras = Object.keys(corpo).some(
    (campo) => campo !== 'versao' && campo !== 'analistaId',
  );
  if (!versaoValida || !destinoValido || extras)
    throw new FalhaSolicitacoes('CAMPO_INVALIDO', [
      ...(!versaoValida ? [campoInvalido('versao')] : []),
      ...(!destinoValido ? [campoInvalido('analistaId')] : []),
      ...(extras ? [campoInvalido('corpo')] : []),
    ]);
  return { versao, analistaId };
}
