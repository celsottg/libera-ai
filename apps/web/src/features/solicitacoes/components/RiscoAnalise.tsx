import { useLayoutEffect, useRef, useState } from 'react';
import { focoLivre } from '../../../shared/lib/foco';
import { Botao } from '../../../shared/ui/Botao';
import { Selo } from '../../../shared/ui/Selo';
import { Selecao } from '../../../shared/ui/Selecao';
import { riscoPedido } from '../model/fila';
import { riscoSchema, type DetalheResponsavel } from '../model/respostas';
import { AvisoDaAnalise } from './AvisoDaAnalise';
import type { RetornoAnalise } from './use-acoes-analise';

type Risco = NonNullable<DetalheResponsavel['risco']>;

export function RiscoAnalise({
  pedido,
  editar,
  enviando,
  bloqueada,
  retorno,
  classificar,
}: {
  pedido: DetalheResponsavel;
  editar: boolean;
  enviando: boolean;
  bloqueada: boolean;
  retorno?: RetornoAnalise;
  classificar: (risco: Risco, aoConfirmar: () => void) => void;
}) {
  const [escolha, setEscolha] = useState<Risco>();
  const botao = useRef<HTMLButtonElement>(null);
  const selecao = useRef<HTMLSelectElement>(null);
  const risco = escolha ?? pedido.risco;
  const erro = retorno?.campos?.risco;

  useLayoutEffect(() => {
    if (erro && focoLivre()) selecao.current?.focus();
    if (
      !bloqueada &&
      retorno?.focoNoBotao &&
      document.activeElement === document.body
    )
      botao.current?.focus();
  }, [bloqueada, erro, retorno]);

  return (
    <section className="cartao analise-risco">
      <h2>Risco</h2>
      {editar ? (
        <form
          className="analise-formulario"
          onSubmit={(evento) => {
            evento.preventDefault();
            if (!risco || bloqueada) return;
            classificar(risco, () =>
              setEscolha((atual) => (atual === risco ? undefined : atual)),
            );
          }}
        >
          <Selecao
            ref={selecao}
            label="Nível de risco"
            opcaoInicial="Sem classificação"
            value={risco ?? ''}
            erro={erro}
            opcoes={[
              { value: 'BAIXO', label: 'Baixo' },
              { value: 'MEDIO', label: 'Médio' },
              { value: 'ALTO', label: 'Alto' },
            ]}
            onChange={(evento) =>
              setEscolha(riscoSchema.parse(evento.currentTarget.value))
            }
          />
          <Botao
            ref={botao}
            type="submit"
            variant="secondary"
            busy={enviando}
            busyLabel="Salvando…"
            disabled={!risco || bloqueada}
          >
            Salvar risco
          </Botao>
        </form>
      ) : (
        <>
          <div>
            <Selo {...riscoPedido[pedido.risco ?? 'SEM_CLASSIFICACAO']} />
          </div>
          {pedido.status === 'SOLICITADA' && (
            <p className="texto-suave">
              A classificação fica disponível em Em análise.
            </p>
          )}
        </>
      )}
      <AvisoDaAnalise retorno={retorno} />
    </section>
  );
}
