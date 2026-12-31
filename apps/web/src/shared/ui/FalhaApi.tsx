import { ApiError, GENERIC_ERROR, isCancellation } from '../api/error';
import { Aviso } from './Aviso';
import { Botao } from './Botao';

type Props = {
  erro: unknown;
  onRetry?: () => void;
  envioArquivo?: boolean;
};

export function FalhaApi({ erro, onRetry, envioArquivo }: Props) {
  if (erro === null || erro === undefined || isCancellation(erro)) return null;
  if (!(erro instanceof ApiError))
    return <Aviso variant="error">{GENERIC_ERROR}</Aviso>;

  const reaction = erro.reaction;
  let message: string;
  switch (reaction) {
    case 'session-expired':
    case 'csrf':
    case 'session-active':
    case 'access-denied':
      return null;
    case 'unavailable':
    case 'invalid-request':
      message = GENERIC_ERROR;
      break;
    case 'unsupported-type':
      message = envioArquivo ? 'Use PDF, JPG ou PNG.' : GENERIC_ERROR;
      break;
    case 'stale-version':
      message = 'O pedido mudou. Confira os dados atuais e confirme de novo.';
      break;
    case 'invalid-state':
      message = 'Esta ação não está mais disponível.';
      break;
    case 'attempt-limit':
    case 'upload-limit':
      message =
        erro.retryAfter === null
          ? erro.mensagem
          : `Aguarde ${erro.retryAfter} s antes de tentar de novo.`;
      break;
    default:
      message = erro.mensagem;
  }
  return (
    <Aviso variant="error">
      <p>{message}</p>
      {reaction === 'unavailable' && onRetry && (
        <Botao variant="text" onClick={onRetry}>
          Tentar de novo
        </Botao>
      )}
    </Aviso>
  );
}
