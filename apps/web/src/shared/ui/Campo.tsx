import { useId, type ReactNode } from 'react';

export type CampoProps = {
  label: string;
  ajuda?: string;
  erro?: string;
};

type Control = {
  id: string;
  'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling';
  'aria-describedby'?: string;
};

type Props = CampoProps &
  Partial<Control> & {
    children: (control: Control) => ReactNode;
  };

export function Campo({
  label,
  ajuda,
  erro,
  id,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  children,
}: Props) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const helpId = ajuda ? `${controlId}-ajuda` : undefined;
  const errorId = erro ? `${controlId}-erro` : undefined;
  const description = [describedBy, helpId, errorId].filter(Boolean).join(' ');
  return (
    <div className="campo">
      <label htmlFor={controlId}>{label}</label>
      {children({
        id: controlId,
        'aria-invalid': erro ? true : invalid,
        'aria-describedby': description || undefined,
      })}
      {ajuda && (
        <p className="campo-ajuda" id={helpId}>
          {ajuda}
        </p>
      )}
      {erro && (
        <p className="campo-erro" id={errorId} role="alert">
          {erro}
        </p>
      )}
    </div>
  );
}
