import * as Dialog from '@radix-ui/react-dialog';
import { useLayoutEffect, useRef, type ReactNode } from 'react';

export function PainelAcao({
  titulo,
  descricao,
  ocupado,
  fechar,
  restaurarFoco,
  children,
}: {
  titulo: string;
  descricao: string;
  ocupado: boolean;
  fechar: () => void;
  restaurarFoco: () => void;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (ocupado) heading.current?.focus();
  }, [ocupado]);

  return (
    <Dialog.Root
      open
      onOpenChange={(aberto) => {
        if (!aberto && !ocupado) fechar();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="painel-acao-fundo" />
        <Dialog.Content
          className="painel-acao"
          onCloseAutoFocus={(evento) => {
            evento.preventDefault();
            restaurarFoco();
          }}
          onEscapeKeyDown={(evento) => {
            if (ocupado) evento.preventDefault();
          }}
          onPointerDownOutside={(evento) => {
            if (ocupado) evento.preventDefault();
          }}
        >
          <Dialog.Title ref={heading} tabIndex={-1}>
            {titulo}
          </Dialog.Title>
          <Dialog.Description className="texto-suave">
            {descricao}
          </Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
