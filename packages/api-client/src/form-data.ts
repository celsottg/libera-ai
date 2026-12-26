type Parte = string | Blob | undefined;

// Um campo por propriedade, na ordem do objeto. O navegador define o limite das partes.
export function paraFormData(corpo: object): FormData {
  const formulario = new FormData();
  for (const [campo, valor] of Object.entries(corpo) as [string, Parte][]) {
    if (valor !== undefined) formulario.append(campo, valor);
  }
  return formulario;
}
