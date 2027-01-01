import type { FormEventHandler, ReactNode } from 'react';
import { Aviso } from '../../../shared/ui/Aviso';
import { Botao } from '../../../shared/ui/Botao';

type Props = {
  onSubmit: FormEventHandler<HTMLFormElement>;
  children: ReactNode;
  label: string;
  busyLabel: string;
  busy: boolean;
  locked: boolean;
  submitDisabled: boolean;
  message?: string;
  seconds: number;
  limitWithoutWait: boolean;
  afterButton?: ReactNode;
};

export function FormularioAcesso({
  children,
  onSubmit,
  busy,
  locked,
  submitDisabled,
  message,
  seconds,
  limitWithoutWait,
  label,
  busyLabel,
  afterButton,
}: Props) {
  return (
    <form className="cartao" noValidate onSubmit={onSubmit}>
      {message && <Aviso variant="error">{message}</Aviso>}
      {(seconds > 0 || limitWithoutWait) && (
        <Aviso variant="warning">
          <p>
            Aguarde{' '}
            {seconds > 0 && <span aria-hidden="true">{seconds} s </span>}antes
            de tentar de novo.
          </p>
        </Aviso>
      )}
      <fieldset disabled={locked} className="campos-acesso">
        {children}
        <Botao
          type="submit"
          busy={busy}
          busyLabel={busyLabel}
          disabled={submitDisabled}
        >
          {label}
        </Botao>
        {afterButton}
      </fieldset>
    </form>
  );
}
