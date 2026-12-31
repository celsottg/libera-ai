import type { ReactNode } from 'react';

type Props = { title: string; children: ReactNode; action?: ReactNode };

export function EstadoVazio({ title, children, action }: Props) {
  return (
    <section className="cartao">
      <h2>{title}</h2>
      <p>{children}</p>
      {action && <div>{action}</div>}
    </section>
  );
}
