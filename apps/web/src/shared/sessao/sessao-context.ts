import { createContext, useContext } from 'react';
import type { Contexto, LoginEntrada } from './contexto';
import type { LoginNotice } from './use-sessao';

type SessaoDaPagina = {
  contexto: Contexto;
  actionsBlocked: boolean;
  entrar: (body: LoginEntrada) => Promise<void>;
  relerContexto: () => Promise<Contexto | undefined>;
  irParaEntrar: (to: string, aviso: LoginNotice) => void;
};

export const SessaoContext = createContext<SessaoDaPagina | null>(null);

export function useContextoSessao(): SessaoDaPagina {
  const sessao = useContext(SessaoContext);
  if (!sessao) throw new Error('A página precisa do contexto da sessão.');
  return sessao;
}
