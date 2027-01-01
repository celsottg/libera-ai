import 'reflect-metadata';
import { criarAplicacao } from './app';
import { BancoPostgres } from './infra/banco-postgres';
import { codigoSeguro } from './infra/diagnostico';

async function iniciar() {
  const {
    PRE_SESSAO_SECRET = '',
    IDENTIDADE_SECRET = '',
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY,
    API_ORIGINS = '',
    API_TRUST_PROXY_HOPS = '0',
    API_DOCS_LOCAL,
    API_DATABASE_URL,
    API_REFERENCIA_ARQUIVO_VALIDADE_MS,
    PORT = '3000',
  } = process.env;
  const app = await criarAplicacao({
    configuracao: {
      segredoPreSessao: PRE_SESSAO_SECRET,
      segredoIdentidade: IDENTIDADE_SECRET,
      bancoIdentidadeUrl: API_DATABASE_URL,
      supabaseUrl: SUPABASE_URL,
      supabaseServiceRoleKey: SUPABASE_SERVICE_ROLE_KEY,
      origens: API_ORIGINS
        ? API_ORIGINS.split(',').map((origem) => origem.trim())
        : [],
      saltosProxy: /^\d+$/.test(API_TRUST_PROXY_HOPS)
        ? Number(API_TRUST_PROXY_HOPS)
        : NaN,
      referenciaArquivoValidadeMs:
        API_REFERENCIA_ARQUIVO_VALIDADE_MS === undefined
          ? undefined
          : /^\d+$/.test(API_REFERENCIA_ARQUIVO_VALIDADE_MS)
            ? Number(API_REFERENCIA_ARQUIVO_VALIDADE_MS)
            : NaN,
      docsLocal: API_DOCS_LOCAL === 'true',
    },
    banco: API_DATABASE_URL ? new BancoPostgres(API_DATABASE_URL) : undefined,
  });
  app.enableShutdownHooks();
  await app.listen(Number(PORT));
}

void iniciar().catch((erro: unknown) => {
  if (
    (erro instanceof Error && erro.message.startsWith('Configure API_')) ||
    (erro instanceof Error &&
      (erro.message.startsWith('Configure PRE_SESSAO_SECRET') ||
        erro.message.startsWith('Configure IDENTIDADE_SECRET')))
  )
    console.error(erro.message);
  else {
    const codigo = codigoSeguro(erro);
    console.error(
      codigo
        ? `Não foi possível iniciar a API (${codigo}).`
        : 'Não foi possível iniciar a API.',
    );
  }
  process.exitCode = 1;
});
