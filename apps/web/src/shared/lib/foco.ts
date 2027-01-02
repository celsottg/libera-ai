/** Quem está em um campo ou link fica nele: o `role` do aviso já o anuncia. */
export function focoLivre() {
  return document.activeElement?.matches('body, button') ?? true;
}
