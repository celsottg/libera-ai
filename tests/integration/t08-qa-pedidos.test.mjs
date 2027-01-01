import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { request as requisicaoHttp } from 'node:http';
import { resolve } from 'node:path';
import { inspect } from 'node:util';
import { after, before, test } from 'node:test';
import pg from 'pg';
import { startPostgres } from '../support/postgres.mjs';

const apiRequire = createRequire(resolve('apps/api/package.json'));
process.env.TS_NODE_PROJECT = resolve('apps/api/tsconfig.json');
apiRequire('ts-node/register');
const request = apiRequire('supertest');
const { criarAplicacao } = apiRequire('./src/app.ts');
const { validarContrato } = apiRequire('./test/suporte/contrato.ts');
const { RepositorioMemoria } = apiRequire(
  './src/modules/identidade/application/repositorio-memoria.test-helper.ts',
);
const origem = 'http://localhost:3000';
let instante = Date.parse('2026-01-01T00:00:00.000Z');
const chave = 'b7c0caef-2b47-4ced-82db-42b2be4c8080';
const usuarios = [
  {
    id: 1n,
    authId: '00000000-0000-4000-8000-000000000071',
    nome: 'Cliente fictício A',
    cpf: '52998224725',
    emailNormalizado: 'a@example.test',
    perfil: 'CLIENTE',
    situacao: 'ATIVA',
    cadastroRef: '00000000-0000-4000-8000-000000000072',
    perguntaCodigo: 'PRIMEIRO_ANIMAL',
    respostaHash: 'hash-ficticio',
    criadoEm: instante,
  },
  {
    id: 2n,
    authId: '00000000-0000-4000-8000-000000000073',
    nome: 'Cliente fictício B',
    cpf: '16899535009',
    emailNormalizado: 'b@example.test',
    perfil: 'CLIENTE',
    situacao: 'ATIVA',
    cadastroRef: '00000000-0000-4000-8000-000000000074',
    perguntaCodigo: 'PRIMEIRO_ANIMAL',
    respostaHash: 'hash-ficticio',
    criadoEm: instante,
  },
  {
    id: 3n,
    authId: '00000000-0000-4000-8000-000000000075',
    nome: 'Analista fictício',
    cpf: '39053344705',
    emailNormalizado: 'analista@example.test',
    perfil: 'ANALISTA',
    situacao: 'ATIVA',
    cadastroRef: '00000000-0000-4000-8000-000000000076',
    perguntaCodigo: 'PRIMEIRO_ANIMAL',
    respostaHash: 'hash-ficticio',
    criadoEm: instante,
  },
];
let container, admin, app, sessaoA, sessaoB, sessaoAnalista;
const objetos = new Map();
const storage = {
  async guardar(objeto, tipo, bytes) {
    if (objetos.has(objeto)) throw new Error('objeto duplicado');
    objetos.set(objeto, {
      bytes: Buffer.from(bytes),
      tipo,
      criadoEm: instante,
    });
  },
  async tamanho(objeto) {
    return objetos.get(objeto)?.bytes.length ?? null;
  },
  async ler(objeto) {
    return objetos.get(objeto)?.bytes ?? null;
  },
  async *listar() {
    for (const [objeto, valor] of objetos)
      if (objeto.startsWith('envios/'))
        yield {
          objeto: objeto.slice('envios/'.length),
          criadoEm: valor.criadoEm,
        };
  },
  async remover(chaves) {
    for (const objeto of chaves) objetos.delete(objeto);
  },
};
async function login(email) {
  const ctx = await request(app.getHttpServer()).get('/api/v1/contexto');
  const r = await request(app.getHttpServer())
    .post('/api/v1/sessao')
    .set('Origin', origem)
    .set('Cookie', ctx.headers['set-cookie'])
    .set('X-CSRF-Token', ctx.body.csrfToken)
    .send({ email, senha: 'Senha ficticia protegida 1901!' })
    .expect(200);
  return {
    cookie: r.headers['set-cookie'].find((c) => c.startsWith('sessao=')),
    csrf: r.body.csrfToken,
  };
}
function upload(
  sessao,
  categoria,
  bytes,
  nome = 'comprovação de renda.pdf',
  arquivoPrimeiro = false,
  chaveUsada = chave,
  tipoMime = 'application/pdf',
) {
  let req = request(app.getHttpServer())
    .post('/api/v1/arquivos-temporarios')
    .set('Origin', origem)
    .set('Cookie', sessao.cookie)
    .set('X-CSRF-Token', sessao.csrf);
  if (arquivoPrimeiro)
    req = req.attach('arquivo', bytes, {
      filename: nome,
      contentType: tipoMime,
    });
  req = req
    .field('destino', 'INICIAL')
    .field('chaveEnvio', chaveUsada)
    .field('categoria', categoria);
  if (!arquivoPrimeiro)
    req = req.attach('arquivo', bytes, {
      filename: nome,
      contentType: tipoMime,
    });
  return req;
}
function registrar(sessao, corpo) {
  return request(app.getHttpServer())
    .post('/api/v1/solicitacoes')
    .set('Origin', origem)
    .set('Cookie', sessao.cookie)
    .set('X-CSRF-Token', sessao.csrf)
    .send(corpo);
}
before(async () => {
  container = await startPostgres();
  execFileSync('pnpm', ['db:migrate'], {
    env: { ...process.env, MIGRATION_DATABASE_URL: container.migrationUrl },
    stdio: 'pipe',
  });
  admin = new pg.Client({ connectionString: container.adminUrl });
  await admin.connect();
  for (const u of usuarios) {
    await admin.query('INSERT INTO auth.users (id) VALUES ($1)', [u.authId]);
    await admin.query(
      `INSERT INTO app.usuario (id,auth_id,nome,cpf,email_normalizado,perfil,situacao,cadastro_ref,pergunta_codigo,resposta_hash,criado_em)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        u.id.toString(),
        u.authId,
        u.nome,
        u.cpf,
        u.emailNormalizado,
        u.perfil,
        u.situacao,
        u.cadastroRef,
        u.perguntaCodigo,
        u.respostaHash,
        new Date(instante),
      ],
    );
  }
  await admin.query(
    "INSERT INTO app.modalidade_versao (codigo,nome,versao,taxa_mensal_bps,vigente_desde) VALUES ('PESSOAL','Crédito pessoal',1,100,'2020-01-01T00:00:00Z')",
  );
  app = await criarAplicacao({
    configuracao: {
      segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
      segredoIdentidade: 'segredo-identidade-ficticio-1234567890',
      origens: [origem],
      bancoIdentidadeUrl: container.apiUrl,
    },
    banco: { verificar: async () => {} },
    relogio: { agora: () => instante, dataEmSaoPaulo: () => '2026-01-01' },
    identidade: {
      repositorio: new RepositorioMemoria(usuarios),
      auth: {
        autenticarNoProvedor: async ({ email }) => ({
          tipo: 'sucesso',
          authId: usuarios.find((u) => u.emailNormalizado === email).authId,
          tokens: {
            accessToken: 'acesso-ficticio',
            refreshToken: 'refresh-ficticio',
            expiraEm: instante + 3600000,
          },
        }),
      },
    },
    solicitacoes: { storage, agendarLimpeza: false },
  });
  sessaoA = await login('a@example.test');
  sessaoB = await login('b@example.test');
  sessaoAnalista = await login('analista@example.test');
});
after(async () => {
  await app?.close();
  await admin?.end();
  await container?.stop();
});

test('S12 aceita 5.000.000 bytes e rejeita 5.000.001 em JSON', async () => {
  const grande = Buffer.alloc(5_000_000);
  grande.write('%PDF-1.7');
  const aceito = await upload(sessaoA, 'IDENTIDADE', grande).expect(201);
  validarContrato('S12', aceito);
  assert.equal(aceito.body.tamanhoBytes, 5_000_000);
  const excessivo = Buffer.alloc(5_000_001);
  excessivo.write('%PDF-1.7');
  const recusado = await upload(sessaoA, 'IDENTIDADE', excessivo).expect(413);
  assert.match(recusado.headers['content-type'], /application\/json/);
  validarContrato('S12', recusado);
  assert.equal(recusado.body.codigo, 'ARQUIVO_GRANDE');
});

test('S12 aceita partes em ambas as ordens e S01 recusa referência de outro titular', async () => {
  const pdf = Buffer.from('%PDF-1.7\nconteúdo fictício');
  const a = await upload(
    sessaoA,
    'IDENTIDADE',
    pdf,
    'comprovação de renda.pdf',
    true,
  ).expect(201);
  const b = await upload(sessaoB, 'RENDA', pdf, 'renda.pdf').expect(201);
  const r = await registrar(sessaoA, {
    chaveEnvio: chave,
    modalidade: 'PESSOAL',
    valorCentavos: 3000000,
    parcelas: 24,
    finalidade: 'Reforma fictícia',
    versaoModalidade: 1,
    rendaDeclaradaCentavos: 400000,
    identidade: { tipo: 'RG', referencias: [a.body.referencia] },
    renda: { tipo: 'HOLERITE', referencias: [b.body.referencia] },
  }).expect(422);
  assert.equal(r.body.codigo, 'EVIDENCIA_INVALIDA');
  assert.equal(
    Number(
      (await admin.query('SELECT count(*) FROM app.solicitacao')).rows[0].count,
    ),
    0,
  );
});

async function corrida(chaveUsada, diferentes) {
  const pdf = Buffer.from('%PDF-1.7\nconteúdo fictício');
  const identidade = await upload(
    sessaoA,
    'IDENTIDADE',
    pdf,
    'rg.pdf',
    false,
    chaveUsada,
  ).expect(201);
  const renda = await upload(
    sessaoA,
    'RENDA',
    pdf,
    'renda.pdf',
    false,
    chaveUsada,
  ).expect(201);
  const corpo = {
    chaveEnvio: chaveUsada,
    modalidade: 'PESSOAL',
    valorCentavos: 3000000,
    parcelas: 24,
    finalidade: 'Reforma fictícia',
    versaoModalidade: 1,
    rendaDeclaradaCentavos: 400000,
    identidade: { tipo: 'RG', referencias: [identidade.body.referencia] },
    renda: { tipo: 'HOLERITE', referencias: [renda.body.referencia] },
  };
  // Ambas as transações ficam no gatilho BEFORE INSERT após a busca inicial.
  await admin.query(
    `CREATE OR REPLACE FUNCTION app.t08_barreira_qa() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_advisory_xact_lock(918273645); RETURN NEW; END $$`,
  );
  await admin.query(
    'CREATE TRIGGER t08_barreira_qa BEFORE INSERT ON app.solicitacao FOR EACH ROW EXECUTE FUNCTION app.t08_barreira_qa()',
  );
  await admin.query('SELECT pg_advisory_lock(918273645)');
  const primeiro = registrar(sessaoA, corpo).then((r) => r);
  const segundo = registrar(
    sessaoA,
    diferentes ? { ...corpo, finalidade: 'Outra finalidade fictícia' } : corpo,
  ).then((r) => r);
  let atingiram = 0;
  try {
    const limite = Date.now() + 10000;
    while (Date.now() < limite) {
      const r = await admin.query(
        "SELECT count(*) AS n FROM pg_locks WHERE locktype = 'advisory' AND NOT granted AND objid = 918273645",
      );
      atingiram = Number(r.rows[0].n);
      if (atingiram >= 2) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  } finally {
    await admin.query('SELECT pg_advisory_unlock(918273645)');
  }
  const respostas = await Promise.all([primeiro, segundo]);
  await admin.query('DROP TRIGGER t08_barreira_qa ON app.solicitacao');
  assert.equal(
    atingiram,
    2,
    'as duas transações devem alcançar o INSERT antes da liberação',
  );
  assert.deepEqual(
    respostas.map((r) => r.status).sort(),
    diferentes ? [201, 409] : [200, 201],
  );
  if (diferentes)
    assert.equal(
      respostas.find((r) => r.status === 409).body.codigo,
      'CHAVE_REUTILIZADA',
    );
  else assert.deepEqual(respostas[0].body, respostas[1].body);
  const contagens = await admin.query(
    `SELECT
    (SELECT count(*) FROM app.solicitacao WHERE chave_envio_inicial=$1) AS pedidos,
    (SELECT count(*) FROM app.documento d JOIN app.solicitacao s ON s.id=d.solicitacao_id WHERE s.chave_envio_inicial=$1) AS documentos,
    (SELECT count(*) FROM app.versao_documento v JOIN app.solicitacao s ON s.id=v.solicitacao_id WHERE s.chave_envio_inicial=$1) AS versoes,
    (SELECT count(*) FROM app.arquivo a JOIN app.solicitacao s ON s.id=a.solicitacao_id WHERE s.chave_envio_inicial=$1) AS arquivos,
    (SELECT count(*) FROM app.evento_auditoria e JOIN app.solicitacao s ON s.id=e.solicitacao_id WHERE s.chave_envio_inicial=$1) AS eventos`,
    [chaveUsada],
  );
  assert.deepEqual(
    Object.values(contagens.rows[0]).map(Number),
    [1, 2, 2, 2, 1],
  );
  const versoes = await admin.query(
    `SELECT v.chave_idempotencia, v.resumo_conteudo, v.resultado_confirmacao
    FROM app.versao_documento v JOIN app.solicitacao s ON s.id=v.solicitacao_id
    WHERE s.chave_envio_inicial=$1`,
    [chaveUsada],
  );
  const recibo = respostas.find((r) => r.status === 201).body;
  for (const versao of versoes.rows) {
    assert.equal(versao.chave_idempotencia, chaveUsada);
    assert.ok(versao.resumo_conteudo.length > 0);
    assert.deepEqual(versao.resultado_confirmacao, recibo);
    for (const segredo of [
      identidade.body.referencia,
      renda.body.referencia,
      'rg.pdf',
      'renda.pdf',
      'envios/',
    ]) {
      assert.ok(!JSON.stringify(versao).includes(segredo));
    }
  }
}

test('S01 concorrente idêntico grava um pedido e retorna 201 e 200', async () => {
  await corrida('a0b0caef-2b47-4ced-82db-42b2be4c8081', false);
});

test('S01 concorrente diferente com a mesma chave retorna 201 e 409', async () => {
  await corrida('a0b0caef-2b47-4ced-82db-42b2be4c8082', true);
});

test('titular vê nome sanitizado e abre arquivo com cabeçalhos seguros; outro cliente recebe 404', async () => {
  const chaveUsada = 'a0b0caef-2b47-4ced-82db-42b2be4c8083';
  const pdf = Buffer.from('%PDF-1.7\nconteúdo fictício');
  const identidade = await upload(
    sessaoA,
    'IDENTIDADE',
    pdf,
    'pasta/comprovação-📄.pdf',
    true,
    chaveUsada,
  ).expect(201);
  const renda = await upload(
    sessaoA,
    'RENDA',
    pdf,
    'renda.pdf',
    false,
    chaveUsada,
  ).expect(201);
  const criado = await registrar(sessaoA, {
    chaveEnvio: chaveUsada,
    modalidade: 'PESSOAL',
    valorCentavos: 3000000,
    parcelas: 24,
    finalidade: 'Reforma fictícia',
    versaoModalidade: 1,
    rendaDeclaradaCentavos: 400000,
    identidade: { tipo: 'RG', referencias: [identidade.body.referencia] },
    renda: { tipo: 'HOLERITE', referencias: [renda.body.referencia] },
  }).expect(201);
  validarContrato('S01', criado);
  const id = criado.body.id;
  const detalhe = await request(app.getHttpServer())
    .get(`/api/v1/solicitacoes/${id}`)
    .set('Cookie', sessaoA.cookie)
    .expect(200);
  validarContrato('S03', detalhe);
  const serializado = JSON.stringify(detalhe.body);
  for (const campo of [
    'risco',
    'minuta',
    'observacaoAuditoria',
    'conferencia',
    'alertaInicial',
  ])
    assert.ok(!serializado.includes(`"${campo}"`), campo);
  for (const segredo of [
    usuarios[0].cpf,
    '400000',
    identidade.body.referencia,
    renda.body.referencia,
    ...objetos.keys(),
  ])
    assert.ok(
      !serializado.includes(segredo),
      'resposta do titular não deve expor dado sensível ou referência',
    );
  const arquivo = detalhe.body.documentos.find(
    (d) => d.categoria === 'IDENTIDADE',
  ).versoes[0].arquivos[0];
  assert.equal(arquivo.nomeOriginal, 'comprovação-📄.pdf');
  const rota = `/api/v1/solicitacoes/${id}/arquivos/${arquivo.arquivoId}`;
  const aberto = await request(app.getHttpServer())
    .get(rota)
    .set('Cookie', sessaoA.cookie)
    .expect(200);
  validarContrato('S27', {
    ...aberto,
    text: Buffer.isBuffer(aberto.body)
      ? aberto.body.toString('binary')
      : aberto.text,
  });
  assert.equal(
    aberto.headers['content-disposition'],
    `inline; filename="pedido-${id}-arquivo-${arquivo.arquivoId}.pdf"`,
  );
  assert.equal(aberto.headers['x-content-type-options'], 'nosniff');
  assert.ok(!aberto.headers['content-disposition'].includes('comprovação'));
  const alheio = await request(app.getHttpServer())
    .get(`/api/v1/solicitacoes/${id}`)
    .set('Cookie', sessaoB.cookie)
    .expect(404);
  const inexistente = await request(app.getHttpServer())
    .get('/api/v1/solicitacoes/999999999')
    .set('Cookie', sessaoB.cookie)
    .expect(404);
  assert.deepEqual(alheio.body, inexistente.body);
  await request(app.getHttpServer())
    .get('/api/v1/solicitacoes/999999999')
    .set('Cookie', sessaoAnalista.cookie)
    .expect(404);
  await request(app.getHttpServer())
    .get(rota)
    .set('Cookie', sessaoB.cookie)
    .expect(404);
  const acessos = await admin.query(
    'SELECT count(*) FROM app.acesso_restrito WHERE solicitacao_id=$1 AND arquivo_id=$2',
    [id, arquivo.arquivoId],
  );
  assert.equal(Number(acessos.rows[0].count), 1);
  const objeto = (
    await admin.query('SELECT objeto_storage FROM app.arquivo WHERE id=$1', [
      arquivo.arquivoId,
    ])
  ).rows[0].objeto_storage;
  const salvo = objetos.get(objeto);
  objetos.delete(objeto);
  try {
    const ausente = await request(app.getHttpServer())
      .get(rota)
      .set('Cookie', sessaoA.cookie)
      .expect(500);
    validarContrato('S27', ausente);
    assert.equal(ausente.body.codigo, 'ERRO_INTERNO');
  } finally {
    objetos.set(objeto, salvo);
  }
  const lerOriginal = storage.ler;
  const { StorageSupabase } = apiRequire(
    './src/modules/solicitacoes/infra/storage.ts',
  );
  const indisponivel = new StorageSupabase(
    'https://storage.example.test',
    'credencial-ficticia',
    async () => {
      throw new Error('falha fictícia');
    },
  );
  storage.ler = (...argumentos) => indisponivel.ler(...argumentos);
  try {
    const falha = await request(app.getHttpServer())
      .get(rota)
      .set('Cookie', sessaoA.cookie)
      .expect(503);
    validarContrato('S27', falha);
    assert.equal(falha.body.codigo, 'SERVICO_INDISPONIVEL');
  } finally {
    storage.ler = lerOriginal;
  }
});

test('falha no meio da transação de S01 não deixa pedido ou documentos parciais', async () => {
  const chaveUsada = 'a0b0caef-2b47-4ced-82db-42b2be4c8084';
  const pdf = Buffer.from('%PDF-1.7\nconteúdo fictício');
  const identidade = await upload(
    sessaoA,
    'IDENTIDADE',
    pdf,
    'rg.pdf',
    false,
    chaveUsada,
  ).expect(201);
  const renda = await upload(
    sessaoA,
    'RENDA',
    pdf,
    'renda.pdf',
    false,
    chaveUsada,
  ).expect(201);
  const contagens = async () =>
    (
      await admin.query(`SELECT
    (SELECT count(*) FROM app.solicitacao) AS pedidos,
    (SELECT count(*) FROM app.documento) AS documentos,
    (SELECT count(*) FROM app.versao_documento) AS versoes,
    (SELECT count(*) FROM app.arquivo) AS arquivos,
    (SELECT count(*) FROM app.evento_auditoria) AS eventos`)
    ).rows[0];
  const antes = await contagens();
  await admin.query(
    "CREATE OR REPLACE FUNCTION app.t08_falha_qa() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha fictícia'; END $$",
  );
  await admin.query(
    'CREATE TRIGGER t08_falha_qa BEFORE INSERT ON app.arquivo FOR EACH ROW EXECUTE FUNCTION app.t08_falha_qa()',
  );
  try {
    const resposta = await registrar(sessaoA, {
      chaveEnvio: chaveUsada,
      modalidade: 'PESSOAL',
      valorCentavos: 3000000,
      parcelas: 24,
      finalidade: 'Reforma fictícia',
      versaoModalidade: 1,
      rendaDeclaradaCentavos: 400000,
      identidade: { tipo: 'RG', referencias: [identidade.body.referencia] },
      renda: { tipo: 'HOLERITE', referencias: [renda.body.referencia] },
    }).expect(503);
    assert.equal(resposta.body.codigo, 'SERVICO_INDISPONIVEL');
  } finally {
    await admin.query('DROP TRIGGER t08_falha_qa ON app.arquivo');
  }
  assert.deepEqual(await contagens(), antes);
});

test('S26 verifica vínculo antes do campo e não revela valor se falhar o registro', async () => {
  const chaveUsada = 'a0b0caef-2b47-4ced-82db-42b2be4c8085';
  const pdf = Buffer.from('%PDF-1.7\nconteúdo fictício');
  const identidade = await upload(
    sessaoB,
    'IDENTIDADE',
    pdf,
    'rg.pdf',
    false,
    chaveUsada,
  ).expect(201);
  const renda = await upload(
    sessaoB,
    'RENDA',
    pdf,
    'renda.pdf',
    false,
    chaveUsada,
  ).expect(201);
  const criado = await registrar(sessaoB, {
    chaveEnvio: chaveUsada,
    modalidade: 'PESSOAL',
    valorCentavos: 3000000,
    parcelas: 24,
    finalidade: 'Reforma fictícia',
    versaoModalidade: 1,
    rendaDeclaradaCentavos: 400000,
    identidade: { tipo: 'RG', referencias: [identidade.body.referencia] },
    renda: { tipo: 'HOLERITE', referencias: [renda.body.referencia] },
  }).expect(201);
  const rota = `/api/v1/solicitacoes/${criado.body.id}/revelacoes`;
  const revelar = (sessao, campo) =>
    request(app.getHttpServer())
      .post(rota)
      .set('Origin', origem)
      .set('Cookie', sessao.cookie)
      .set('X-CSRF-Token', sessao.csrf)
      .send({ campo });
  const alheio = await revelar(sessaoA, 'CAMPO_INEXISTENTE').expect(404);
  assert.equal(alheio.body.codigo, 'NAO_ENCONTRADO');
  await admin.query('REVOKE INSERT ON app.acesso_restrito FROM libera_api');
  try {
    const falha = await revelar(sessaoB, 'CPF').expect(503);
    assert.equal(falha.body.codigo, 'SERVICO_INDISPONIVEL');
    assert.ok(!JSON.stringify(falha.body).includes(usuarios[1].cpf));
  } finally {
    await admin.query('GRANT INSERT ON app.acesso_restrito TO libera_api');
  }
  const acessos = await admin.query(
    'SELECT count(*) FROM app.acesso_restrito WHERE solicitacao_id=$1',
    [criado.body.id],
  );
  assert.equal(Number(acessos.rows[0].count), 0);
  const revelado = await revelar(sessaoB, 'CPF').expect(200);
  validarContrato('S26', revelado);
  assert.ok(JSON.stringify(revelado.body).includes(usuarios[1].cpf));
  assert.equal(
    Number(
      (
        await admin.query(
          'SELECT count(*) FROM app.acesso_restrito WHERE solicitacao_id=$1',
          [criado.body.id],
        )
      ).rows[0].count,
    ),
    1,
  );
});

test('CR02 rejeita todos os caracteres BMP que o CHECK do PostgreSQL considera espaço', async () => {
  const { SimulacaoCredito } = apiRequire(
    './src/modules/credito/application/simulacao.ts',
  );
  const credito = new SimulacaoCredito({
    buscarModalidadeVigente: async () => ({
      id: 1n,
      codigo: 'PESSOAL',
      nome: 'Crédito pessoal',
      versao: 1,
      taxaMensalBps: 100,
      vigenteDesde: new Date('2020-01-01T00:00:00Z'),
    }),
  });
  const espacos =
    await admin.query(`SELECT n FROM generate_series(1, 65535) AS n
    WHERE (n < 55296 OR n > 57343) AND chr(n) !~ '[^[:space:]]' ORDER BY n`);
  assert.ok(espacos.rowCount > 0);
  const aceitos = [];
  for (const { n } of espacos.rows) {
    try {
      await credito.simularCredito({
        modalidade: 'PESSOAL',
        valorCentavos: 3000000,
        parcelas: 24,
        finalidade: String.fromCodePoint(n),
      });
      aceitos.push(`U+${n.toString(16).toUpperCase().padStart(4, '0')}`);
    } catch (erro) {
      assert.equal(erro.codigo, 'CAMPO_INVALIDO');
      assert.ok(erro.erros.some((e) => e.campo === 'finalidade'));
    }
  }
  assert.deepEqual(
    aceitos,
    [],
    'Crédito não pode aceitar finalidade só com espaço reconhecido pelo CHECK',
  );
});

test('S12 aceita assinaturas JPEG e PNG geradas em memória e recusa divergência', async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2]);
  const png = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 1,
  ]);
  const a = await upload(
    sessaoB,
    'IDENTIDADE',
    jpeg,
    'frente.JPG',
    false,
    chave,
    'image/jpeg',
  ).expect(201);
  assert.equal(a.body.tipoMime, 'image/jpeg');
  const b = await upload(
    sessaoB,
    'IDENTIDADE',
    png,
    'frente.png',
    true,
    chave,
    'image/png',
  ).expect(201);
  assert.equal(b.body.tipoMime, 'image/png');
  const divergente = await upload(
    sessaoB,
    'IDENTIDADE',
    png,
    'frente.jpg',
    false,
    chave,
    'image/jpeg',
  ).expect(422);
  assert.equal(divergente.body.codigo, 'CONTEUDO_INVALIDO');
});

test('S12 de pendência verifica titular, item e estado antes de guardar; responsável acessa S26 e S27', async () => {
  const chaveUsada = 'a0b0caef-2b47-4ced-82db-42b2be4c8086';
  const pdf = Buffer.from('%PDF-1.7\nconteúdo fictício');
  const identidade = await upload(
    sessaoB,
    'IDENTIDADE',
    pdf,
    'rg.pdf',
    false,
    chaveUsada,
  ).expect(201);
  const renda = await upload(
    sessaoB,
    'RENDA',
    pdf,
    'renda.pdf',
    false,
    chaveUsada,
  ).expect(201);
  const criado = await registrar(sessaoB, {
    chaveEnvio: chaveUsada,
    modalidade: 'PESSOAL',
    valorCentavos: 3000000,
    parcelas: 24,
    finalidade: 'Reforma fictícia',
    versaoModalidade: 1,
    rendaDeclaradaCentavos: 400000,
    identidade: { tipo: 'RG', referencias: [identidade.body.referencia] },
    renda: { tipo: 'HOLERITE', referencias: [renda.body.referencia] },
  }).expect(201);
  const id = criado.body.id;
  const documento = (
    await admin.query(
      "SELECT id FROM app.documento WHERE solicitacao_id=$1 AND categoria='IDENTIDADE'",
      [id],
    )
  ).rows[0].id;
  const arquivo = (
    await admin.query(
      'SELECT id FROM app.arquivo WHERE solicitacao_id=$1 ORDER BY id LIMIT 1',
      [id],
    )
  ).rows[0].id;
  const rotaCampo = `/api/v1/solicitacoes/${id}/revelacoes`;
  const revelar = () =>
    request(app.getHttpServer())
      .post(rotaCampo)
      .set('Origin', origem)
      .set('Cookie', sessaoAnalista.cookie)
      .set('X-CSRF-Token', sessaoAnalista.csrf)
      .send({ campo: 'CPF' });
  const abrir = () =>
    request(app.getHttpServer())
      .get(`/api/v1/solicitacoes/${id}/arquivos/${arquivo}`)
      .set('Cookie', sessaoAnalista.cookie);
  await revelar().expect(403);
  await abrir().expect(403);
  await request(app.getHttpServer())
    .get('/api/v1/minhas-solicitacoes')
    .set('Cookie', sessaoAnalista.cookie)
    .expect(403);
  await registrar(sessaoAnalista, {}).expect(403);
  await request(app.getHttpServer())
    .post(rotaCampo)
    .set('Origin', origem)
    .set('Cookie', sessaoA.cookie)
    .set('X-CSRF-Token', sessaoA.csrf)
    .send([])
    .expect(404);
  await admin.query('UPDATE app.arquivo SET descartado_em=$2 WHERE id=$1', [
    arquivo,
    new Date(instante),
  ]);
  await request(app.getHttpServer())
    .get(`/api/v1/solicitacoes/${id}/arquivos/${arquivo}`)
    .set('Cookie', sessaoB.cookie)
    .expect(404);
  const descartado = await request(app.getHttpServer())
    .get(`/api/v1/solicitacoes/${id}`)
    .set('Cookie', sessaoB.cookie)
    .expect(200);
  const arquivosDescartados = descartado.body.documentos.flatMap((d) =>
    d.versoes.flatMap((v) => v.arquivos),
  );
  assert.equal(
    arquivosDescartados.find((a) => a.arquivoId === String(arquivo)).disponivel,
    false,
  );
  await admin.query('UPDATE app.arquivo SET descartado_em=NULL WHERE id=$1', [
    arquivo,
  ]);
  await admin.query(
    "UPDATE app.solicitacao SET status='PENDENTE_DOCUMENTACAO', responsavel_id=3 WHERE id=$1",
    [id],
  );
  const pendencia = (
    await admin.query(
      'INSERT INTO app.pendencia (solicitacao_id,analista_id,aberta_em) VALUES ($1,3,$2) RETURNING id',
      [id, new Date(instante)],
    )
  ).rows[0].id;
  const item = (
    await admin.query(
      "INSERT INTO app.item_pendencia (solicitacao_id,pendencia_id,documento_id,instrucao) VALUES ($1,$2,$3,'Corrigir documento fictício') RETURNING id",
      [id, pendencia, documento],
    )
  ).rows[0].id;
  const documentoRenda = (
    await admin.query(
      "SELECT id FROM app.documento WHERE solicitacao_id=$1 AND categoria='RENDA'",
      [id],
    )
  ).rows[0].id;
  const itemRenda = (
    await admin.query(
      "INSERT INTO app.item_pendencia (solicitacao_id,pendencia_id,documento_id,instrucao) VALUES ($1,$2,$3,'Corrigir renda') RETURNING id",
      [id, pendencia, documentoRenda],
    )
  ).rows[0].id;
  const outroPedidoPendente = (
    await admin.query(
      `INSERT INTO app.solicitacao (cliente_id,modalidade_versao_id,valor_centavos,prazo_meses,finalidade,renda_declarada_centavos,maior_parcela_centavos,alerta_inicial,chave_envio_inicial,resumo_envio_inicial,enviada_em)
    SELECT 2,id,100000,6,'Finalidade fictícia',400000,18000,false,'a0b0caef-2b47-4ced-82db-42b2be4c8099','resumo-ficticio',$1 FROM app.modalidade_versao WHERE codigo='PESSOAL' AND versao=1 RETURNING id`,
      [new Date(instante)],
    )
  ).rows[0].id;
  const consultar = () =>
    request(app.getHttpServer())
      .get(`/api/v1/solicitacoes/${id}`)
      .set('Cookie', sessaoB.cookie);
  const pendente = await consultar().expect(200);
  assert.equal(pendente.body.status, 'PENDENTE_DOCUMENTACAO');
  assert.equal(pendente.body.pendencia.pendenciaId, String(pendencia));
  assert.equal(pendente.body.pendencia.itens.length, 2);
  assert.equal(pendente.body.pendencia.itens[0].itemId, String(item));
  assert.equal(pendente.body.pendencia.itens[0].entregue, false);
  const enviarPendente = (sessao, itemId = item, pedidoId = id) =>
    request(app.getHttpServer())
      .post('/api/v1/arquivos-temporarios')
      .set('Origin', origem)
      .set('Cookie', sessao.cookie)
      .set('X-CSRF-Token', sessao.csrf)
      .field('destino', 'PENDENCIA')
      .field('solicitacaoId', pedidoId)
      .field('pendenciaId', pendencia)
      .field('itemId', itemId)
      .attach('arquivo', pdf, {
        filename: 'correcao.pdf',
        contentType: 'application/pdf',
      });
  const antes = objetos.size;
  await enviarPendente(sessaoB, item, outroPedidoPendente).expect(404);
  await enviarPendente(sessaoA).expect(404);
  await enviarPendente(sessaoB, '999999').expect(404);
  assert.equal(objetos.size, antes);
  await admin.query(
    "UPDATE app.solicitacao SET status='SOLICITADA' WHERE id=$1",
    [id],
  );
  const estado = await enviarPendente(sessaoB).expect(409);
  assert.equal(estado.body.codigo, 'ESTADO_INVALIDO');
  assert.equal(objetos.size, antes);
  await admin.query(
    "UPDATE app.solicitacao SET status='PENDENTE_DOCUMENTACAO' WHERE id=$1",
    [id],
  );
  const referenciaPendencia = (await enviarPendente(sessaoB).expect(201)).body
    .referencia;
  assert.equal(objetos.size, antes + 1);
  const evidenciaPendente = await registrar(sessaoB, {
    chaveEnvio: chaveUsada,
    modalidade: 'PESSOAL',
    valorCentavos: 3000000,
    parcelas: 24,
    finalidade: 'Reforma fictícia',
    versaoModalidade: 1,
    rendaDeclaradaCentavos: 400000,
    identidade: { tipo: 'RG', referencias: [referenciaPendencia] },
    renda: { tipo: 'HOLERITE', referencias: [renda.body.referencia] },
  }).expect(422);
  assert.equal(evidenciaPendente.body.codigo, 'EVIDENCIA_INVALIDA');
  instante += 60_001;
  await admin.query(
    "UPDATE app.pendencia SET encerrada_em=$2, desfecho='CONCLUIDA' WHERE id=$1",
    [pendencia, new Date(instante)],
  );
  assert.equal(
    (await enviarPendente(sessaoB).expect(409)).body.codigo,
    'ESTADO_INVALIDO',
  );
  assert.equal(objetos.size, antes + 1);
  assert.equal((await consultar().expect(200)).body.pendencia, null);
  await admin.query(
    'UPDATE app.pendencia SET encerrada_em=NULL, desfecho=NULL WHERE id=$1',
    [pendencia],
  );
  await admin.query(
    `INSERT INTO app.versao_documento (solicitacao_id,documento_id,item_pendencia_id,titular_id,numero,tipo_documento,confirmada_em,chave_idempotencia,resumo_conteudo,resultado_confirmacao)
    VALUES ($1,$2,$3,2,2,'RG',$4,$5,'resumo-ficticio','{}'::jsonb)`,
    [
      id,
      documento,
      item,
      new Date(instante),
      'a0b0caef-2b47-4ced-82db-42b2be4c8087',
    ],
  );
  await admin.query(
    `INSERT INTO app.arquivo (solicitacao_id,versao_id,posicao,objeto_storage,nome_original,tipo_mime,tamanho_bytes,enviado_em)
    SELECT $1,id,1,'qa-t08-versao-2.pdf','entrega.pdf','application/pdf',8,$3 FROM app.versao_documento WHERE solicitacao_id=$1 AND documento_id=$2 AND numero=2`,
    [id, documento, new Date(instante)],
  );
  assert.equal(
    (await enviarPendente(sessaoB).expect(409)).body.codigo,
    'ESTADO_INVALIDO',
  );
  assert.equal(objetos.size, antes + 1);
  const depoisEntrega = (await consultar().expect(200)).body;
  assert.deepEqual(
    depoisEntrega.pendencia.itens.map((i) => [i.itemId, i.entregue]),
    [
      [String(item), true],
      [String(itemRenda), false],
    ],
  );
  // Reorganiza as linhas para que a ordem física das versões seja decrescente.
  await admin.query(
    'CREATE INDEX qa_versoes_decrescente ON app.versao_documento (documento_id, numero DESC)',
  );
  await admin.query(
    'CLUSTER app.versao_documento USING qa_versoes_decrescente',
  );
  await admin.query('DROP INDEX app.qa_versoes_decrescente');
  const fisica = await admin.query(
    'SELECT numero FROM app.versao_documento WHERE documento_id=$1 ORDER BY ctid',
    [documento],
  );
  assert.deepEqual(
    fisica.rows.map((v) => v.numero),
    [2, 1],
  );
  const ordenado = (await consultar().expect(200)).body.documentos.find(
    (d) => d.documentoId === String(documento),
  );
  assert.deepEqual(
    ordenado.versoes.map((v) => v.numero),
    [1, 2],
  );
  const semRenda = await request(app.getHttpServer())
    .post(rotaCampo)
    .set('Origin', origem)
    .set('Cookie', sessaoB.cookie)
    .set('X-CSRF-Token', sessaoB.csrf)
    .send({ campo: 'RENDA_COMPROVADA' })
    .expect(409);
  assert.equal(semRenda.body.codigo, 'SEM_RENDA_COMPROVADA');
  const campoInvalido = await request(app.getHttpServer())
    .post(rotaCampo)
    .set('Origin', origem)
    .set('Cookie', sessaoB.cookie)
    .set('X-CSRF-Token', sessaoB.csrf)
    .send({ campo: 'INEXISTENTE' })
    .expect(422);
  validarContrato('S26', campoInvalido);
  assert.equal(campoInvalido.body.codigo, 'CAMPO_INVALIDO');
  const versaoRenda = (
    await admin.query(
      "SELECT v.id FROM app.versao_documento v JOIN app.documento d ON d.id=v.documento_id WHERE d.solicitacao_id=$1 AND d.categoria='RENDA'",
      [id],
    )
  ).rows[0].id;
  await admin.query(
    'INSERT INTO app.conferencia_renda (solicitacao_id,versao_documento_id,analista_id,renda_centavos,conferida_em,invalidada_em) VALUES ($1,$2,3,500000,$3,$3)',
    [id, versaoRenda, new Date(instante)],
  );
  const semRendaAposInvalidar = await request(app.getHttpServer())
    .post(rotaCampo)
    .set('Origin', origem)
    .set('Cookie', sessaoB.cookie)
    .set('X-CSRF-Token', sessaoB.csrf)
    .send({ campo: 'RENDA_COMPROVADA' })
    .expect(409);
  assert.equal(semRendaAposInvalidar.body.codigo, 'SEM_RENDA_COMPROVADA');
  assert.equal(
    (await consultar().expect(200)).body.rendaComprovadaMascarada,
    null,
  );
  const outraChave = 'a0b0caef-2b47-4ced-82db-42b2be4c8089';
  const outroRg = await upload(
    sessaoB,
    'IDENTIDADE',
    pdf,
    'outro-rg.pdf',
    false,
    outraChave,
  ).expect(201);
  const outraRenda = await upload(
    sessaoB,
    'RENDA',
    pdf,
    'outra-renda.pdf',
    false,
    outraChave,
  ).expect(201);
  const outroPedido = await registrar(sessaoB, {
    chaveEnvio: outraChave,
    modalidade: 'PESSOAL',
    valorCentavos: 3000000,
    parcelas: 24,
    finalidade: 'Outra finalidade fictícia',
    versaoModalidade: 1,
    rendaDeclaradaCentavos: 400000,
    identidade: { tipo: 'RG', referencias: [outroRg.body.referencia] },
    renda: { tipo: 'HOLERITE', referencias: [outraRenda.body.referencia] },
  }).expect(201);
  const outroArquivo = (
    await admin.query(
      'SELECT id FROM app.arquivo WHERE solicitacao_id=$1 ORDER BY id LIMIT 1',
      [outroPedido.body.id],
    )
  ).rows[0].id;
  await request(app.getHttpServer())
    .get(`/api/v1/solicitacoes/${id}/arquivos/${outroArquivo}`)
    .set('Cookie', sessaoB.cookie)
    .expect(404);
  const dado = await revelar().expect(200);
  assert.equal(dado.body.cpf, usuarios[1].cpf);
  const abertoResponsavel = await abrir().expect(200);
  assert.equal(abertoResponsavel.headers['cache-control'], 'no-store');
  const detalheResponsavel = await request(app.getHttpServer())
    .get(`/api/v1/solicitacoes/${id}`)
    .set('Cookie', sessaoAnalista.cookie)
    .expect(200);
  validarContrato('S03', detalheResponsavel);
  assert.equal(detalheResponsavel.body.visao, 'RESPONSAVEL');
  const acessos = await admin.query(
    'SELECT acao FROM app.acesso_restrito WHERE solicitacao_id=$1 ORDER BY id',
    [id],
  );
  assert.deepEqual(
    acessos.rows.map((r) => r.acao),
    ['REVELACAO', 'LEITURA_ARQUIVO'],
  );
  await admin.query('BEGIN');
  let pendenteAcesso;
  let bloqueada = false;
  try {
    await admin.query(
      'UPDATE app.solicitacao SET responsavel_id=NULL WHERE id=$1',
      [id],
    );
    pendenteAcesso = revelar().then((r) => r);
    const limite = Date.now() + 5000;
    while (Date.now() < limite) {
      const espera = await admin.query(
        "SELECT count(*) AS n FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND pid <> pg_backend_pid()",
      );
      if (Number(espera.rows[0].n) > 0) {
        bloqueada = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  } finally {
    await admin.query('COMMIT');
  }
  const depoisTransferencia = await pendenteAcesso;
  assert.equal(bloqueada, true, 'leitura deve aguardar a transferência');
  assert.equal(depoisTransferencia.status, 403);
  const origemEvento = (
    await admin.query(
      'SELECT id FROM app.evento_auditoria WHERE solicitacao_id=$1 AND sequencia=1',
      [id],
    )
  ).rows[0].id;
  const transicao = (
    await admin.query(
      `INSERT INTO app.evento_auditoria (solicitacao_id,autor_id,sequencia,tipo,status_anterior,novo_status,ocorrido_em,tipo_autor,perfil_autor,versao_pedido)
    VALUES ($1,2,2,'TRANSICAO','SOLICITADA','EM_ANALISE',$2,'USUARIO','CLIENTE',2) RETURNING id`,
      [id, new Date(instante + 1000)],
    )
  ).rows[0].id;
  await admin.query(
    `INSERT INTO app.evento_auditoria (solicitacao_id,autor_id,sequencia,tipo,status_anterior,novo_status,ocorrido_em,tipo_autor,perfil_autor,versao_pedido)
    VALUES ($1,2,3,'TRANSICAO','EM_ANALISE','PENDENTE_DOCUMENTACAO',$2,'USUARIO','CLIENTE',3)`,
    [id, new Date(instante - 1000)],
  );
  await admin.query(
    `INSERT INTO app.evento_auditoria (solicitacao_id,autor_id,original_id,sequencia,tipo,ocorrido_em,tipo_autor,perfil_autor,observacao_auditoria,versao_pedido)
    VALUES ($1,2,$2,4,'RETIFICACAO',$3,'USUARIO','CLIENTE','Correção fictícia',4)`,
    [id, transicao, new Date(instante)],
  );
  const cronologia = (await consultar().expect(200)).body.cronologia;
  assert.deepEqual(
    cronologia.map((e) => e.status),
    ['SOLICITADA', 'EM_ANALISE', 'PENDENTE_DOCUMENTACAO'],
  );
  assert.ok(
    Date.parse(cronologia[1].ocorridoEm) > Date.parse(cronologia[2].ocorridoEm),
  );
  assert.ok(origemEvento);
  await admin.query(
    "UPDATE app.solicitacao SET status='APROVADA' WHERE id=$1",
    [id],
  );
  const evento = (
    await admin.query(
      'SELECT id FROM app.evento_auditoria WHERE solicitacao_id=$1 ORDER BY id LIMIT 1',
      [id],
    )
  ).rows[0].id;
  await admin.query(
    "INSERT INTO app.decisao (solicitacao_id,evento_id,risco_decidido,excecao_documental) VALUES ($1,$2,'MEDIO',false)",
    [id, evento],
  );
  await admin.query(
    'INSERT INTO app.proposta (solicitacao_id,valor_centavos,taxa_mensal_bps,prazo_meses,parcela_regular_centavos,ultima_parcela_centavos,total_centavos,vence_em) VALUES ($1,3000000,100,24,141220,141231,3389291,$2)',
    [id, new Date(instante)],
  );
  const vencida = await consultar().expect(200);
  assert.equal(vencida.body.proposta.vencida, true);
  assert.equal(vencida.body.podeComentar, false);
  await admin.query(
    'UPDATE app.proposta SET vence_em=$2 WHERE solicitacao_id=$1',
    [id, new Date(instante + 1)],
  );
  const vigente = await consultar().expect(200);
  assert.equal(vigente.body.proposta.vencida, false);
  assert.equal(vigente.body.podeComentar, true);
});

test('falha de Storage não expõe conteúdo da exceção em resposta nem logs', async () => {
  const guardarOriginal = storage.guardar;
  const warnOriginal = console.warn;
  const errorOriginal = console.error;
  const logs = [];
  const marcador = 'detalhe-storage-ficticio-sensivel';
  const { StorageSupabase } = apiRequire(
    './src/modules/solicitacoes/infra/storage.ts',
  );
  const indisponivel = new StorageSupabase(
    'https://storage.example.test',
    'credencial-ficticia',
    async () => {
      throw new Error(marcador);
    },
  );
  storage.guardar = (...argumentos) => indisponivel.guardar(...argumentos);
  console.warn = (...partes) => logs.push(partes);
  console.error = (...partes) => logs.push(partes);
  try {
    const resposta = await upload(
      sessaoB,
      'IDENTIDADE',
      Buffer.from('%PDF-1.7'),
      'nome-privado-ficticio.pdf',
    ).expect(503);
    assert.equal(resposta.body.codigo, 'SERVICO_INDISPONIVEL');
    assert.ok(logs.length > 0, 'indisponibilidade deve ser registrada');
    const texto = JSON.stringify({ corpo: resposta.body, logs });
    for (const segredo of [
      marcador,
      usuarios[1].cpf,
      'nome-privado-ficticio.pdf',
      chave,
    ])
      assert.ok(!texto.includes(segredo));
  } finally {
    storage.guardar = guardarOriginal;
    console.warn = warnOriginal;
    console.error = errorOriginal;
  }
});

test('S02 mantém total real e lista vazia em página muito além do fim', async () => {
  await admin.query(
    `INSERT INTO app.solicitacao (cliente_id,modalidade_versao_id,valor_centavos,prazo_meses,finalidade,renda_declarada_centavos,maior_parcela_centavos,alerta_inicial,chave_envio_inicial,resumo_envio_inicial,enviada_em)
    SELECT 2,id,100000,6,'Finalidade fictícia',400000,18000,false,'a0b0caef-2b47-4ced-82db-42b2be4c8088','resumo-ficticio',$1 FROM app.modalidade_versao WHERE codigo='PESSOAL' AND versao=1`,
    [new Date(instante)],
  );
  const total = Number(
    (
      await admin.query(
        'SELECT count(*) FROM app.solicitacao WHERE cliente_id=2',
      )
    ).rows[0].count,
  );
  assert.ok(total > 0);
  const resposta = await request(app.getHttpServer())
    .get('/api/v1/minhas-solicitacoes?pagina=999999999999999999999&tamanho=20')
    .set('Cookie', sessaoB.cookie)
    .expect(200);
  validarContrato('S02', resposta);
  assert.deepEqual(resposta.body.itens, []);
  assert.equal(resposta.body.total, total);
});

test('S01 compara versão, tipo e conteúdo, normaliza UUID e preserva replay com catálogo e Storage indisponíveis', async () => {
  instante += 60_001;
  const chaveUsada = 'abcdefab-2b47-4ced-82db-42b2be4c808a';
  const pdf = Buffer.from('%PDF-1.7\nconteúdo A');
  const outroPdf = Buffer.from('%PDF-1.7\nconteúdo B');
  const rg = await upload(
    sessaoB,
    'IDENTIDADE',
    pdf,
    'rg.pdf',
    false,
    chaveUsada,
  ).expect(201);
  const renda = await upload(
    sessaoB,
    'RENDA',
    pdf,
    'renda.pdf',
    false,
    chaveUsada,
  ).expect(201);
  const diferente = await upload(
    sessaoB,
    'IDENTIDADE',
    outroPdf,
    'novo.pdf',
    false,
    chaveUsada,
  ).expect(201);
  const corpo = {
    chaveEnvio: chaveUsada.toUpperCase(),
    modalidade: 'PESSOAL',
    valorCentavos: 3000000,
    parcelas: 24,
    finalidade: 'Reforma fictícia',
    versaoModalidade: 1,
    rendaDeclaradaCentavos: 400000,
    identidade: { tipo: 'RG', referencias: [rg.body.referencia] },
    renda: { tipo: 'HOLERITE', referencias: [renda.body.referencia] },
  };
  const criado = await registrar(sessaoB, corpo).expect(201);
  const repeticao = await registrar(sessaoB, {
    ...corpo,
    chaveEnvio: chaveUsada,
  }).expect(200);
  assert.deepEqual(repeticao.body, criado.body);
  for (const variacao of [
    { ...corpo, versaoModalidade: 2 },
    {
      ...corpo,
      identidade: { tipo: 'CNH', referencias: [rg.body.referencia] },
    },
    {
      ...corpo,
      identidade: { tipo: 'RG', referencias: [diferente.body.referencia] },
    },
  ])
    assert.equal(
      (await registrar(sessaoB, variacao).expect(409)).body.codigo,
      'CHAVE_REUTILIZADA',
    );
  await admin.query(
    "INSERT INTO app.modalidade_versao (codigo,nome,versao,taxa_mensal_bps,vigente_desde) VALUES ('PESSOAL','Crédito pessoal',2,200,$1)",
    [new Date(instante)],
  );
  const chaveNova = 'abcdefab-2b47-4ced-82db-42b2be4c808b';
  const anteriores = new Set(objetos.keys());
  const novaIdentidade = await upload(
    sessaoB,
    'IDENTIDADE',
    pdf,
    'nova.pdf',
    false,
    chaveNova,
  ).expect(201);
  const novaRenda = await upload(
    sessaoB,
    'RENDA',
    pdf,
    'nova-renda.pdf',
    false,
    chaveNova,
  ).expect(201);
  const rendaErrada = await upload(
    sessaoB,
    'RENDA',
    outroPdf,
    'categoria-errada.pdf',
    false,
    chaveNova,
  ).expect(201);
  const novosObjetos = [...objetos.keys()].filter((k) => !anteriores.has(k));
  const novo = {
    ...corpo,
    chaveEnvio: chaveNova,
    identidade: { tipo: 'RG', referencias: [novaIdentidade.body.referencia] },
    renda: { tipo: 'HOLERITE', referencias: [novaRenda.body.referencia] },
  };
  const mudou = await registrar(sessaoB, novo).expect(409);
  validarContrato('S01', mudou);
  assert.equal(mudou.body.codigo, 'CATALOGO_ALTERADO');
  assert.equal(mudou.body.novaSimulacao.versaoModalidade, 2);
  assert.equal(
    (await registrar(sessaoB, { ...novo, modalidade: 'VEICULOS' }).expect(422))
      .body.codigo,
    'MODALIDADE_INDISPONIVEL',
  );
  const atualizado = { ...novo, versaoModalidade: 2 };
  for (const variacao of [
    {
      ...atualizado,
      identidade: { tipo: 'RG', referencias: [rendaErrada.body.referencia] },
    },
  ]) {
    const r = await registrar(sessaoB, variacao).expect(422);
    validarContrato('S01', r);
    assert.equal(r.body.codigo, 'EVIDENCIA_INVALIDA');
  }
  const salvo = objetos.get(novosObjetos[0]);
  objetos.delete(novosObjetos[0]);
  assert.equal(
    (await registrar(sessaoB, atualizado).expect(422)).body.codigo,
    'EVIDENCIA_INVALIDA',
  );
  objetos.set(novosObjetos[0], { ...salvo, bytes: Buffer.from('%PDF-1.7X') });
  assert.equal(
    (await registrar(sessaoB, atualizado).expect(422)).body.codigo,
    'EVIDENCIA_INVALIDA',
  );
  objetos.set(novosObjetos[0], salvo);
  const tamanhoOriginal = storage.tamanho;
  storage.tamanho = async () => {
    throw new Error('storage-indisponivel-ficticio');
  };
  try {
    const replay = await registrar(sessaoB, {
      ...corpo,
      chaveEnvio: chaveUsada,
    }).expect(200);
    assert.deepEqual(replay.body, criado.body);
  } finally {
    storage.tamanho = tamanhoOriginal;
  }
  instante += 30 * 60 * 1000;
  storage.tamanho = async () => {
    throw new Error('storage-indisponivel-ficticio');
  };
  try {
    const replayExpirado = await registrar(sessaoB, {
      ...corpo,
      chaveEnvio: chaveUsada,
    }).expect(200);
    assert.deepEqual(replayExpirado.body, criado.body);
  } finally {
    storage.tamanho = tamanhoOriginal;
  }
  const expirada = await registrar(sessaoB, atualizado).expect(409);
  validarContrato('S01', expirada);
  assert.equal(expirada.body.codigo, 'REFERENCIA_EXPIRADA');
  assert.deepEqual(expirada.body.erros.map((e) => e.campo).sort(), [
    'identidade.referencias[0]',
    'renda.referencias[0]',
  ]);
});

test('S01 preserva posição e instante de três arquivos na ordem confirmada; S12 ignora texto extra', async () => {
  instante += 60_001;
  await admin.query(
    "INSERT INTO app.modalidade_versao (codigo,nome,versao,taxa_mensal_bps,vigente_desde) VALUES ('PESSOAL','Crédito pessoal',2,200,$1) ON CONFLICT DO NOTHING",
    [new Date(instante)],
  );
  const chaveUsada = 'abcdefab-2b47-4ced-82db-42b2be4c808c';
  const pdf = Buffer.from('%PDF-1.7');
  const primeiroEm = instante;
  const primeiro = await request(app.getHttpServer())
    .post('/api/v1/arquivos-temporarios')
    .set('Origin', origem)
    .set('Cookie', sessaoB.cookie)
    .set('X-CSRF-Token', sessaoB.csrf)
    .field('destino', 'INICIAL')
    .field('chaveEnvio', chaveUsada)
    .field('categoria', 'IDENTIDADE')
    .field('textoExtra', 'descartado')
    .attach('arquivo', pdf, {
      filename: 'primeiro.pdf',
      contentType: 'application/pdf',
    })
    .expect(201);
  instante += 1000;
  const segundoEm = instante;
  const segundo = await upload(
    sessaoB,
    'IDENTIDADE',
    pdf,
    'segundo.pdf',
    false,
    chaveUsada,
  ).expect(201);
  instante += 1000;
  const terceiroEm = instante;
  const terceiro = await upload(
    sessaoB,
    'IDENTIDADE',
    pdf,
    'terceiro.pdf',
    false,
    chaveUsada,
  ).expect(201);
  const renda = await upload(
    sessaoB,
    'RENDA',
    pdf,
    'renda.pdf',
    false,
    chaveUsada,
  ).expect(201);
  const criado = await registrar(sessaoB, {
    chaveEnvio: chaveUsada,
    modalidade: 'PESSOAL',
    valorCentavos: 3000000,
    parcelas: 24,
    finalidade: 'Reforma fictícia',
    versaoModalidade: 2,
    rendaDeclaradaCentavos: 400000,
    identidade: {
      tipo: 'RG',
      referencias: [
        terceiro.body.referencia,
        primeiro.body.referencia,
        segundo.body.referencia,
      ],
    },
    renda: { tipo: 'HOLERITE', referencias: [renda.body.referencia] },
  }).expect(201);
  const arquivos = await admin.query(
    `SELECT a.posicao,a.nome_original,a.enviado_em FROM app.arquivo a JOIN app.versao_documento v ON v.id=a.versao_id JOIN app.documento d ON d.id=v.documento_id WHERE a.solicitacao_id=$1 AND d.categoria='IDENTIDADE' ORDER BY a.posicao`,
    [criado.body.id],
  );
  assert.deepEqual(
    arquivos.rows.map((a) => [
      a.posicao,
      a.nome_original,
      a.enviado_em.getTime(),
    ]),
    [
      [1, 'terceiro.pdf', terceiroEm],
      [2, 'primeiro.pdf', primeiroEm],
      [3, 'segundo.pdf', segundoEm],
    ],
  );
});

test('varredura única das seis operações não encontra marcadores privados nos logs', async () => {
  instante += 60_001;
  const chaveUsada = 'abcdefab-2b47-4ced-82db-42b2be4c808d';
  const nome = 'nome-privado-ficticio.pdf';
  const finalidade = 'finalidade-privada-ficticia';
  const pdf = Buffer.from('%PDF-1.7');
  const logs = [];
  const originais = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
  };
  for (const nivel of Object.keys(originais))
    console[nivel] = (...partes) => logs.push(partes);
  const guardarOriginal = storage.guardar;
  try {
    const rg = await upload(
      sessaoB,
      'IDENTIDADE',
      pdf,
      nome,
      false,
      chaveUsada,
    ).expect(201);
    const renda = await upload(
      sessaoB,
      'RENDA',
      pdf,
      nome,
      false,
      chaveUsada,
    ).expect(201);
    const criado = await registrar(sessaoB, {
      chaveEnvio: chaveUsada,
      modalidade: 'PESSOAL',
      valorCentavos: 3000000,
      parcelas: 24,
      finalidade,
      versaoModalidade: 2,
      rendaDeclaradaCentavos: 987654,
      identidade: { tipo: 'RG', referencias: [rg.body.referencia] },
      renda: { tipo: 'HOLERITE', referencias: [renda.body.referencia] },
    }).expect(201);
    const id = criado.body.id;
    const lista = await request(app.getHttpServer())
      .get('/api/v1/minhas-solicitacoes')
      .set('Cookie', sessaoB.cookie)
      .expect(200);
    const detalhe = await request(app.getHttpServer())
      .get(`/api/v1/solicitacoes/${id}`)
      .set('Cookie', sessaoB.cookie)
      .expect(200);
    await request(app.getHttpServer())
      .post(`/api/v1/solicitacoes/${id}/revelacoes`)
      .set('Origin', origem)
      .set('Cookie', sessaoB.cookie)
      .set('X-CSRF-Token', sessaoB.csrf)
      .send({ campo: 'CPF' })
      .expect(200);
    const arquivoId =
      detalhe.body.documentos[0].versoes[0].arquivos[0].arquivoId;
    await request(app.getHttpServer())
      .get(`/api/v1/solicitacoes/${id}/arquivos/${arquivoId}`)
      .set('Cookie', sessaoB.cookie)
      .expect(200);
    const chaves = (
      await admin.query(
        'SELECT objeto_storage FROM app.arquivo WHERE solicitacao_id=$1',
        [id],
      )
    ).rows.map((r) => r.objeto_storage);
    const falhas = [];
    for (const [metodo, rota] of [
      ['post', '/api/v1/arquivos-temporarios'],
      ['post', '/api/v1/solicitacoes'],
      ['get', '/api/v1/minhas-solicitacoes'],
      ['get', `/api/v1/solicitacoes/${id}`],
      ['post', `/api/v1/solicitacoes/${id}/revelacoes`],
      ['get', `/api/v1/solicitacoes/${id}/arquivos/${arquivoId}`],
    ])
      falhas.push(
        (await request(app.getHttpServer())[metodo](rota).expect(401)).body,
      );
    const { StorageSupabase } = apiRequire(
      './src/modules/solicitacoes/infra/storage.ts',
    );
    const indisponivel = new StorageSupabase(
      'https://storage.example.test',
      'credencial-ficticia',
      async () => {
        throw new Error('detalhe-privado-ficticio');
      },
    );
    storage.guardar = (...args) => indisponivel.guardar(...args);
    await upload(sessaoB, 'IDENTIDADE', pdf, nome, false, chaveUsada).expect(
      503,
    );
    assert.ok(logs.length > 0);
    const saida = inspect(logs, { depth: null, maxArrayLength: null });
    for (const segredo of [
      usuarios[1].cpf,
      usuarios[1].nome,
      '987654',
      nome,
      finalidade,
      chaveUsada,
      rg.body.referencia,
      renda.body.referencia,
      ...chaves,
      'detalhe-privado-ficticio',
    ])
      assert.ok(
        !saida.includes(segredo),
        'logs não podem conter marcadores privados',
      );
    const respostas = JSON.stringify([
      criado.body,
      lista.body,
      detalhe.body,
      ...falhas,
    ]);
    for (const segredo of [
      usuarios[1].cpf,
      '987654',
      chaveUsada,
      rg.body.referencia,
      renda.body.referencia,
      ...chaves,
      'alertaInicial',
      'risco',
    ])
      assert.ok(
        !respostas.includes(segredo),
        'respostas comuns não podem conter dados protegidos',
      );
  } finally {
    storage.guardar = guardarOriginal;
    Object.assign(console, originais);
  }
});

test('upload interrompido não registra falha HTTP 500', async () => {
  const servidor = app.getHttpServer();
  await new Promise((resolve, reject) =>
    servidor.listen(0, '127.0.0.1', (erro) =>
      erro ? reject(erro) : resolve(),
    ),
  );
  const logs = [];
  const originalErro = console.error;
  const originalWarn = console.warn;
  console.error = (...partes) => logs.push(partes);
  console.warn = (...partes) => logs.push(partes);
  try {
    const req = requisicaoHttp({
      host: '127.0.0.1',
      port: servidor.address().port,
      method: 'POST',
      path: '/api/v1/arquivos-temporarios',
      headers: {
        Origin: origem,
        Cookie: sessaoB.cookie,
        'X-CSRF-Token': sessaoB.csrf,
        'Content-Type': 'multipart/form-data; boundary=ficticio',
        'Content-Length': '1000000',
      },
    });
    req.on('error', () => {});
    req.write(
      '--ficticio\r\nContent-Disposition: form-data; name="arquivo"; filename="interrompido.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.7',
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    req.destroy();
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.ok(!JSON.stringify(logs).includes('Falha HTTP 500'));
  } finally {
    console.error = originalErro;
    console.warn = originalWarn;
    await new Promise((resolve) => servidor.close(resolve));
  }
});

test('S02 usa a mesma fotografia para total e itens apesar de inserção entre as leituras', async () => {
  const { criarPrisma } = apiRequire('./src/infra/prisma.ts');
  const { ConsultasPrisma } = apiRequire(
    './src/modules/solicitacoes/infra/consultas-prisma.ts',
  );
  const inserir = async (chaveUsada) =>
    (
      await admin.query(
        `INSERT INTO app.solicitacao (cliente_id,modalidade_versao_id,valor_centavos,prazo_meses,finalidade,renda_declarada_centavos,maior_parcela_centavos,alerta_inicial,chave_envio_inicial,resumo_envio_inicial,enviada_em)
    SELECT 2,id,100000,6,'Finalidade fictícia',400000,18000,false,$1,'resumo-ficticio',$2 FROM app.modalidade_versao WHERE codigo='PESSOAL' AND versao=1 RETURNING id`,
        [chaveUsada, new Date(instante)],
      )
    ).rows[0].id;
  await inserir('abcdefab-2b47-4ced-82db-42b2be4c808e');
  const prisma = criarPrisma(container.apiUrl);
  let inserido,
    chamadas = 0;
  const estendido = prisma.$extends({
    query: {
      solicitacao: {
        async count({ args, query }) {
          const total = await query(args);
          chamadas++;
          inserido = await inserir('abcdefab-2b47-4ced-82db-42b2be4c808f');
          return total;
        },
      },
    },
  });
  try {
    const antes = Number(
      (
        await admin.query(
          'SELECT count(*) FROM app.solicitacao WHERE cliente_id=2',
        )
      ).rows[0].count,
    );
    const resultado = await new ConsultasPrisma(estendido).listar('2', 1, 100);
    assert.equal(chamadas, 1, 'a inserção precisa ocorrer entre as consultas');
    assert.equal(resultado.total, antes);
    assert.equal(resultado.itens.length, antes);
    assert.ok(!resultado.itens.some((item) => item.id === String(inserido)));
    assert.equal(
      Number(
        (
          await admin.query(
            'SELECT count(*) FROM app.solicitacao WHERE cliente_id=2',
          )
        ).rows[0].count,
      ),
      antes + 1,
    );
  } finally {
    await prisma.$disconnect();
  }
});

test('S03 conserva a mesma fotografia após atualização entre as leituras', async () => {
  const { criarPrisma } = apiRequire('./src/infra/prisma.ts');
  const { ConsultasPrisma } = apiRequire(
    './src/modules/solicitacoes/infra/consultas-prisma.ts',
  );
  const criado = (
    await admin.query(
      `INSERT INTO app.solicitacao (cliente_id,modalidade_versao_id,valor_centavos,prazo_meses,finalidade,renda_declarada_centavos,maior_parcela_centavos,alerta_inicial,chave_envio_inicial,resumo_envio_inicial,enviada_em)
    SELECT 2,id,100000,6,'Finalidade fictícia',400000,18000,false,'abcdefab-2b47-4ced-82db-42b2be4c8090','resumo-ficticio',$1 FROM app.modalidade_versao WHERE codigo='PESSOAL' AND versao=1 RETURNING id`,
      [new Date(instante)],
    )
  ).rows[0].id;
  await admin.query(
    `INSERT INTO app.evento_auditoria (solicitacao_id,autor_id,sequencia,tipo,novo_status,ocorrido_em,tipo_autor,perfil_autor,versao_pedido)
    VALUES ($1,2,1,'CRIACAO','SOLICITADA',$2,'USUARIO','CLIENTE',1)`,
    [criado, new Date(instante)],
  );
  const prisma = criarPrisma(container.apiUrl);
  let atualizacoes = 0;
  const estendido = prisma.$extends({
    query: {
      solicitacao: {
        async findUnique({ args, query }) {
          const linha = await query(args);
          await admin.query(
            "UPDATE app.solicitacao SET status='EM_ANALISE' WHERE id=$1",
            [criado],
          );
          atualizacoes++;
          return linha;
        },
      },
    },
  });
  try {
    const resultado = await new ConsultasPrisma(estendido).detalhe(
      String(criado),
      '2',
    );
    assert.equal(
      atualizacoes,
      1,
      'a atualização precisa ocorrer entre as consultas',
    );
    assert.equal(resultado.dados.status, 'SOLICITADA');
    assert.equal(
      (
        await admin.query('SELECT status FROM app.solicitacao WHERE id=$1', [
          criado,
        ])
      ).rows[0].status,
      'EM_ANALISE',
    );
  } finally {
    await prisma.$disconnect();
  }
});

test('S02 e S03 devolvem 503 quando o PostgreSQL está desligado', async () => {
  await admin.end();
  admin = undefined;
  await container.stop();
  container = undefined;
  for (const [caso, rota] of [
    ['S02', '/api/v1/minhas-solicitacoes'],
    ['S03', '/api/v1/solicitacoes/1'],
  ]) {
    const r = await request(app.getHttpServer())
      .get(rota)
      .set('Cookie', sessaoB.cookie)
      .expect(503);
    validarContrato(caso, r);
    assert.equal(r.body.codigo, 'SERVICO_INDISPONIVEL');
  }
});
