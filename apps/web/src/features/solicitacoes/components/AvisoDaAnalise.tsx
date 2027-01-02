import { useLayoutEffect, useRef } from 'react';
import { focoLivre } from '../../../shared/lib/foco';
import { Aviso } from '../../../shared/ui/Aviso';
import type { RetornoAnalise } from './use-acoes-analise';

export function AvisoDaAnalise({ retorno }: { retorno?: RetornoAnalise }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (retorno?.mensagem && focoLivre()) ref.current?.focus();
  }, [retorno]);
  return retorno?.mensagem ? (
    <Aviso variant={retorno.variante ?? 'warning'} ref={ref}>
      {retorno.mensagem}
    </Aviso>
  ) : null;
}
