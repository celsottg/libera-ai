import type { VersaoModalidade } from '../domain/catalogo';

export interface CatalogoCredito {
  listarVersoes(): Promise<readonly VersaoModalidade[]>;
}

export interface RelogioCredito {
  agora(): number;
}
