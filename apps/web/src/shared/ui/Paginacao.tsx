import { Link } from 'react-router';

type Props = {
  pagina: number;
  paginas: number;
  endereco: (pagina: number) => string;
};
export function Paginacao({ pagina, paginas, endereco }: Props) {
  if (paginas < 2) return null;
  return (
    <nav className="paginacao" aria-label="Paginação">
      {pagina > 1 && (
        <Link className="botao botao-secondary" to={endereco(pagina - 1)}>
          Anterior
        </Link>
      )}
      <span aria-current="page">
        Página {pagina} de {paginas}
      </span>
      {pagina < paginas && (
        <Link className="botao botao-secondary" to={endereco(pagina + 1)}>
          Próxima
        </Link>
      )}
    </nav>
  );
}
