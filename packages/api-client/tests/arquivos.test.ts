import { createApiClient, paraFormData } from '../src/index';

// O TypeScript verifica o envio e a leitura de arquivos sem executar requisições.
export async function enviar(arquivo: File, csrf: string) {
  return createApiClient().POST('/arquivos-temporarios', {
    headers: { 'X-CSRF-Token': csrf },
    body: {
      destino: 'INICIAL',
      chaveEnvio: 'b7c0caef-2b47-4ced-82db-42b2be4c8080',
      categoria: 'RENDA',
      arquivo,
    },
    bodySerializer: paraFormData,
  });
}

export async function abrir(
  id: string,
  arquivoId: string,
): Promise<Blob | undefined> {
  const { data } = await createApiClient().GET(
    '/solicitacoes/{id}/arquivos/{arquivoId}',
    { params: { path: { id, arquivoId } }, parseAs: 'blob' },
  );
  return data;
}
