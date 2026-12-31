import type { ButtonHTMLAttributes } from 'react';

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  busy?: boolean;
  busyLabel?: string;
  variant?: 'primary' | 'secondary' | 'danger' | 'text';
};

export function Botao({
  children,
  busy = false,
  busyLabel = 'Enviando…',
  variant = 'primary',
  className = '',
  type = 'button',
  disabled,
  ...props
}: Props) {
  return (
    <button
      {...props}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={`botao botao-${variant} ${className}`.trim()}
    >
      {busy ? busyLabel : children}
    </button>
  );
}
