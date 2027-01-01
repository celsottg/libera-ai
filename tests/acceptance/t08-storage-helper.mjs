// Executado dentro da API da pilha de aceite, contra Storage e PostgreSQL reais.
export function verificarLimpezaStorageT08(compose) {
  const script = `
    const assert = require('node:assert/strict');
    const { randomUUID } = require('node:crypto');
    const { Client } = require('pg');
    const { StorageSupabase } = require('./dist/modules/solicitacoes/infra/storage');
    const { LimpezaTemporarios } = require('./dist/modules/solicitacoes/application/limpeza');
    (async () => {
      const banco = new Client({ connectionString: process.env.API_DATABASE_URL });
      const storage = new StorageSupabase(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
      const criados = [];
      await banco.connect();
      try {
        const resultado = await banco.query("SELECT a.objeto_storage FROM app.arquivo a JOIN app.solicitacao s ON s.id=a.solicitacao_id JOIN app.usuario u ON u.id=s.cliente_id WHERE u.email_normalizado=$1 ORDER BY a.id LIMIT 1", ['jornada-t08@example.test']);
        assert.equal(resultado.rowCount, 1, 'jornada deve ter um arquivo vinculado');
        const vinculado = resultado.rows[0].objeto_storage;
        assert.ok((await storage.tamanho(vinculado)) > 0);
        const prefixo = 'envios/t08qa-' + randomUUID() + '-';
        for (let n=0; n<105; n++) criados.push(prefixo + String(n).padStart(3, '0'));
        for (let i=0; i<criados.length; i+=10)
          await Promise.all(criados.slice(i, i+10).map(chave => storage.guardar(chave, 'application/pdf', Buffer.from('%PDF-1.7'))));
        const alvos = new Set([vinculado, ...criados]);
        let vistos = 0;
        const restrito = {
          async *listar() { for await (const objeto of storage.listar()) if (alvos.has(objeto.objeto)) { vistos++; yield objeto; } },
          remover: (objetos) => storage.remover(objetos),
        };
        let falha = false;
        const limpar = new LimpezaTemporarios(restrito, async (objetos) => {
          const rows = await banco.query('SELECT objeto_storage FROM app.arquivo WHERE objeto_storage = ANY($1::text[])', [objetos]);
          return rows.rows.map(row => row.objeto_storage);
        }, () => false, () => Date.now() + 2*60*60*1000, 30*60*1000, () => { falha = true; });
        await limpar.executar();
        assert.equal(falha, false, 'limpeza não deve falhar');
        assert.equal(vistos, 106, 'listagem precisa percorrer mais de uma página');
        assert.ok((await storage.tamanho(vinculado)) > 0, 'arquivo vinculado deve permanecer');
        for (const objeto of criados) assert.equal(await storage.tamanho(objeto), null, 'órfão vencido deve desaparecer');
      } finally {
        if (criados.length) await storage.remover(criados);
        await banco.end();
      }
    })().catch(error => { console.error(error.message); process.exitCode = 1; });`;
  compose('back', 'exec', '-T', 'api', 'node', '-e', script);
}
