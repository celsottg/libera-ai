import { useLayoutEffect, useRef, useState } from 'react';
import {
  ApiError,
  GENERIC_ERROR,
  isCancellation,
} from '../../../shared/api/error';
import { useContextoSessao } from '../../../shared/sessao/sessao-context';
import { Aviso } from '../../../shared/ui/Aviso';
import { Botao } from '../../../shared/ui/Botao';
import { Carregando } from '../../../shared/ui/Carregando';
import { PainelAcao } from '../../../shared/ui/PainelAcao';
import { Selecao } from '../../../shared/ui/Selecao';
import { useAnalistasAtivos } from '../api/equipe';

type Analista = { id: string; nome: string };

export function PainelResponsavel({
  modo,
  pedidoId,
  atorId,
  fechar,
  restaurarFoco,
  gravar,
}: {
  modo: 'atribuir' | 'transferir';
  pedidoId: string;
  atorId: string;
  fechar: () => void;
  restaurarFoco: () => void;
  gravar: (analista: Analista) => Promise<void>;
}) {
  const lista = useAnalistasAtivos();
  const { actionsBlocked } = useContextoSessao();
  const [escolha, setEscolha] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [aviso, setAviso] = useState<{ mensagem: string }>();
  const escrevendo = useRef(false);
  const avisoRef = useRef<HTMLDivElement>(null);
  const transferir = modo === 'transferir';
  const titulo = transferir ? 'Transferir' : 'Atribuir';
  const nomes = new Map<string, number>();
  for (const { nome } of lista.data ?? [])
    nomes.set(nome, (nomes.get(nome) ?? 0) + 1);
  const destinos = (lista.data ?? []).filter(
    ({ id }) => !transferir || id !== atorId,
  );
  const destino = destinos.find(({ id }) => id === escolha);
  const carregando = lista.isFetching || lista.isPending;
  const disponivel = !carregando && !lista.isError && destinos.length > 0;

  useLayoutEffect(() => {
    if (!carregando && !lista.isError && escolha && !destino) setEscolha('');
  }, [carregando, escolha, destino, lista.isError]);

  useLayoutEffect(() => {
    if (aviso && !ocupado) avisoRef.current?.focus();
  }, [aviso, ocupado]);

  async function confirmar() {
    if (escrevendo.current || !destino || !disponivel || actionsBlocked) return;
    escrevendo.current = true;
    setOcupado(true);
    setAviso(undefined);
    try {
      await gravar(destino);
    } catch (erro) {
      if (isCancellation(erro)) return;
      if (erro instanceof ApiError && erro.codigo === 'DESTINO_INATIVO') {
        setEscolha('');
        setAviso({ mensagem: 'Selecione outro analista ativo.' });
        void lista.refetch();
      } else if (erro instanceof ApiError && erro.reaction === 'csrf') {
        setAviso({ mensagem: 'Por segurança, refaça a ação.' });
      } else {
        const mensagem =
          erro instanceof ApiError && erro.reaction !== 'unavailable'
            ? erro.mensagem
            : GENERIC_ERROR;
        setAviso({ mensagem });
      }
    } finally {
      escrevendo.current = false;
      setOcupado(false);
    }
  }

  return (
    <PainelAcao
      titulo={`${titulo} o pedido #${pedidoId}`}
      descricao={
        transferir
          ? 'A outra pessoa passará a ter acesso ao pedido. Se a contagem estiver ativa, ela será encerrada.'
          : 'Escolha quem será responsável pelo pedido. A atribuição mantém a análise parada.'
      }
      ocupado={ocupado}
      fechar={fechar}
      restaurarFoco={restaurarFoco}
    >
      {aviso && (
        <Aviso variant="error" ref={avisoRef}>
          {aviso.mensagem}
        </Aviso>
      )}
      {carregando && <Carregando />}
      {!carregando && lista.isError && (
        <Aviso variant="error">
          <p>Não foi possível consultar os analistas ativos.</p>
          <Botao
            variant="text"
            disabled={ocupado}
            onClick={() => void lista.refetch()}
          >
            Tentar de novo
          </Botao>
        </Aviso>
      )}
      {!carregando && !lista.isError && destinos.length === 0 && (
        <p>
          {transferir
            ? 'Nenhum outro analista ativo pode receber este pedido.'
            : 'Não há analista ativo disponível.'}
        </p>
      )}
      <form
        onSubmit={(evento) => {
          evento.preventDefault();
          void confirmar();
        }}
      >
        {disponivel && (
          <Selecao
            label="Analista"
            value={destino?.id ?? ''}
            required
            disabled={ocupado}
            onChange={(evento) => setEscolha(evento.currentTarget.value)}
            opcoes={destinos.map(({ id, nome }) => ({
              value: id,
              label:
                nome +
                ((nomes.get(nome) ?? 0) > 1 ? ` (${id})` : '') +
                (id === atorId ? ' (você)' : ''),
            }))}
          />
        )}
        <div className="painel-acao-botoes">
          <Botao variant="text" disabled={ocupado} onClick={fechar}>
            Cancelar
          </Botao>
          {disponivel && (
            <Botao
              type="submit"
              disabled={!destino || actionsBlocked}
              busy={ocupado}
              busyLabel={transferir ? 'Transferindo…' : 'Atribuindo…'}
            >
              {titulo}
            </Botao>
          )}
        </div>
      </form>
    </PainelAcao>
  );
}
