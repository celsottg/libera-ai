import { FalhaApi } from '../src/shared/ui/FalhaApi';

export function mostraFalha(error: unknown) {
  return FalhaApi({ erro: error });
}
