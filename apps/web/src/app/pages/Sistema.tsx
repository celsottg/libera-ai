import { Link } from 'react-router';
import { Botao } from '../../shared/ui/Botao';

type Props = {
  title: string;
  children?: string;
  action?: string;
  announceFailure?: boolean;
} & (
  | { destination: string; onRetry?: never }
  | { destination?: never; onRetry: () => void }
);

export function Sistema({
  title,
  children,
  destination,
  action,
  announceFailure,
  onRetry,
}: Props) {
  return (
    <>
      <h1>{title}</h1>
      {children && (
        <p role={announceFailure ? 'alert' : undefined}>{children}</p>
      )}
      <div>
        {destination !== undefined ? (
          <Link className="botao botao-primary" to={destination}>
            {action ?? 'Ir para a tela inicial'}
          </Link>
        ) : (
          <Botao onClick={onRetry}>{action ?? 'Tentar de novo'}</Botao>
        )}
      </div>
    </>
  );
}
