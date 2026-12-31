import { createApiClient } from '../src/index';

// O TypeScript verifica que o contexto e o login devolvem o nome de quem entrou.
export async function nomeNoContexto(): Promise<string | undefined> {
  const { data } = await createApiClient().GET('/contexto');
  return data?.usuario?.nome;
}

export async function nomeNoLogin(csrf: string): Promise<string | undefined> {
  const { data } = await createApiClient().POST('/sessao', {
    headers: { 'X-CSRF-Token': csrf },
    body: { email: 'cliente@exemplo.test', senha: 'senha-ficticia-123' },
  });
  return data?.nome;
}
