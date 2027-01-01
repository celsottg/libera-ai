import type { ReactNode, Ref } from 'react';

type Props = {
  title?: string;
  children: ReactNode;
  variant?: 'info' | 'warning' | 'success' | 'error';
  ref?: Ref<HTMLDivElement>;
};

export function Aviso({ title, children, variant = 'info', ref }: Props) {
  const role =
    variant === 'error' || variant === 'warning' ? 'alert' : 'status';
  return (
    <div
      className={`aviso aviso-${variant}`}
      role={role}
      ref={ref}
      tabIndex={ref ? -1 : undefined}
    >
      {title && <strong>{title}</strong>}
      <div>{children}</div>
    </div>
  );
}
