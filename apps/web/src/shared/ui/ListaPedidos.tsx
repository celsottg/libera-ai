import type { ReactNode } from 'react';

type Linha = { id: string; celulas: readonly ReactNode[]; cartao: ReactNode };
export function ListaPedidos({
  rotulo,
  colunas,
  linhas,
}: {
  rotulo: string;
  colunas: readonly string[];
  linhas: readonly Linha[];
}) {
  return (
    <>
      <table className="lista-pedidos-tabela" aria-label={rotulo}>
        <thead>
          <tr>
            {colunas.map((coluna) => (
              <th key={coluna} scope="col">
                {coluna}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map(({ id, celulas }) => (
            <tr key={id}>
              {celulas.map((celula, i) => (
                <td key={i}>{celula}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="lista-pedidos-cartoes" role="list" aria-label={rotulo}>
        {linhas.map(({ id, cartao }) => (
          <li key={id}>{cartao}</li>
        ))}
      </ul>
    </>
  );
}
