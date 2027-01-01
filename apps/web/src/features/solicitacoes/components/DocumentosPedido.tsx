import { useEffect, useRef, useState } from 'react';
import { ApiError, isCancellation } from '../../../shared/api/error';
import { useApiRequest } from '../../../shared/api/use-api';
import { dataHoraEmBrasilia } from '../../../shared/lib/datas';
import { Aviso } from '../../../shared/ui/Aviso';
import { Botao } from '../../../shared/ui/Botao';
import { FalhaApi } from '../../../shared/ui/FalhaApi';
import { Selo } from '../../../shared/ui/Selo';
import { baixarArquivo } from '../api/solicitacoes';
import type { DetalhePedido } from '../model/respostas';

type Arquivo =
  DetalhePedido['documentos'][number]['versoes'][number]['arquivos'][number];

export function DocumentosPedido({ pedido }: { pedido: DetalhePedido }) {
  const request = useApiRequest();
  const [ocupado, setOcupado] = useState<string>();
  const [falha, setFalha] = useState<unknown>();
  const [link, setLink] = useState<string>();
  const chamada = useRef<AbortController>(null);
  const enderecos = useRef<string[]>([]);
  useEffect(
    () => () => {
      chamada.current?.abort();
      for (const endereco of enderecos.current) URL.revokeObjectURL(endereco);
      enderecos.current = [];
    },
    [],
  );

  async function abrir(arquivo: Arquivo) {
    if (chamada.current) return;
    const operacao = new AbortController();
    chamada.current = operacao;
    setOcupado(arquivo.arquivoId);
    setFalha(undefined);
    setLink(undefined);
    try {
      const blob = await baixarArquivo(
        request,
        pedido.id,
        arquivo.arquivoId,
        arquivo.tipoMime,
        operacao.signal,
      );
      operacao.signal.throwIfAborted();
      const url = URL.createObjectURL(blob);
      enderecos.current.push(url);
      const aba = window.open(url, '_blank');
      if (aba) aba.opener = null;
      else setLink(url);
    } catch (erro) {
      if (!operacao.signal.aborted && !isCancellation(erro)) setFalha(erro);
    } finally {
      chamada.current = null;
      if (!operacao.signal.aborted) setOcupado(undefined);
    }
  }

  const pendencia = pedido.pendencia;
  return (
    <>
      {pendencia && (
        <section className="cartao">
          <div className="titulo-pedido">
            <h2>
              {pedido.visao === 'RESPONSAVEL'
                ? 'Documentação pendente'
                : 'Itens pedidos pelo analista'}
            </h2>
            <p className="texto-suave">
              {pendencia.itens.filter((item) => item.entregue).length} de{' '}
              {pendencia.itens.length} entregues
            </p>
          </div>
          <ul className="grupo-pedido" role="list">
            {pendencia.itens.map((item) => (
              <li key={item.itemId}>
                <div className="titulo-pedido">
                  <strong>{item.descricao}</strong>
                  <Selo
                    rotulo={item.entregue ? 'Entregue' : 'Pendente'}
                    variante={item.entregue ? 'sucesso' : 'atencao'}
                  />
                </div>
                <p>{item.instrucao}</p>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="cartao">
        <h2>Documentos enviados</h2>
        {falha instanceof ApiError && falha.status === 404 ? (
          <Aviso variant="warning">Arquivo indisponível.</Aviso>
        ) : (
          <FalhaApi erro={falha} />
        )}
        {link && (
          <Aviso>
            O navegador bloqueou a nova aba.{' '}
            <a
              className="link-toque"
              href={link}
              target="_blank"
              rel="noopener"
            >
              Abrir arquivo recebido
            </a>
          </Aviso>
        )}
        {pedido.documentos.map((documento) => (
          <section
            key={documento.documentoId}
            className="grupo-pedido"
            aria-label={documento.descricao}
          >
            <h3>{documento.descricao}</h3>
            {!documento.versoes.length && (
              <p className="texto-suave">Nenhum arquivo entregue.</p>
            )}
            {[...documento.versoes]
              .sort((a, b) => b.numero - a.numero)
              .flatMap((versao, indice) =>
                versao.arquivos.map((arquivo) => (
                  <div key={arquivo.arquivoId} className="linha-arquivo">
                    <div>
                      <strong>{arquivo.nomeOriginal}</strong>
                      <small>
                        Versão {versao.numero} ·{' '}
                        {dataHoraEmBrasilia(versao.confirmadaEm)} ·{' '}
                        {indice === 0 ? 'atual' : 'substituída'}
                      </small>
                      {!arquivo.disponivel && (
                        <small>Arquivo indisponível</small>
                      )}
                    </div>
                    {arquivo.disponivel && (
                      <Botao
                        variant="text"
                        disabled={ocupado !== undefined}
                        busy={ocupado === arquivo.arquivoId}
                        busyLabel="Abrindo…"
                        onClick={() => void abrir(arquivo)}
                      >
                        Abrir
                      </Botao>
                    )}
                  </div>
                )),
              )}
          </section>
        ))}
      </section>
    </>
  );
}
