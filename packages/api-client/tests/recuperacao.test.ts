import { createApiClient, type paths } from '../src/index';

// O TypeScript verifica o fluxo inteiro sem executar requisições.
export async function encadear(
  email: string,
  resposta: string,
  novaSenha: string,
  csrf: string,
) {
  const api = createApiClient();
  const headers = { 'X-CSRF-Token': csrf };
  const inicio = await api.POST('/recuperacao/tentativas', {
    headers,
    body: { email },
  });
  if (!inicio.data) return;
  const { tentativa } = inicio.data;

  const validacao = await api.POST('/recuperacao/validacoes', {
    headers,
    body: { tentativa, resposta },
  });
  if (!validacao.data) return;
  const { autorizacao } = validacao.data;

  return api.POST('/recuperacao/redefinicoes', {
    headers,
    body: { tentativa, autorizacao, novaSenha, confirmacaoSenha: novaSenha },
  });
}

type Assert<T extends true> = T;
type Ausente<P extends string> = P extends keyof paths ? false : true;
export type Exclusoes = [
  Assert<Ausente<'/saude'>>,
  Assert<Ausente<'/docs'>>,
  Assert<Ausente<'/docs/openapi.json'>>,
  Assert<Ausente<'/docs/openapi.yaml'>>,
];
