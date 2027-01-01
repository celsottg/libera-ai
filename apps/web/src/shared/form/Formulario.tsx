import type { FormEventHandler, ReactNode, Ref } from 'react';
import { Aviso } from '../ui/Aviso';
import { Botao } from '../ui/Botao';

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
  submitRef?: Ref<HTMLButtonElement>;
  submitVariant?: 'primary' | 'secondary';
};

export function Formulario({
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
  submitRef,
  submitVariant,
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
      <fieldset disabled={locked} className="campos-formulario">
        {children}
        <Botao
          type="submit"
          ref={submitRef}
          variant={submitVariant}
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
