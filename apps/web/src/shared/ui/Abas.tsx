import { Link } from 'react-router';

type Aba = { rotulo: string; endereco: string; ativo?: boolean };

export function Abas({
  rotulo,
  abas,
}: {
  rotulo: string;
  abas: readonly Aba[];
}) {
  return (
    <nav className="abas" aria-label={rotulo}>
      {abas.map((aba) => (
        <Link
          key={aba.endereco}
          to={aba.endereco}
          aria-current={aba.ativo ? 'page' : undefined}
        >
          {aba.rotulo}
        </Link>
      ))}
    </nav>
  );
}
