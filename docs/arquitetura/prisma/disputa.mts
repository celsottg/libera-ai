// Ensaio exclusivo em PostgreSQL descartável. As fixtures são mínimas para isolar a disputa.
import assert from "node:assert/strict";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/client.ts";
import { Client } from "pg";

const database = process.env.PGDATABASE;
assert(database?.startsWith("ensaio_"));
const config = { database, host: process.env.PGHOST };
const owner = new Client({ ...config, user: "postgres" });
const prisma = new PrismaClient({
  adapter: new PrismaPg({ ...config, user: "libera_api", max: 4 }, { schema: "app" }),
});
await owner.connect();
try {
  await owner.query(`
    INSERT INTO auth.users(id) VALUES (gen_random_uuid()), (gen_random_uuid());
    INSERT INTO app.usuario(id,auth_id,cpf,nome,email_normalizado,perfil,situacao,cadastro_ref,pergunta_codigo,resposta_hash,criado_em)
      SELECT 1,id,'12345678909','Cliente','cliente@example.invalid','CLIENTE','ATIVA',gen_random_uuid(),'FILME','ficticio',now()
      FROM auth.users ORDER BY id LIMIT 1;
    INSERT INTO app.usuario(id,auth_id,cpf,nome,email_normalizado,perfil,situacao,cadastro_ref,criado_em)
      SELECT 2,id,'52998224725','Analista','analista@example.invalid','ANALISTA','ATIVA',gen_random_uuid(),now()
      FROM auth.users ORDER BY id DESC LIMIT 1;
    INSERT INTO app.modalidade_versao(id,codigo,nome,versao,taxa_mensal_bps,vigente_desde)
      VALUES (1,'PESSOAL','Pessoal',1,100,now());
  `);
  const pedido = await prisma.solicitacao.create({
    data: {
      clienteId: 1n, responsavelId: 2n, modalidadeVersaoId: 1n, valorCentavos: 3000000,
      prazoMeses: 24, finalidade: "Ensaio", rendaDeclaradaCentavos: 400000,
      maiorParcelaCentavos: 141231, alertaInicial: true, chaveEnvioInicial: crypto.randomUUID(),
      resumoEnvioInicial: "ficticio", enviadaEm: new Date(), status: "EM_ANALISE", versao: 7,
    },
  });
  // Barreira determinística. As duas transações precisam ler a mesma versão
  // antes que qualquer uma delas possa fazer a atualização condicional.
  let leituras = 0;
  const barreira = Promise.withResolvers<void>();
  async function gravar(risco: "ALTO" | "BAIXO") {
    return prisma.$transaction(async tx => {
      const antes = await tx.solicitacao.findUniqueOrThrow({ where: { id: pedido.id } });
      assert.equal(antes.versao, 7);
      if (++leituras === 2) barreira.resolve();
      await barreira.promise;
      const linhas = await tx.$queryRaw<{ versao: number }[]>
        `SELECT versao FROM app.solicitacao WHERE id = ${pedido.id} AND responsavel_id = 2 FOR UPDATE`;
      assert.equal(linhas.length, 1);
      if (linhas[0].versao !== antes.versao) return "CONFLITO";
      const mudanca = await tx.solicitacao.updateMany({
        where: { id: pedido.id, versao: antes.versao, responsavelId: 2n, status: "EM_ANALISE" },
        data: { risco, versao: { increment: 1 } },
      });
      assert.equal(mudanca.count, 1);
      return risco;
    }, { isolationLevel: "ReadCommitted" });
  }
  const resultados = await Promise.all([gravar("ALTO"), gravar("BAIXO")]);
  const atual = await prisma.solicitacao.findUniqueOrThrow({
    where: { id: pedido.id }, include: { eventos: true },
  });
  assert.equal(atual.versao, 8);
  assert.equal(resultados.filter(r => r === "CONFLITO").length, 1);
  assert(resultados.includes(atual.risco as "ALTO" | "BAIXO"));
  assert.equal(atual.eventos.length, 0);
  console.log("Duas escritas de risco sobre v7, uma efetivada, uma em conflito, versão final 8.");
} finally {
  await prisma.$disconnect();
  await owner.end();
}
