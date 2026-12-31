import type { ReactNode } from 'react';

type Props = {
  title?: string;
  children: ReactNode;
  variant?: 'info' | 'warning' | 'success' | 'error';
};

export function Aviso({ title, children, variant = 'info' }: Props) {
  const role =
    variant === 'error' || variant === 'warning' ? 'alert' : 'status';
  return (
    <div className={`aviso aviso-${variant}`} role={role}>
      {title && <strong>{title}</strong>}
      <div>{children}</div>
    </div>
  );
}
