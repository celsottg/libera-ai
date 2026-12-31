import { useId, type InputHTMLAttributes } from 'react';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'children'> & {
  label: string;
  ajuda?: string;
  erro?: string;
};

export function CampoTexto({
  label,
  ajuda,
  erro,
  id,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  ...props
}: Props) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const helpId = ajuda ? `${inputId}-ajuda` : undefined;
  const errorId = erro ? `${inputId}-erro` : undefined;
  const description = [describedBy, helpId, errorId].filter(Boolean).join(' ');

  return (
    <div className="campo">
      <label htmlFor={inputId}>{label}</label>
      <input
        {...props}
        id={inputId}
        aria-invalid={erro ? true : invalid}
        aria-describedby={description || undefined}
      />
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
