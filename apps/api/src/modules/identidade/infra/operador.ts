import { randomUUID } from 'node:crypto';
import { stdin } from 'node:process';
import { CadastroIdentidade } from '../application/cadastro';
import { FalhaIdentidade } from '../application/falha';
import { CampoInvalido } from '../domain/validacao';
import { AuthGoTrue } from './auth-gotrue';
import { criarPrisma } from '../../../infra/prisma';
import { RepositorioPrisma } from './repositorio-prisma';
import { RespostasArgon2 } from './respostas';

async function lerEntrada() {
  const partes: Buffer[] = [];
  let tamanho = 0;
  for await (const parte of stdin) {
    const bytes = Buffer.from(parte);
    tamanho += bytes.length;
    if (tamanho > 16_384) throw new CampoInvalido('');
    partes.push(bytes);
  }
  const texto = Buffer.concat(partes).toString('utf8').trim();
  if (!texto) return {};
  try {
    const entrada: unknown = JSON.parse(texto);
    if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada))
      throw new CampoInvalido('');
    return entrada as Record<string, unknown>;
  } catch {
    throw new CampoInvalido('');
  }
}

async function executar() {
  const [comando, ...args] = process.argv.slice(2);
  const { OPERATOR_DATABASE_URL, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } =
    process.env;
  if ((comando !== 'provisionar' && comando !== 'reconciliar') || args.length)
    throw new CampoInvalido('');
  if (!OPERATOR_DATABASE_URL || !SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY)
    throw new FalhaIdentidade('SERVICO_INDISPONIVEL');
  if (new URL(OPERATOR_DATABASE_URL).username !== 'libera_operador')
    throw new FalhaIdentidade('SERVICO_INDISPONIVEL');

  const entrada = await lerEntrada();
  const prisma = criarPrisma(OPERATOR_DATABASE_URL);
  try {
    const cadastro = new CadastroIdentidade(
      new RepositorioPrisma(prisma),
      new AuthGoTrue(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY),
      new RespostasArgon2(),
      { uuid: randomUUID },
      { agora: () => Date.now() },
      { registrar: (codigo) => console.error(codigo) },
    );
    if (comando === 'provisionar') {
      await cadastro.provisionarAnalista(entrada);
      console.log('ATIVADA');
    } else if (Object.keys(entrada).length === 0) {
      const totais = await cadastro.reconciliarPendentes();
      console.log(
        `ATIVADA=${totais.ATIVADA} LIBERADA=${totais.LIBERADA} PRESERVADA=${totais.PRESERVADA} SEM_RESERVA=${totais.SEM_RESERVA}`,
      );
    } else {
      if (
        Object.keys(entrada).length !== 1 ||
        typeof entrada.cadastroRef !== 'string'
      )
        throw new CampoInvalido('cadastroRef');
      console.log(await cadastro.reconciliarCadastro(entrada.cadastroRef));
    }
  } finally {
    await prisma.$disconnect();
  }
}

void executar().catch((erro: unknown) => {
  const codigo =
    erro instanceof FalhaIdentidade || erro instanceof CampoInvalido
      ? erro.codigo
      : 'SERVICO_INDISPONIVEL';
  console.log(codigo);
  process.exitCode = 1;
});
