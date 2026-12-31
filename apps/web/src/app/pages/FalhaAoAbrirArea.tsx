import { useLayoutEffect, useRef } from 'react';
import { Cabecalho } from '../../shared/sessao/Cabecalho';
import { pathFor } from '../routes/model';
import { Sistema } from './Sistema';

export function FalhaAoAbrirArea() {
  const main = useRef<HTMLElement>(null);
  const title = 'Serviço indisponível';
  useLayoutEffect(() => {
    document.title = `${title} | Libera Aí`;
    main.current?.focus();
  }, []);

  return (
    <>
      <Cabecalho home={pathFor('inicio')} compact />
      <main className="conteudo" id="conteudo" tabIndex={-1} ref={main}>
        <Sistema
          title={title}
          action="Recarregar a página"
          onRetry={() => window.location.reload()}
        >
          Não foi possível abrir a página.
        </Sistema>
      </main>
    </>
  );
}
