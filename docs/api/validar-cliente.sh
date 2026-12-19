#!/usr/bin/env bash
# Ensaio de compatibilidade do OpenAPI. Os tipos só existem no contêiner temporário.
set -euo pipefail
cd "$(dirname "$0")"
"${CONTAINER_ENGINE:-docker}" run --rm -i -v "$PWD:/contrato:ro" -w /tmp \
  docker.io/library/node:24-bookworm-slim sh -eu <<'CONTAINER'
mkdir ensaio && cd ensaio
npm install --ignore-scripts --no-audit --no-fund --no-save \
  openapi-typescript@7.13.0 openapi-fetch@0.17.0 typescript@5.9.3
export PATH="$PWD/node_modules/.bin:$PATH"
cat > fluxo.ts <<'TS'
import createClient from "openapi-fetch";
import type { paths } from "./schema";

const api = createClient<paths>();
// Compilar sem executar ou enviar requisições.
async function recuperar(email: string, resposta: string, novaSenha: string, csrf: string) {
  const headers = { "X-CSRF-Token": csrf };
  const inicio = await api.POST("/recuperacao/tentativas", { headers, body: { email } });
  if (!inicio.data) return;
  const tentativa = inicio.data.tentativa;
  const validacao = await api.POST("/recuperacao/validacoes", { headers, body: { tentativa, resposta } });
  if (!validacao.data) return;
  const autorizacao = validacao.data.autorizacao;
  return api.POST("/recuperacao/redefinicoes", {
    headers, body: { tentativa, autorizacao, novaSenha, confirmacaoSenha: novaSenha }
  });
}
TS
for markers in '' '--read-write-markers'; do
  openapi-typescript /contrato/openapi.json -o schema.d.ts $markers
  tsc --noEmit --strict --target ES2022 --module nodenext --skipLibCheck fluxo.ts
done
echo "ID09 → ID10 → ID11 compilou com e sem marcadores."
CONTAINER
