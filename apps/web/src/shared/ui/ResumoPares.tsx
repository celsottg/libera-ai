import type { ReactNode } from 'react';

type Item = {
  rotulo: string;
  valor: ReactNode;
  estilo?: 'destaque' | 'total';
};

export function ResumoPares({ itens }: { itens: readonly Item[] }) {
  return (
    <dl className="resumo-pares">
      {itens.map(({ rotulo, valor, estilo }) => (
        <div key={rotulo} data-estilo={estilo}>
          <dt>{rotulo}</dt>
          <dd>{valor}</dd>
        </div>
      ))}
    </dl>
  );
}
