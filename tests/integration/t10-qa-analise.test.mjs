import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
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
let instante = Date.parse('2026-01-01T09:00:00.000Z');
let relogioAvanca = false;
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
usuarios.push({
  ...usuarios[2],
  id: 4n,
  authId: '00000000-0000-4000-8000-000000000077',
  cadastroRef: '00000000-0000-4000-8000-000000000078',
  nome: 'Outro analista fictício',
  cpf: '11144477735',
  emailNormalizado: 'outro@example.test',
});
let container, admin, app, sessaoA, sessaoAnalista, sessaoOutro;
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
    relogio: {
      agora: () => {
        if (relogioAvanca) {
          instante += 1000;
        }
        return instante;
      },
      dataEmSaoPaulo: () => '2026-01-01',
    },
    identidade: {
      repositorio: new RepositorioMemoria(usuarios),
      auth: {
        autenticarNoProvedor: async ({ email }) => ({
          tipo: 'sucesso',
          authId: usuarios.find((u) => u.emailNormalizado === email).authId,
          tokens: {
            accessToken: 'acesso-ficticio',
            refreshToken: 'refresh-ficticio',
            expiraEm: instante + 86400000,
          },
        }),
      },
    },
    solicitacoes: { storage, agendarLimpeza: false },
  });
  sessaoA = await login('a@example.test');
  sessaoAnalista = await login('analista@example.test');
  sessaoOutro = await login('outro@example.test');
});
after(async () => {
  await app?.close();
  await admin?.end();
  await container?.stop();
});

async function criarPedido() {
  const { rows } = await admin.query(
    `INSERT INTO app.solicitacao
    (cliente_id,modalidade_versao_id,valor_centavos,prazo_meses,finalidade,renda_declarada_centavos,maior_parcela_centavos,alerta_inicial,chave_envio_inicial,resumo_envio_inicial,enviada_em)
    SELECT 1,id,100000,6,'Finalidade fictícia',400000,18000,false,gen_random_uuid(),'resumo-ficticio',$1
    FROM app.modalidade_versao WHERE codigo='PESSOAL' AND versao=1 RETURNING id`,
    [new Date(instante)],
  );
  return String(rows[0].id);
}
function gravar(sessao, id, operacao, corpo) {
  return request(app.getHttpServer())
    .post(`/api/v1/solicitacoes/${id}/${operacao}`)
    .set('Origin', origem)
    .set('Cookie', sessao.cookie)
    .set('X-CSRF-Token', sessao.csrf)
    .send(corpo);
}
async function registrarCriacao(id) {
  await admin.query(
    "INSERT INTO app.evento_auditoria (solicitacao_id,autor_id,sequencia,tipo,novo_status,ocorrido_em,tipo_autor,perfil_autor,versao_pedido) VALUES ($1,1,1,'CRIACAO','SOLICITADA',$2,'USUARIO','CLIENTE',1)",
    [id, new Date(instante)],
  );
}

test('S07 inicia uma única transição e um intervalo para o responsável', async () => {
  const id = await criarPedido();
  await registrarCriacao(id);
  const atribuido = await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  assert.equal(atribuido.body.versao, 2);
  const antes = await admin.query(
    'SELECT count(*)::int AS n FROM app.intervalo_analise WHERE solicitacao_id=$1',
    [id],
  );
  assert.equal(antes.rows[0].n, 0);
  const resposta = await gravar(sessaoAnalista, id, 'analise/inicio', {
    versao: 2,
  }).expect(200);
  validarContrato('S07', resposta);
  assert.equal(resposta.body.id, id);
  assert.equal(resposta.body.versao, 3);
  assert.equal(resposta.body.status, 'EM_ANALISE');
  const intervalos = await admin.query(
    'SELECT analista_id, iniciado_em, encerrado_em FROM app.intervalo_analise WHERE solicitacao_id=$1',
    [id],
  );
  assert.equal(intervalos.rows.length, 1);
  assert.equal(intervalos.rows[0].analista_id, '3');
  assert.equal(intervalos.rows[0].encerrado_em, null);
  const eventos = await admin.query(
    "SELECT tipo, status_anterior, novo_status, ocorrido_em, versao_pedido FROM app.evento_auditoria WHERE solicitacao_id=$1 AND tipo='TRANSICAO'",
    [id],
  );
  assert.equal(eventos.rows.length, 1);
  assert.equal(eventos.rows[0].tipo, 'TRANSICAO');
  assert.equal(eventos.rows[0].status_anterior, 'SOLICITADA');
  assert.equal(eventos.rows[0].novo_status, 'EM_ANALISE');
  assert.equal(eventos.rows[0].versao_pedido, 3);
  assert.equal(
    eventos.rows[0].ocorrido_em.getTime(),
    intervalos.rows[0].iniciado_em.getTime(),
  );
});

test('S07 concorrente disputa o bloqueio do pedido e cria apenas um intervalo', async () => {
  const id = await criarPedido();
  await registrarCriacao(id);
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  const vigia = new pg.Client({ connectionString: container.adminUrl });
  await vigia.connect();
  await admin.query('BEGIN');
  await admin.query('SELECT id FROM app.solicitacao WHERE id=$1 FOR UPDATE', [
    id,
  ]);
  const tentativas = [1, 2].map(() =>
    gravar(sessaoAnalista, id, 'analise/inicio', { versao: 2 }).then((r) => r),
  );
  let bloqueadas = 0;
  try {
    const limite = Date.now() + 3000;
    while (Date.now() < limite) {
      const r = await vigia.query(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND query ILIKE '%FOR UPDATE%' AND pid <> pg_backend_pid()",
      );
      bloqueadas = r.rows[0].n;
      if (bloqueadas >= 2) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  } finally {
    await admin.query('COMMIT');
    await vigia.end();
  }
  const respostas = await Promise.all(tentativas);
  assert.ok(bloqueadas >= 2, 'as duas requisições devem disputar o bloqueio');
  assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    respostas.find((r) => r.status === 409).body.codigo,
    'ESTADO_INVALIDO',
  );
  const intervalos = await admin.query(
    'SELECT count(*)::int AS n FROM app.intervalo_analise WHERE solicitacao_id=$1',
    [id],
  );
  assert.equal(intervalos.rows[0].n, 1);
  const eventos = await admin.query(
    "SELECT count(*)::int AS n FROM app.evento_auditoria WHERE solicitacao_id=$1 AND tipo='TRANSICAO'",
    [id],
  );
  assert.equal(eventos.rows[0].n, 1);
});

test('S08 e S09 preservam tempo ativo e recusam pausa atrasada', async () => {
  const id = await criarPedido();
  await registrarCriacao(id);
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  instante = Date.parse('2026-01-01T09:00:00.000Z');
  const inicio = await gravar(sessaoAnalista, id, 'analise/inicio', {
    versao: 2,
  }).expect(200);
  const primeiro = inicio.body.intervalo.intervaloId;
  instante = Date.parse('2026-01-01T09:12:00.000Z');
  const pausa = await gravar(sessaoAnalista, id, 'analise/pausas', {
    intervaloId: primeiro,
  }).expect(200);
  validarContrato('S08', pausa);
  assert.equal(pausa.body.tempoAtivoMs, 720000);
  instante = Date.parse('2026-01-01T09:42:00.000Z');
  const retomada = await gravar(sessaoAnalista, id, 'analise/retomadas', {
    intervaloId: primeiro,
  }).expect(200);
  validarContrato('S09', retomada);
  assert.equal(retomada.body.tempoAtivoMs, 720000);
  const atrasada = await gravar(sessaoAnalista, id, 'analise/pausas', {
    intervaloId: primeiro,
  }).expect(409);
  assert.equal(atrasada.body.codigo, 'INTERVALO_ALTERADO');
  instante = Date.parse('2026-01-01T09:50:00.000Z');
  const detalhe = await request(app.getHttpServer())
    .get(`/api/v1/solicitacoes/${id}`)
    .set('Cookie', sessaoAnalista.cookie)
    .expect(200);
  assert.equal(detalhe.body.relogio.tempoAtivoMs, 1200000);
  instante = Date.parse('2026-01-01T10:00:00.000Z');
  const final = await gravar(sessaoAnalista, id, 'analise/pausas', {
    intervaloId: retomada.body.intervalo.intervaloId,
  }).expect(200);
  assert.equal(final.body.tempoAtivoMs, 1800000);
});

async function documentoRenda(id) {
  const documento = (
    await admin.query(
      "INSERT INTO app.documento (solicitacao_id,categoria,descricao) VALUES ($1,'RENDA','Renda fictícia') RETURNING id",
      [id],
    )
  ).rows[0].id;
  const versao = (
    await admin.query(
      "INSERT INTO app.versao_documento (solicitacao_id,documento_id,titular_id,numero,tipo_documento,confirmada_em,chave_idempotencia,resumo_conteudo,resultado_confirmacao) VALUES ($1,$2,1,1,'HOLERITE',$3,gen_random_uuid(),'resumo','{}') RETURNING id",
      [id, documento, new Date(instante)],
    )
  ).rows[0].id;
  await admin.query(
    "INSERT INTO app.arquivo (solicitacao_id,versao_id,posicao,objeto_storage,nome_original,tipo_mime,tamanho_bytes,enviado_em) VALUES ($1,$2,1,$3,'renda.pdf','application/pdf',8,$4)",
    [id, versao, `t10-qa/${id}.pdf`, new Date(instante)],
  );
  return String(versao);
}

test('S10 classifica risco com versão e não escreve em repetição', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  const risco = (corpo) =>
    request(app.getHttpServer())
      .put(`/api/v1/solicitacoes/${id}/risco`)
      .set('Origin', origem)
      .set('Cookie', sessaoAnalista.cookie)
      .set('X-CSRF-Token', sessaoAnalista.csrf)
      .send(corpo);
  const fora = await risco({ versao: 1, risco: 'ALTO' }).expect(409);
  assert.equal(fora.body.codigo, 'ESTADO_INVALIDO');
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE', versao=3 WHERE id=$1",
    [id],
  );
  const alterado = await risco({ versao: 3, risco: 'ALTO' }).expect(200);
  validarContrato('S10', alterado);
  assert.deepEqual(alterado.body, { id, versao: 4, risco: 'ALTO' });
  const antiga = await risco({ versao: 3, risco: 'ALTO' }).expect(409);
  assert.equal(antiga.body.codigo, 'VERSAO_DESATUALIZADA');
  const igual = await risco({ versao: 4, risco: 'ALTO' }).expect(200);
  assert.deepEqual(igual.body, { id, versao: 4, risco: 'ALTO' });
  const eventos = await admin.query(
    'SELECT count(*)::int AS n FROM app.evento_auditoria WHERE solicitacao_id=$1',
    [id],
  );
  assert.equal(eventos.rows[0].n, 0);
});

test('S11 exige justificativa para renda divergente e preserva dados privados na resposta', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE', versao=3 WHERE id=$1",
    [id],
  );
  const versaoDocumentoId = await documentoRenda(id);
  const corpo = {
    versao: 3,
    versaoDocumentoId,
    rendaComprovadaCentavos: 500001,
  };
  const ausente = await gravar(
    sessaoAnalista,
    id,
    'conferencias-renda',
    corpo,
  ).expect(422);
  validarContrato('S11', ausente);
  assert.equal(ausente.body.codigo, 'JUSTIFICATIVA_OBRIGATORIA');
  const justificativa = 'justificativa fictícia e exclusiva';
  const salva = await gravar(sessaoAnalista, id, 'conferencias-renda', {
    ...corpo,
    justificativa,
  }).expect(200);
  validarContrato('S11', salva);
  assert.equal(salva.body.versao, 4);
  assert.equal(salva.body.conferencia.versaoDocumentoId, versaoDocumentoId);
  assert.ok(!JSON.stringify(salva.body).includes(justificativa));
  assert.ok(
    !JSON.stringify(salva.body).includes(String(corpo.rendaComprovadaCentavos)),
  );
  const linhas = await admin.query(
    'SELECT renda_centavos, justificativa, invalidada_em FROM app.conferencia_renda WHERE solicitacao_id=$1',
    [id],
  );
  assert.equal(linhas.rows.length, 1);
  assert.equal(
    Number(linhas.rows[0].renda_centavos),
    corpo.rendaComprovadaCentavos,
  );
  assert.equal(linhas.rows[0].justificativa, justificativa);
  assert.equal(linhas.rows[0].invalidada_em, null);
});

test('S08 fecha apenas o último intervalo e é idempotente após fechamento', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE' WHERE id=$1",
    [id],
  );
  const intervalo = (
    await admin.query(
      'INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em) VALUES ($1,3,$2) RETURNING id',
      [id, new Date(instante - 1000)],
    )
  ).rows[0].id;
  const pausa = await gravar(sessaoAnalista, id, 'analise/pausas', {
    intervaloId: String(intervalo),
  }).expect(200);
  validarContrato('S08', pausa);
  assert.equal(pausa.body.tempoAtivoMs, 1000);
  const antes = (
    await admin.query(
      'SELECT * FROM app.intervalo_analise WHERE solicitacao_id=$1',
      [id],
    )
  ).rows;
  instante += 1000;
  const repetida = await gravar(sessaoAnalista, id, 'analise/pausas', {
    intervaloId: String(intervalo),
  }).expect(200);
  assert.deepEqual(repetida.body, pausa.body);
  assert.deepEqual(
    (
      await admin.query(
        'SELECT * FROM app.intervalo_analise WHERE solicitacao_id=$1',
        [id],
      )
    ).rows,
    antes,
  );
});

test('S09 retoma último intervalo encerrado e recusa nova retomada', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE' WHERE id=$1",
    [id],
  );
  const intervalo = (
    await admin.query(
      "INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em,encerrado_em,motivo_fim) VALUES ($1,3,$2,$3,'PAUSA') RETURNING id",
      [id, new Date(instante - 2000), new Date(instante - 1000)],
    )
  ).rows[0].id;
  const retomada = await gravar(sessaoAnalista, id, 'analise/retomadas', {
    intervaloId: String(intervalo),
  }).expect(200);
  validarContrato('S09', retomada);
  assert.equal(retomada.body.tempoAtivoMs, 1000);
  assert.notEqual(retomada.body.intervalo.intervaloId, String(intervalo));
  const repetida = await gravar(sessaoAnalista, id, 'analise/retomadas', {
    intervaloId: String(intervalo),
  }).expect(409);
  assert.equal(repetida.body.codigo, 'INTERVALO_ALTERADO');
  const aberto = await gravar(sessaoAnalista, id, 'analise/retomadas', {
    intervaloId: retomada.body.intervalo.intervaloId,
  }).expect(409);
  assert.equal(aberto.body.codigo, 'ESTADO_INVALIDO');
});

test('S07 reverte pedido e intervalo se a inserção do evento falha', async () => {
  const id = await criarPedido();
  await registrarCriacao(id);
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  const foto = async () => ({
    pedido: (
      await admin.query('SELECT * FROM app.solicitacao WHERE id=$1', [id])
    ).rows,
    intervalos: (
      await admin.query(
        'SELECT * FROM app.intervalo_analise WHERE solicitacao_id=$1',
        [id],
      )
    ).rows,
    eventos: (
      await admin.query(
        'SELECT * FROM app.evento_auditoria WHERE solicitacao_id=$1',
        [id],
      )
    ).rows,
  });
  const antes = await foto();
  await admin.query(
    "CREATE FUNCTION app.t10_qa_falhar_evento() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha fictícia'; END $$",
  );
  await admin.query(
    'CREATE TRIGGER t10_qa_falhar_evento BEFORE INSERT ON app.evento_auditoria FOR EACH ROW EXECUTE FUNCTION app.t10_qa_falhar_evento()',
  );
  try {
    const resposta = await gravar(sessaoAnalista, id, 'analise/inicio', {
      versao: 2,
    });
    assert.ok(
      resposta.status >= 500,
      `esperava falha transacional, recebeu ${resposta.status}`,
    );
    assert.deepEqual(await foto(), antes);
  } finally {
    await admin.query(
      'DROP TRIGGER t10_qa_falhar_evento ON app.evento_auditoria',
    );
    await admin.query('DROP FUNCTION app.t10_qa_falhar_evento()');
  }
});

test('S11 distingue comprovante substituído de evidência inválida sem revelar o motivo', async () => {
  const id = await criarPedido();
  const outro = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE', versao=3 WHERE id=$1",
    [id],
  );
  const antiga = await documentoRenda(id);
  const outroDocumento = await documentoRenda(outro);
  const documento = (
    await admin.query(
      'SELECT documento_id FROM app.versao_documento WHERE id=$1',
      [antiga],
    )
  ).rows[0].documento_id;
  const pendencia = (
    await admin.query(
      'INSERT INTO app.pendencia (solicitacao_id,analista_id,aberta_em) VALUES ($1,3,$2) RETURNING id',
      [id, new Date(instante)],
    )
  ).rows[0].id;
  const item = (
    await admin.query(
      'INSERT INTO app.item_pendencia (solicitacao_id,pendencia_id,documento_id,instrucao) VALUES ($1,$2,$3,$4) RETURNING id',
      [id, pendencia, documento, 'Comprovante fictício'],
    )
  ).rows[0].id;
  await admin.query(
    "INSERT INTO app.versao_documento (solicitacao_id,documento_id,item_pendencia_id,titular_id,numero,tipo_documento,confirmada_em,chave_idempotencia,resumo_conteudo,resultado_confirmacao) VALUES ($1,$2,$3,1,2,'HOLERITE',$4,gen_random_uuid(),'resumo2','{}')",
    [id, documento, item, new Date(instante)],
  );
  const identidade = (
    await admin.query(
      "INSERT INTO app.documento (solicitacao_id,categoria,descricao) VALUES ($1,'IDENTIDADE','Identidade fictícia') RETURNING id",
      [id],
    )
  ).rows[0].id;
  const versaoIdentidade = String(
    (
      await admin.query(
        "INSERT INTO app.versao_documento (solicitacao_id,documento_id,titular_id,numero,tipo_documento,confirmada_em,chave_idempotencia,resumo_conteudo,resultado_confirmacao) VALUES ($1,$2,1,1,'RG',$3,gen_random_uuid(),'resumo-identidade','{}') RETURNING id",
        [id, identidade, new Date(instante)],
      )
    ).rows[0].id,
  );
  const enviar = (versaoDocumentoId) =>
    gravar(sessaoAnalista, id, 'conferencias-renda', {
      versao: 3,
      versaoDocumentoId,
      rendaComprovadaCentavos: 400000,
    });
  const substituido = await enviar(antiga).expect(409);
  validarContrato('S11', substituido);
  assert.equal(substituido.body.codigo, 'DOCUMENTO_SUPERADO');
  const respostas = [];
  for (const versao of [outroDocumento, '999999999', versaoIdentidade]) {
    const invalida = await enviar(versao).expect(422);
    validarContrato('S11', invalida);
    assert.equal(invalida.body.codigo, 'EVIDENCIA_INVALIDA');
    respostas.push(invalida.body);
  }
  assert.deepEqual(respostas[0], respostas[1]);
  assert.deepEqual(respostas[0], respostas[2]);
  assert.equal(
    (
      await admin.query(
        'SELECT count(*)::int AS n FROM app.conferencia_renda WHERE solicitacao_id=$1',
        [id],
      )
    ).rows[0].n,
    0,
  );
});

async function disputarPedido(id, chamadas) {
  const vigia = new pg.Client({ connectionString: container.adminUrl });
  await vigia.connect();
  await admin.query('BEGIN');
  await admin.query('SELECT id FROM app.solicitacao WHERE id=$1 FOR UPDATE', [
    id,
  ]);
  const pendentes = chamadas.map((chamada) =>
    chamada().then((resposta) => resposta),
  );
  let bloqueadas = 0;
  try {
    const limite = Date.now() + 3000;
    while (Date.now() < limite) {
      bloqueadas = (
        await vigia.query(
          "SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND query ILIKE '%FOR UPDATE%' AND pid <> pg_backend_pid()",
        )
      ).rows[0].n;
      if (bloqueadas >= chamadas.length) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  } finally {
    await admin.query('COMMIT');
    await vigia.end();
  }
  const respostas = await Promise.all(pendentes);
  assert.ok(
    bloqueadas >= chamadas.length,
    'requisições devem disputar o bloqueio do pedido',
  );
  return respostas;
}

test('S10 concorrente na mesma versão aceita uma única classificação', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE', versao=3 WHERE id=$1",
    [id],
  );
  const risco = (valor) =>
    request(app.getHttpServer())
      .put(`/api/v1/solicitacoes/${id}/risco`)
      .set('Origin', origem)
      .set('Cookie', sessaoAnalista.cookie)
      .set('X-CSRF-Token', sessaoAnalista.csrf)
      .send({ versao: 3, risco: valor });
  const respostas = await disputarPedido(id, [
    () => risco('ALTO'),
    () => risco('BAIXO'),
  ]);
  assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    respostas.find((r) => r.status === 409).body.codigo,
    'VERSAO_DESATUALIZADA',
  );
  assert.equal(
    (await admin.query('SELECT versao FROM app.solicitacao WHERE id=$1', [id]))
      .rows[0].versao,
    4,
  );
});

test('S11 concorrente na mesma versão mantém uma única conferência vigente', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE', versao=3 WHERE id=$1",
    [id],
  );
  const versaoDocumentoId = await documentoRenda(id);
  const corpo = {
    versao: 3,
    versaoDocumentoId,
    rendaComprovadaCentavos: 400000,
  };
  const respostas = await disputarPedido(id, [
    () => gravar(sessaoAnalista, id, 'conferencias-renda', corpo),
    () => gravar(sessaoAnalista, id, 'conferencias-renda', corpo),
  ]);
  assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    respostas.find((r) => r.status === 409).body.codigo,
    'VERSAO_DESATUALIZADA',
  );
  const linhas = (
    await admin.query(
      'SELECT invalidada_em FROM app.conferencia_renda WHERE solicitacao_id=$1',
      [id],
    )
  ).rows;
  assert.equal(linhas.length, 1);
  assert.equal(linhas[0].invalidada_em, null);
});

test('A2 S06 com relógio recuado usa o mesmo instante para transferência e fim', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE' WHERE id=$1",
    [id],
  );
  const inicio = new Date(instante + 1000);
  await admin.query(
    'INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em) VALUES ($1,3,$2)',
    [id, inicio],
  );
  const resposta = await gravar(sessaoAnalista, id, 'transferencias', {
    versao: 2,
    analistaId: '4',
  }).expect(200);
  validarContrato('S06', resposta);
  const intervalo = (
    await admin.query(
      'SELECT encerrado_em FROM app.intervalo_analise WHERE solicitacao_id=$1',
      [id],
    )
  ).rows[0];
  const atribuicao = (
    await admin.query(
      'SELECT atribuida_em FROM app.atribuicao WHERE solicitacao_id=$1 ORDER BY versao DESC LIMIT 1',
      [id],
    )
  ).rows[0];
  assert.equal(intervalo.encerrado_em.getTime(), inicio.getTime());
  assert.equal(atribuicao.atribuida_em.getTime(), inicio.getTime());
});

test('A7 existência e vínculo precedem corpo null ou lista em S07 a S11', async () => {
  const livre = await criarPedido();
  const rotas = [
    ['S07', 'post', 'analise/inicio'],
    ['S08', 'post', 'analise/pausas'],
    ['S09', 'post', 'analise/retomadas'],
    ['S10', 'put', 'risco'],
    ['S11', 'post', 'conferencias-renda'],
  ];
  for (const [caso, metodo, rota] of rotas) {
    for (const corpo of [null, []]) {
      const requisicao = (id) =>
        request(app.getHttpServer())
          [metodo](`/api/v1/solicitacoes/${id}/${rota}`)
          .set('Origin', origem)
          .set('Cookie', sessaoAnalista.cookie)
          .set('X-CSRF-Token', sessaoAnalista.csrf)
          .set('Content-Type', 'application/json')
          .send(JSON.stringify(corpo));
      const inexistente = await requisicao('999999999').expect(404);
      validarContrato(caso, inexistente);
      assert.equal(inexistente.body.codigo, 'NAO_ENCONTRADO');
      const negada = await requisicao(livre).expect(403);
      validarContrato(caso, negada);
      assert.equal(negada.body.codigo, 'ACESSO_NEGADO');
    }
  }
});

test('A1 duas retomadas simultâneas retornam um sucesso e conflito 409', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE' WHERE id=$1",
    [id],
  );
  const intervaloId = String(
    (
      await admin.query(
        "INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em,encerrado_em,motivo_fim) VALUES ($1,3,$2,$3,'PAUSA') RETURNING id",
        [id, new Date(instante - 2000), new Date(instante - 1000)],
      )
    ).rows[0].id,
  );
  const chamada = () =>
    gravar(sessaoAnalista, id, 'analise/retomadas', { intervaloId });
  const respostas = await disputarPedido(id, [chamada, chamada]);
  assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    respostas.find((r) => r.status === 409).body.codigo,
    'INTERVALO_ALTERADO',
  );
  const linhas = (
    await admin.query(
      'SELECT analista_id, encerrado_em FROM app.intervalo_analise WHERE solicitacao_id=$1 ORDER BY id',
      [id],
    )
  ).rows;
  assert.equal(linhas.length, 2);
  assert.equal(linhas[1].analista_id, '3');
  assert.equal(linhas[1].encerrado_em, null);
});

test('A4 S11 valida justificativa por pontos de código e conteúdo visível', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE', versao=3 WHERE id=$1",
    [id],
  );
  const versaoDocumentoId = await documentoRenda(id);
  let versao = 3;
  const casos = [
    ['nulo no texto', 'texto\u0000fictício', 422],
    ['somente U+0085', '\u0085', 422],
    ['1000 emojis', '😀'.repeat(1000), 200],
    ['1001 emojis', '😀'.repeat(1001), 422],
    ['substituto incompleto', '\ud800', 422],
    ['somente espaços', ' \n ', 422],
    ['vazio', '', 422],
    ['null', null, 422],
    ['normalização', '  cafe\u0301\r\nlinha 😀  ', 200],
  ];
  for (const [nome, justificativa, esperado] of casos) {
    const resposta = await gravar(sessaoAnalista, id, 'conferencias-renda', {
      versao,
      versaoDocumentoId,
      rendaComprovadaCentavos: 400000,
      justificativa,
    });
    assert.equal(resposta.status, esperado, nome);
    validarContrato('S11', resposta);
    if (esperado === 422)
      assert.equal(resposta.body.codigo, 'CAMPO_INVALIDO', nome);
    else versao++;
  }
  const ultima = (
    await admin.query(
      'SELECT justificativa FROM app.conferencia_renda WHERE solicitacao_id=$1 AND invalidada_em IS NULL',
      [id],
    )
  ).rows[0];
  assert.equal(ultima.justificativa, 'café\nlinha 😀');
});

test('A2 A3 S11 com relógio recuado usa mesmo instante e não expõe dados no log PostgreSQL', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE', versao=3 WHERE id=$1",
    [id],
  );
  const versaoDocumentoId = await documentoRenda(id);
  const justificativa = 'T10-MARCADOR-PRIVADO-FICTICIO';
  const renda = 498765;
  const primeira = await gravar(sessaoAnalista, id, 'conferencias-renda', {
    versao: 3,
    versaoDocumentoId,
    rendaComprovadaCentavos: renda,
    justificativa,
  }).expect(200);
  assert.equal(primeira.body.versao, 4);
  const horaPrimeira = new Date(primeira.body.conferencia.conferidaEm);
  instante = horaPrimeira.getTime() - 1;
  const segunda = await gravar(sessaoAnalista, id, 'conferencias-renda', {
    versao: 4,
    versaoDocumentoId,
    rendaComprovadaCentavos: renda,
    justificativa,
  }).expect(200);
  validarContrato('S11', segunda);
  const linhas = (
    await admin.query(
      'SELECT analista_id, conferida_em, invalidada_em FROM app.conferencia_renda WHERE solicitacao_id=$1 ORDER BY id',
      [id],
    )
  ).rows;
  assert.equal(linhas.length, 2);
  assert.equal(linhas[0].invalidada_em.getTime(), horaPrimeira.getTime());
  assert.equal(linhas[1].conferida_em.getTime(), horaPrimeira.getTime());
  assert.equal(linhas[1].analista_id, '3');
  const porta = new URL(container.adminUrl).port;
  const linhasPodman = execFileSync(
    'podman',
    ['ps', '--format', '{{.ID}} {{.Ports}}'],
    { encoding: 'utf8' },
  )
    .trim()
    .split('\n');
  const ids = linhasPodman
    .filter((linha) => linha.includes(`:${porta}->`))
    .map((linha) => linha.split(' ')[0]);
  assert.equal(
    ids.length,
    1,
    'identificar apenas o contêiner PostgreSQL deste teste',
  );
  const resultadoLogs = spawnSync('podman', ['logs', ids[0]], {
    encoding: 'utf8',
  });
  assert.equal(resultadoLogs.status, 0);
  const logs = resultadoLogs.stdout + resultadoLogs.stderr;
  assert.ok(!logs.includes(justificativa));
  assert.ok(!logs.includes(String(renda)));
});

test('A2 S08 limita encerramento ao início se o relógio recua', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE' WHERE id=$1",
    [id],
  );
  const inicio = new Date(instante + 1000);
  const intervaloId = String(
    (
      await admin.query(
        'INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em) VALUES ($1,3,$2) RETURNING id',
        [id, inicio],
      )
    ).rows[0].id,
  );
  const resposta = await gravar(sessaoAnalista, id, 'analise/pausas', {
    intervaloId,
  }).expect(200);
  assert.equal(resposta.body.intervalo.encerradoEm, inicio.toISOString());
  assert.equal(resposta.body.tempoAtivoMs, 0);
});

test('A2 S09 limita novo início ao fim anterior se o relógio recua', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE' WHERE id=$1",
    [id],
  );
  const fim = new Date(instante + 1000);
  const intervaloId = String(
    (
      await admin.query(
        "INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em,encerrado_em,motivo_fim) VALUES ($1,3,$2,$3,'PAUSA') RETURNING id",
        [id, new Date(instante - 1000), fim],
      )
    ).rows[0].id,
  );
  const resposta = await gravar(sessaoAnalista, id, 'analise/retomadas', {
    intervaloId,
  }).expect(200);
  assert.equal(resposta.body.intervalo.iniciadoEm, fim.toISOString());
  assert.equal(resposta.body.tempoAtivoMs, 2000);
  const aberto = (
    await admin.query(
      'SELECT analista_id, iniciado_em FROM app.intervalo_analise WHERE solicitacao_id=$1 AND encerrado_em IS NULL',
      [id],
    )
  ).rows[0];
  assert.equal(aberto.analista_id, '3');
  assert.equal(aberto.iniciado_em.getTime(), fim.getTime());
});

test('S11 reverte a invalidação anterior se inserir nova conferência falha', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE', versao=3 WHERE id=$1",
    [id],
  );
  const versaoDocumentoId = await documentoRenda(id);
  const corpo = {
    versao: 3,
    versaoDocumentoId,
    rendaComprovadaCentavos: 400000,
  };
  await gravar(sessaoAnalista, id, 'conferencias-renda', corpo).expect(200);
  const foto = async () => ({
    pedido: (
      await admin.query('SELECT * FROM app.solicitacao WHERE id=$1', [id])
    ).rows,
    conferencias: (
      await admin.query(
        'SELECT * FROM app.conferencia_renda WHERE solicitacao_id=$1 ORDER BY id',
        [id],
      )
    ).rows,
    intervalos: (
      await admin.query(
        'SELECT * FROM app.intervalo_analise WHERE solicitacao_id=$1',
        [id],
      )
    ).rows,
    eventos: (
      await admin.query(
        'SELECT * FROM app.evento_auditoria WHERE solicitacao_id=$1',
        [id],
      )
    ).rows,
  });
  const antes = await foto();
  await admin.query(
    "CREATE FUNCTION app.t10_qa_falhar_conferencia() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha fictícia'; END $$",
  );
  await admin.query(
    'CREATE TRIGGER t10_qa_falhar_conferencia BEFORE INSERT ON app.conferencia_renda FOR EACH ROW EXECUTE FUNCTION app.t10_qa_falhar_conferencia()',
  );
  try {
    const resposta = await gravar(sessaoAnalista, id, 'conferencias-renda', {
      ...corpo,
      versao: 4,
    });
    assert.ok(
      resposta.status >= 500,
      `esperava falha transacional, recebeu ${resposta.status}`,
    );
    assert.deepEqual(await foto(), antes);
  } finally {
    await admin.query(
      'DROP TRIGGER t10_qa_falhar_conferencia ON app.conferencia_renda',
    );
    await admin.query('DROP FUNCTION app.t10_qa_falhar_conferencia()');
  }
});

test('S06 em disputa com S07, S08, S09 e S11 preserva a titularidade dos intervalos', async () => {
  for (const operacao of ['S07', 'S08', 'S09', 'S11']) {
    const id = await criarPedido();
    await registrarCriacao(id);
    await gravar(sessaoAnalista, id, 'atribuicoes', {
      versao: 1,
      analistaId: '3',
    }).expect(200);
    if (operacao !== 'S07')
      await admin.query(
        "UPDATE app.solicitacao SET status='EM_ANALISE' WHERE id=$1",
        [id],
      );
    let intervaloId;
    if (operacao === 'S08' || operacao === 'S09') {
      intervaloId = String(
        (
          await admin.query(
            'INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em,encerrado_em,motivo_fim) VALUES ($1,3,$2,$3,$4) RETURNING id',
            [
              id,
              new Date(instante - 2000),
              operacao === 'S09' ? new Date(instante - 1000) : null,
              operacao === 'S09' ? 'PAUSA' : null,
            ],
          )
        ).rows[0].id,
      );
    }
    const documento = operacao === 'S11' ? await documentoRenda(id) : null;
    const transferencia = () =>
      gravar(sessaoAnalista, id, 'transferencias', {
        versao: 2,
        analistaId: '4',
      });
    const outra = () =>
      operacao === 'S07'
        ? gravar(sessaoAnalista, id, 'analise/inicio', { versao: 2 })
        : operacao === 'S08'
          ? gravar(sessaoAnalista, id, 'analise/pausas', { intervaloId })
          : operacao === 'S09'
            ? gravar(sessaoAnalista, id, 'analise/retomadas', { intervaloId })
            : gravar(sessaoAnalista, id, 'conferencias-renda', {
                versao: 2,
                versaoDocumentoId: documento,
                rendaComprovadaCentavos: 400000,
              });
    const [transferida, analise] = await disputarPedido(id, [
      transferencia,
      outra,
    ]);
    if (transferida.status === 200) {
      assert.ok(
        [200, 403].includes(analise.status),
        `${operacao}: ${analise.status}`,
      );
      if (analise.status === 403)
        assert.equal(analise.body.codigo, 'ACESSO_NEGADO');
      assert.equal(
        (
          await admin.query(
            'SELECT count(*)::int AS n FROM app.intervalo_analise WHERE solicitacao_id=$1 AND analista_id=3 AND encerrado_em IS NULL',
            [id],
          )
        ).rows[0].n,
        0,
      );
    } else {
      assert.equal(transferida.status, 409, operacao);
      assert.equal(transferida.body.codigo, 'VERSAO_DESATUALIZADA');
      assert.equal(analise.status, 200, operacao);
      assert.ok(['S07', 'S11'].includes(operacao));
    }
  }
});

test('S11 compara limites monetários e 30% com precisão de centavo', async () => {
  for (const [renda, excede] of [
    [1, true],
    [100000000, false],
    [60000, false],
    [59999, true],
  ]) {
    const id = await criarPedido();
    await gravar(sessaoAnalista, id, 'atribuicoes', {
      versao: 1,
      analistaId: '3',
    }).expect(200);
    await admin.query(
      "UPDATE app.solicitacao SET status='EM_ANALISE' WHERE id=$1",
      [id],
    );
    const versaoDocumentoId = await documentoRenda(id);
    const r = await gravar(sessaoAnalista, id, 'conferencias-renda', {
      versao: 2,
      versaoDocumentoId,
      rendaComprovadaCentavos: renda,
      justificativa: 'Divergência fictícia',
    }).expect(200);
    validarContrato('S11', r);
    assert.equal(r.body.conferencia.excedeLimite, excede, String(renda));
    assert.equal(r.body.minutaExcedeLimite, null);
  }
});

test('S07 a S11 agregam campos inválidos após verificar vínculo', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  const casos = [
    [
      'S07',
      'post',
      'analise/inicio',
      { versao: 0, extra: true },
      ['versao', 'corpo'],
    ],
    [
      'S08',
      'post',
      'analise/pausas',
      { intervaloId: null, extra: true },
      ['intervaloId', 'corpo'],
    ],
    [
      'S09',
      'post',
      'analise/retomadas',
      { intervaloId: 'inválido', extra: true },
      ['intervaloId', 'corpo'],
    ],
    [
      'S10',
      'put',
      'risco',
      { versao: 0, risco: 'SEM_CLASSIFICACAO' },
      ['versao', 'risco'],
    ],
    [
      'S11',
      'post',
      'conferencias-renda',
      {
        versao: 0,
        versaoDocumentoId: '0',
        rendaComprovadaCentavos: 0,
        justificativa: null,
      },
      [
        'versao',
        'versaoDocumentoId',
        'rendaComprovadaCentavos',
        'justificativa',
      ],
    ],
  ];
  for (const [caso, metodo, rota, corpo, campos] of casos) {
    const resposta = await request(app.getHttpServer())
      [metodo](`/api/v1/solicitacoes/${id}/${rota}`)
      .set('Origin', origem)
      .set('Cookie', sessaoAnalista.cookie)
      .set('X-CSRF-Token', sessaoAnalista.csrf)
      .send(corpo)
      .expect(422);
    validarContrato(caso, resposta);
    assert.equal(resposta.body.codigo, 'CAMPO_INVALIDO');
    for (const campo of campos)
      assert.ok(
        resposta.body.erros.some((erro) => erro.campo === campo),
        `${caso}: ${campo}`,
      );
  }
});

test('A6 S03, S08 e S09 concordam sobre o último intervalo com relógio parado', async () => {
  const id = await criarPedido();
  await registrarCriacao(id);
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  let atual = (
    await gravar(sessaoAnalista, id, 'analise/inicio', { versao: 2 }).expect(
      200,
    )
  ).body.intervalo.intervaloId;
  for (let i = 0; i < 2; i++) {
    await gravar(sessaoAnalista, id, 'analise/pausas', {
      intervaloId: atual,
    }).expect(200);
    atual = (
      await gravar(sessaoAnalista, id, 'analise/retomadas', {
        intervaloId: atual,
      }).expect(200)
    ).body.intervalo.intervaloId;
  }
  const detalhe = await request(app.getHttpServer())
    .get(`/api/v1/solicitacoes/${id}`)
    .set('Cookie', sessaoAnalista.cookie)
    .expect(200);
  assert.equal(detalhe.body.relogio.ultimoIntervalo.intervaloId, atual);
  const pausado = await gravar(sessaoAnalista, id, 'analise/pausas', {
    intervaloId: detalhe.body.relogio.ultimoIntervalo.intervaloId,
  }).expect(200);
  assert.equal(pausado.body.intervalo.intervaloId, atual);
  assert.equal(pausado.body.tempoAtivoMs, 0);
});

test('A7 S08 e S09 sem intervalo devolvem INTERVALO_ALTERADO', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE' WHERE id=$1",
    [id],
  );
  for (const [caso, rota] of [
    ['S08', 'analise/pausas'],
    ['S09', 'analise/retomadas'],
  ]) {
    const resposta = await gravar(sessaoAnalista, id, rota, {
      intervaloId: '999999999',
    }).expect(409);
    validarContrato(caso, resposta);
    assert.equal(resposta.body.codigo, 'INTERVALO_ALTERADO');
  }
});

test('S11 recalcula o limite da minuta independentemente do alerta inicial', async () => {
  for (const [renda, excedeMinuta] of [
    [59800, false],
    [50000, true],
  ]) {
    const id = await criarPedido();
    await gravar(sessaoAnalista, id, 'atribuicoes', {
      versao: 1,
      analistaId: '3',
    }).expect(200);
    await admin.query(
      "UPDATE app.solicitacao SET status='EM_ANALISE', minuta_valor_centavos=100000, minuta_taxa_bps=200, minuta_meses=6 WHERE id=$1",
      [id],
    );
    const versaoDocumentoId = await documentoRenda(id);
    const resposta = await gravar(sessaoAnalista, id, 'conferencias-renda', {
      versao: 2,
      versaoDocumentoId,
      rendaComprovadaCentavos: renda,
      ...(renda === 400000 ? {} : { justificativa: 'Divergência fictícia' }),
    }).expect(200);
    assert.equal(resposta.body.conferencia.excedeLimite, true);
    assert.equal(resposta.body.minutaExcedeLimite, excedeMinuta);
    const pedido = (
      await admin.query(
        'SELECT alerta_inicial, renda_declarada_centavos, minuta_valor_centavos, minuta_taxa_bps, minuta_meses FROM app.solicitacao WHERE id=$1',
        [id],
      )
    ).rows[0];
    assert.equal(pedido.alerta_inicial, false);
    assert.equal(Number(pedido.renda_declarada_centavos), 400000);
    assert.equal(Number(pedido.minuta_valor_centavos), 100000);
    assert.equal(pedido.minuta_taxa_bps, 200);
    assert.equal(pedido.minuta_meses, 6);
  }
});

test('A7 transferência mantém versão após pausa e detecta alteração por S07, S10 e S11', async () => {
  for (const operacao of ['S08', 'S07', 'S10', 'S11']) {
    const id = await criarPedido();
    await registrarCriacao(id);
    await gravar(sessaoAnalista, id, 'atribuicoes', {
      versao: 1,
      analistaId: '3',
    }).expect(200);
    if (operacao === 'S07') {
      await gravar(sessaoAnalista, id, 'analise/inicio', { versao: 2 }).expect(
        200,
      );
    } else {
      await admin.query(
        "UPDATE app.solicitacao SET status='EM_ANALISE' WHERE id=$1",
        [id],
      );
      if (operacao === 'S08') {
        const intervaloId = String(
          (
            await admin.query(
              'INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em) VALUES ($1,3,$2) RETURNING id',
              [id, new Date(instante - 1000)],
            )
          ).rows[0].id,
        );
        await gravar(sessaoAnalista, id, 'analise/pausas', {
          intervaloId,
        }).expect(200);
      } else if (operacao === 'S10') {
        await request(app.getHttpServer())
          .put(`/api/v1/solicitacoes/${id}/risco`)
          .set('Origin', origem)
          .set('Cookie', sessaoAnalista.cookie)
          .set('X-CSRF-Token', sessaoAnalista.csrf)
          .send({ versao: 2, risco: 'ALTO' })
          .expect(200);
      } else {
        const versaoDocumentoId = await documentoRenda(id);
        await gravar(sessaoAnalista, id, 'conferencias-renda', {
          versao: 2,
          versaoDocumentoId,
          rendaComprovadaCentavos: 400000,
        }).expect(200);
      }
    }
    const resultado = await gravar(sessaoAnalista, id, 'transferencias', {
      versao: 2,
      analistaId: '4',
    }).expect(operacao === 'S08' ? 200 : 409);
    if (operacao !== 'S08')
      assert.equal(resultado.body.codigo, 'VERSAO_DESATUALIZADA');
  }
});

test('S08 atrasada em disputa com S09 não encerra o novo intervalo', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='EM_ANALISE' WHERE id=$1",
    [id],
  );
  const intervaloId = String(
    (
      await admin.query(
        "INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em,encerrado_em,motivo_fim) VALUES ($1,3,$2,$3,'PAUSA') RETURNING id",
        [id, new Date(instante - 2000), new Date(instante - 1000)],
      )
    ).rows[0].id,
  );
  const vigia = new pg.Client({ connectionString: container.adminUrl });
  await vigia.connect();
  await admin.query('BEGIN');
  await admin.query('SELECT id FROM app.solicitacao WHERE id=$1 FOR UPDATE', [
    id,
  ]);
  const aguardarTravas = async (minimo) => {
    const limite = Date.now() + 3000;
    while (Date.now() < limite) {
      const n = (
        await vigia.query(
          "SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND query ILIKE '%FOR UPDATE%' AND pid <> pg_backend_pid()",
        )
      ).rows[0].n;
      if (n >= minimo) return true;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return false;
  };
  let primeiraBloqueada;
  let segundaBloqueada;
  let retomada;
  let pausa;
  try {
    retomada = gravar(sessaoAnalista, id, 'analise/retomadas', {
      intervaloId,
    }).then((r) => r);
    primeiraBloqueada = await aguardarTravas(1);
    pausa = gravar(sessaoAnalista, id, 'analise/pausas', { intervaloId }).then(
      (r) => r,
    );
    segundaBloqueada = await aguardarTravas(2);
  } finally {
    await admin.query('COMMIT');
    await vigia.end();
  }
  const [nova, atrasada] = await Promise.all([retomada, pausa]);
  assert.ok(
    primeiraBloqueada && segundaBloqueada,
    'a retomada deve entrar na fila antes da pausa',
  );
  assert.equal(nova.status, 200);
  assert.equal(atrasada.status, 409);
  assert.equal(atrasada.body.codigo, 'INTERVALO_ALTERADO');
  const aberto = (
    await admin.query(
      'SELECT id, analista_id FROM app.intervalo_analise WHERE solicitacao_id=$1 AND encerrado_em IS NULL',
      [id],
    )
  ).rows;
  assert.equal(aberto.length, 1);
  assert.equal(String(aberto[0].id), nova.body.intervalo.intervaloId);
  assert.equal(aberto[0].analista_id, '3');
});

// ---- provas do Revisor
const tab = async (sql, p) => (await admin.query(sql, p)).rows;
const linha = async (sql, p) => (await tab(sql, p))[0];
const todas = [
  'solicitacao',
  'atribuicao',
  'intervalo_analise',
  'documento',
  'versao_documento',
  'conferencia_renda',
  'evento_auditoria',
  'pendencia',
  'item_pendencia',
  'acesso_restrito',
  'comentario',
  'decisao',
  'proposta',
  'usuario',
];
async function foto() {
  const f = {};
  for (const t of todas) f[t] = await tab(`SELECT * FROM app.${t} ORDER BY 1`);
  return f;
}
function mudou(a, b) {
  return todas.filter((t) => {
    try {
      assert.deepEqual(a[t], b[t]);
      return false;
    } catch {
      return true;
    }
  });
}
async function pedido(status = 'EM_ANALISE', resp = 3, versao = 3, extra = {}) {
  const id = await criarPedido();
  await registrarCriacao(id);
  await admin.query(
    'UPDATE app.solicitacao SET responsavel_id=$2,status=$3::app.status_pedido,versao=$4 WHERE id=$1',
    [id, resp, status, versao],
  );
  for (const [c, v] of Object.entries(extra))
    await admin.query(`UPDATE app.solicitacao SET ${c}=$2 WHERE id=$1`, [
      id,
      v,
    ]);
  return id;
}
async function intervalo(id, ini, fim, motivo = 'PAUSA', analista = 3) {
  return String(
    (
      await linha(
        'INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em,encerrado_em,motivo_fim) VALUES ($1,$2,$3,$4,$5) RETURNING id',
        [
          id,
          analista,
          new Date(ini),
          fim == null ? null : new Date(fim),
          fim == null ? null : motivo,
        ],
      )
    ).id,
  );
}
function put(sessao, id, corpo) {
  return request(app.getHttpServer())
    .put(`/api/v1/solicitacoes/${id}/risco`)
    .set('Origin', origem)
    .set('Cookie', sessao.cookie)
    .set('X-CSRF-Token', sessao.csrf)
    .send(corpo);
}
const ler = (sessao, id) =>
  request(app.getHttpServer())
    .get(`/api/v1/solicitacoes/${id}`)
    .set('Cookie', sessao.cookie)
    .expect(200);
const conf = (id, c, s = sessaoAnalista) =>
  gravar(s, id, 'conferencias-renda', c);
const T0 = Date.parse('2026-01-01T12:00:00.000Z');

test('R1 S07 grava evento completo, próxima sequência e só as tabelas previstas', async () => {
  instante = T0;
  const id = await pedido('SOLICITADA', 3, 2, { risco: 'BAIXO' });
  await pedido('SOLICITADA', 3, 2);
  const a = await foto();
  const r = await gravar(sessaoAnalista, id, 'analise/inicio', {
    versao: 2,
  }).expect(200);
  assert.equal(r.headers['cache-control'], 'no-store');
  const d = await foto();
  assert.deepEqual(mudou(a, d), [
    'solicitacao',
    'intervalo_analise',
    'evento_auditoria',
  ]);
  const e = d.evento_auditoria.at(-1);
  assert.deepEqual(
    [
      e.solicitacao_id,
      e.autor_id,
      e.original_id,
      e.sequencia,
      e.tipo,
      e.status_anterior,
      e.novo_status,
      e.tipo_autor,
      e.perfil_autor,
      e.versao_pedido,
      e.mensagem_ao_cliente,
      +e.ocorrido_em,
    ],
    [
      id,
      '3',
      null,
      2,
      'TRANSICAO',
      'SOLICITADA',
      'EM_ANALISE',
      'USUARIO',
      'ANALISTA',
      3,
      null,
      T0,
    ],
  );
  const i = d.intervalo_analise.at(-1);
  assert.deepEqual(
    [
      i.solicitacao_id,
      i.analista_id,
      +i.iniciado_em,
      i.encerrado_em,
      i.motivo_fim,
    ],
    [id, '3', T0, null, null],
  );
  assert.deepEqual(r.body.intervalo, {
    intervaloId: String(i.id),
    iniciadoEm: new Date(T0).toISOString(),
    encerradoEm: null,
  });
  const s0 = a.solicitacao.find((x) => x.id === id),
    s1 = d.solicitacao.find((x) => x.id === id);
  assert.deepEqual(s1, { ...s0, status: 'EM_ANALISE', versao: 3 });
  const t = (await ler(sessaoA, id)).body;
  assert.equal(JSON.stringify(t).includes('EM_ANALISE'), true);
});
test('R2 S07 estado antes da versão e intervalo aberto', async () => {
  for (const st of [
    'EM_ANALISE',
    'PENDENTE_DOCUMENTACAO',
    'APROVADA',
    'REPROVADA',
    'CONTRATADA',
    'CANCELADA',
  ]) {
    const id = await pedido(st, 3, 5);
    for (const versao of [1, 5])
      assert.equal(
        (
          await gravar(sessaoAnalista, id, 'analise/inicio', { versao }).expect(
            409,
          )
        ).body.codigo,
        'ESTADO_INVALIDO',
      );
  }
  const id = await pedido('SOLICITADA', 3, 2);
  await intervalo(id, T0 - 5000, null);
  const a = await foto();
  assert.equal(
    (
      await gravar(sessaoAnalista, id, 'analise/inicio', { versao: 2 }).expect(
        409,
      )
    ).body.codigo,
    'ESTADO_INVALIDO',
  );
  assert.equal(
    (
      await gravar(sessaoAnalista, id, 'analise/inicio', { versao: 1 }).expect(
        409,
      )
    ).body.codigo,
    'VERSAO_DESATUALIZADA',
  );
  assert.deepEqual(mudou(a, await foto()), []);
});
test('R3 S08 motivo PAUSA, transferência preservada, ids alheios, nada além do intervalo', async () => {
  instante = T0;
  const outro = await pedido();
  const alheio = await intervalo(outro, T0 - 9000, null);
  const id = await pedido();
  for (const op of ['analise/pausas', 'analise/retomadas'])
    for (const intervaloId of [alheio, '999999999'])
      assert.equal(
        (await gravar(sessaoAnalista, id, op, { intervaloId }).expect(409)).body
          .codigo,
        'INTERVALO_ALTERADO',
      );
  const velho = await intervalo(id, T0 - 8000, T0 - 7000);
  const i = await intervalo(id, T0 - 5000, null);
  for (const op of ['analise/pausas', 'analise/retomadas'])
    for (const intervaloId of [alheio, velho, '999999999'])
      assert.equal(
        (await gravar(sessaoAnalista, id, op, { intervaloId }).expect(409)).body
          .codigo,
        'INTERVALO_ALTERADO',
      );
  const a = await foto();
  const r = await gravar(sessaoAnalista, id, 'analise/pausas', {
    intervaloId: i,
  }).expect(200);
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(r.body.tempoAtivoMs, 6000);
  const d = await foto();
  assert.deepEqual(mudou(a, d), ['intervalo_analise']);
  assert.deepEqual(
    d.intervalo_analise,
    a.intervalo_analise.map((x) =>
      x.id === i
        ? { ...x, encerrado_em: new Date(T0), motivo_fim: 'PAUSA' }
        : x,
    ),
  );
  const id2 = await pedido('EM_ANALISE', 4);
  const t = await intervalo(id2, T0 - 5000, T0 - 2000, 'TRANSFERENCIA');
  const b = await foto();
  const p = await gravar(sessaoOutro, id2, 'analise/pausas', {
    intervaloId: t,
  }).expect(200);
  assert.deepEqual(p.body, {
    intervalo: {
      intervaloId: t,
      iniciadoEm: new Date(T0 - 5000).toISOString(),
      encerradoEm: new Date(T0 - 2000).toISOString(),
    },
    tempoAtivoMs: 3000,
  });
  assert.deepEqual(mudou(b, await foto()), []);
});
test('R4 S09 após transferência abre em nome do novo responsável e soma tudo', async () => {
  instante = T0;
  const id = await pedido();
  const i = await intervalo(id, T0, null);
  instante = T0 + 720000;
  await gravar(sessaoAnalista, id, 'transferencias', {
    versao: 3,
    analistaId: '4',
  }).expect(200);
  const at = await linha(
    'SELECT * FROM app.atribuicao WHERE solicitacao_id=$1',
    [id],
  );
  assert.equal(+at.atribuida_em, T0 + 720000);
  assert.equal(
    (
      await linha('SELECT motivo_fim FROM app.intervalo_analise WHERE id=$1', [
        i,
      ])
    ).motivo_fim,
    'TRANSFERENCIA',
  );
  assert.equal(
    (
      await gravar(sessaoAnalista, id, 'analise/retomadas', {
        intervaloId: i,
      }).expect(403)
    ).body.codigo,
    'ACESSO_NEGADO',
  );
  instante = T0 + 2520000;
  const a = await foto();
  const r = await gravar(sessaoOutro, id, 'analise/retomadas', {
    intervaloId: i,
  }).expect(200);
  assert.equal(r.headers['cache-control'], 'no-store');
  assert.equal(r.body.tempoAtivoMs, 720000);
  const d = await foto();
  assert.deepEqual(mudou(a, d), ['intervalo_analise']);
  const n = d.intervalo_analise.at(-1);
  assert.deepEqual(
    [n.analista_id, +n.iniciado_em, n.encerrado_em],
    ['4', T0 + 2520000, null],
  );
  assert.deepEqual(d.intervalo_analise.slice(0, -1), a.intervalo_analise);
  instante = T0 + 3000000;
  assert.equal((await ler(sessaoOutro, id)).body.relogio.tempoAtivoMs, 1200000);
  instante = T0 + 3600000;
  assert.equal(
    (
      await gravar(sessaoOutro, id, 'analise/pausas', {
        intervaloId: r.body.intervalo.intervaloId,
      }).expect(200)
    ).body.tempoAtivoMs,
    1800000,
  );
});
test('R5 A6 último intervalo igual em S03, S08 e S09 com inícios iguais', async () => {
  instante = T0;
  const id = await pedido();
  const a = await intervalo(id, T0, T0),
    b = await intervalo(id, T0, T0),
    c = await intervalo(id, T0, T0);
  assert.equal(
    (await ler(sessaoAnalista, id)).body.relogio.ultimoIntervalo.intervaloId,
    c,
  );
  for (const v of [a, b])
    for (const op of ['analise/pausas', 'analise/retomadas'])
      assert.equal(
        (await gravar(sessaoAnalista, id, op, { intervaloId: v }).expect(409))
          .body.codigo,
        'INTERVALO_ALTERADO',
      );
  await gravar(sessaoAnalista, id, 'analise/pausas', { intervaloId: c }).expect(
    200,
  );
  const r = await gravar(sessaoAnalista, id, 'analise/retomadas', {
    intervaloId: c,
  }).expect(200);
  assert.equal(
    (await ler(sessaoAnalista, id)).body.relogio.ultimoIntervalo.intervaloId,
    r.body.intervalo.intervaloId,
  );
  const id2 = await pedido();
  const novo = await intervalo(id2, T0 - 1000, T0 - 500),
    antigo = await intervalo(id2, T0 - 5000, T0 - 4000);
  assert.equal(
    (await ler(sessaoAnalista, id2)).body.relogio.ultimoIntervalo.intervaloId,
    novo,
  );
  await gravar(sessaoAnalista, id2, 'analise/retomadas', {
    intervaloId: antigo,
  }).expect(409);
  await gravar(sessaoAnalista, id2, 'analise/retomadas', {
    intervaloId: novo,
  }).expect(200);
});
test('R6 S10 três níveis, só risco e versão mudam, demais status', async () => {
  const id = await pedido();
  let v = 3;
  for (const risco of ['BAIXO', 'MEDIO', 'ALTO']) {
    const a = await foto();
    const r = await put(sessaoAnalista, id, { versao: v, risco }).expect(200);
    assert.equal(r.headers['cache-control'], 'no-store');
    const d = await foto();
    assert.deepEqual(mudou(a, d), ['solicitacao']);
    v++;
    assert.deepEqual(
      d.solicitacao,
      a.solicitacao.map((x) => (x.id === id ? { ...x, risco, versao: v } : x)),
    );
    await put(sessaoAnalista, id, { versao: v, risco }).expect(200);
    assert.deepEqual(mudou(d, await foto()), []);
  }
  assert.equal(
    (
      await put(sessaoAnalista, id, { versao: v - 1, risco: 'ALTO' }).expect(
        409,
      )
    ).body.codigo,
    'VERSAO_DESATUALIZADA',
  );
  for (const st of [
    'SOLICITADA',
    'PENDENTE_DOCUMENTACAO',
    'APROVADA',
    'REPROVADA',
    'CONTRATADA',
    'CANCELADA',
  ]) {
    const p = await pedido(st, 3, 5);
    const doc = await documentoRenda(p);
    assert.equal(
      (await put(sessaoAnalista, p, { versao: 1, risco: 'ALTO' }).expect(409))
        .body.codigo,
      'ESTADO_INVALIDO',
    );
    assert.equal(
      (
        await conf(p, {
          versao: 1,
          versaoDocumentoId: doc,
          rendaComprovadaCentavos: 1,
        }).expect(409)
      ).body.codigo,
      'ESTADO_INVALIDO',
    );
    for (const op of ['analise/pausas', 'analise/retomadas'])
      assert.equal(
        (await gravar(sessaoAnalista, p, op, { intervaloId: '1' }).expect(409))
          .body.codigo,
        'ESTADO_INVALIDO',
      );
  }
});
test('R7 S11 limites, 30% exatos, minuta, autoria e tabelas', async () => {
  instante = T0;
  const outro = await pedido();
  const docOutro = await documentoRenda(outro);
  await conf(outro, {
    versao: 3,
    versaoDocumentoId: docOutro,
    rendaComprovadaCentavos: 400000,
  }).expect(200);
  // parcela gravada 18000: 30% exatos em 60000
  const id = await pedido('EM_ANALISE', 3, 3, { risco: 'MEDIO' });
  const doc = await documentoRenda(id);
  await intervalo(id, T0 - 1000, null);
  let v = 3;
  const casos = [
    [1, true, null],
    [59999, true, null],
    [60000, false, null],
    [60001, false, null],
    [100000000, false, null],
  ];
  for (const [renda, excede, minuta] of casos) {
    instante += 10;
    const a = await foto();
    const r = await conf(id, {
      versao: v,
      versaoDocumentoId: doc,
      rendaComprovadaCentavos: renda,
      justificativa: 'motivo',
    }).expect(200);
    assert.equal(r.headers['cache-control'], 'no-store');
    v++;
    assert.deepEqual(r.body, {
      id,
      versao: v,
      conferencia: {
        versaoDocumentoId: doc,
        conferidaEm: new Date(instante).toISOString(),
        excedeLimite: excede,
      },
      minutaExcedeLimite: minuta,
    });
    const d = await foto();
    assert.deepEqual(mudou(a, d), ['solicitacao', 'conferencia_renda']);
    assert.deepEqual(
      d.solicitacao,
      a.solicitacao.map((x) => (x.id === id ? { ...x, versao: v } : x)),
    );
    const n = d.conferencia_renda.at(-1);
    assert.deepEqual(
      [
        n.solicitacao_id,
        n.analista_id,
        n.versao_documento_id,
        n.renda_centavos,
        n.justificativa,
        +n.conferida_em,
        n.invalidada_em,
        n.motivo_invalidacao,
      ],
      [id, '3', doc, renda, 'motivo', instante, null, null],
    );
    assert.deepEqual(
      d.conferencia_renda.slice(0, -1),
      a.conferencia_renda.map((x) =>
        x.solicitacao_id === id && !x.invalidada_em
          ? {
              ...x,
              invalidada_em: new Date(instante),
              motivo_invalidacao: 'NOVA_CONFERENCIA',
            }
          : x,
      ),
    );
    const s3 = (await ler(sessaoAnalista, id)).body;
    assert.equal(s3.versao, v);
  }
  // igual à declarada, sem justificativa, repetida: registro novo
  for (let k = 0; k < 2; k++) {
    await conf(id, {
      versao: v,
      versaoDocumentoId: doc,
      rendaComprovadaCentavos: 400000,
    }).expect(200);
    v++;
  }
  const n = (await foto()).conferencia_renda.at(-1);
  assert.equal(n.justificativa, null);
  for (const renda of [399999, 400001])
    assert.equal(
      (
        await conf(id, {
          versao: v,
          versaoDocumentoId: doc,
          rendaComprovadaCentavos: renda,
        }).expect(422)
      ).body.codigo,
      'JUSTIFICATIVA_OBRIGATORIA',
    );
  // minuta 1000,00 em 10x sem juros: parcela 10000; 30% exatos em renda 33333,3
  await admin.query(
    'UPDATE app.solicitacao SET minuta_valor_centavos=100000,minuta_taxa_bps=0,minuta_meses=10 WHERE id=$1',
    [id],
  );
  for (const [renda, m] of [
    [33333, true],
    [33334, false],
  ]) {
    const r = await conf(id, {
      versao: v,
      versaoDocumentoId: doc,
      rendaComprovadaCentavos: renda,
      justificativa: 'x',
    }).expect(200);
    v++;
    assert.deepEqual(
      [r.body.conferencia.excedeLimite, r.body.minutaExcedeLimite],
      [true, m],
    );
  }
});
test('R8 S11 identidade, outro pedido, versão antiga e ordem dos erros', async () => {
  const id = await pedido();
  const doc = await documentoRenda(id);
  const d = (
    await linha(
      "INSERT INTO app.documento (solicitacao_id,categoria,descricao) VALUES ($1,'IDENTIDADE','Id') RETURNING id",
      [id],
    )
  ).id;
  const ident = String(
    (
      await linha(
        "INSERT INTO app.versao_documento (solicitacao_id,documento_id,titular_id,numero,tipo_documento,confirmada_em,chave_idempotencia,resumo_conteudo,resultado_confirmacao) VALUES ($1,$2,1,1,'RG',$3,gen_random_uuid(),'r','{}') RETURNING id",
        [id, d, new Date(instante)],
      )
    ).id,
  );
  const outro = await pedido();
  const docOutro = await documentoRenda(outro);
  const corpos = [];
  for (const v of [ident, docOutro, '999999999999999999']) {
    const r = await conf(id, {
      versao: 3,
      versaoDocumentoId: v,
      rendaComprovadaCentavos: 1,
    }).expect(422);
    assert.equal(r.body.codigo, 'EVIDENCIA_INVALIDA');
    corpos.push(r.body);
  }
  assert.deepEqual(corpos[0], corpos[1]);
  assert.deepEqual(corpos[0], corpos[2]);
  assert.equal(
    (
      await conf(id, {
        versao: 2,
        versaoDocumentoId: ident,
        rendaComprovadaCentavos: 1,
      }).expect(409)
    ).body.codigo,
    'VERSAO_DESATUALIZADA',
  );
  await conf(id, {
    versao: 3,
    versaoDocumentoId: doc,
    rendaComprovadaCentavos: 400000,
  }).expect(200);
});
test('R9 campos: todos juntos, antes do estado e da versão', async () => {
  const id = await pedido('APROVADA', 3, 5);
  const grav = (c) => (k) => gravar(sessaoAnalista, id, c, k);
  const rotas = [
    [
      grav('analise/inicio'),
      ['versao'],
      [
        {},
        { versao: null },
        { versao: '5' },
        { versao: 0 },
        { versao: 1.5 },
        { versao: 1e300 },
      ],
    ],
    [
      grav('analise/pausas'),
      ['intervaloId'],
      [
        {},
        { intervaloId: 5 },
        { intervaloId: '0' },
        { intervaloId: '01' },
        { intervaloId: '1234567890123456789' },
        { intervaloId: '1\n' },
      ],
    ],
    [grav('analise/retomadas'), ['intervaloId'], [{}, { intervaloId: null }]],
    [
      (k) => put(sessaoAnalista, id, k),
      ['versao', 'risco'],
      [
        {},
        { versao: null, risco: null },
        { versao: '1', risco: 'baixo' },
        { versao: -1, risco: ['ALTO'] },
      ],
    ],
    [
      grav('conferencias-renda'),
      ['versao', 'versaoDocumentoId', 'rendaComprovadaCentavos'],
      [
        {},
        { versao: 0, versaoDocumentoId: 1, rendaComprovadaCentavos: 0 },
        {
          versao: 0,
          versaoDocumentoId: null,
          rendaComprovadaCentavos: 100000001,
        },
        { versao: 0, versaoDocumentoId: '', rendaComprovadaCentavos: 1.5 },
        { versao: true, versaoDocumentoId: [], rendaComprovadaCentavos: '1' },
      ],
    ],
  ];
  for (const [f, campos, corpos] of rotas) {
    for (const c of corpos) {
      const r = await f(c);
      assert.equal(r.status, 422, JSON.stringify(c));
      assert.equal(r.body.codigo, 'CAMPO_INVALIDO');
      assert.deepEqual(
        r.body.erros.map((e) => e.campo),
        campos,
        JSON.stringify(c),
      );
      const x = await f({ ...c, segredo_123: 1 });
      assert.equal(x.status, 422);
      assert.deepEqual(
        x.body.erros.map((e) => e.campo),
        [...campos, 'corpo'],
      );
      assert.ok(!JSON.stringify(x.body).includes('segredo_123'));
    }
  }
  const r = await conf(id, {
    versao: 0,
    versaoDocumentoId: '0',
    rendaComprovadaCentavos: 0,
    justificativa: '',
    extra: 1,
  });
  assert.deepEqual(
    r.body.erros.map((e) => e.campo),
    [
      'versao',
      'versaoDocumentoId',
      'rendaComprovadaCentavos',
      'justificativa',
      'corpo',
    ],
  );
});
test('R10 relógio lido depois do bloqueio', async () => {
  const roda = async (id, chamada) => {
    await admin.query('BEGIN');
    await admin.query('SELECT 1 FROM app.solicitacao WHERE id=$1 FOR UPDATE', [
      id,
    ]);
    const p = chamada().then((r) => r);
    const v = new pg.Client({ connectionString: container.adminUrl });
    await v.connect();
    let n = 0;
    for (let k = 0; k < 120 && !n; k++) {
      n = (
        await v.query(
          "SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND query ILIKE '%FOR UPDATE%'",
        )
      ).rows[0].n;
      await new Promise((r) => setTimeout(r, 25));
    }
    await v.end();
    instante += 5000;
    await admin.query('COMMIT');
    assert.ok(n);
    const r = await p;
    assert.equal(r.status, 200);
    return r.body;
  };
  instante = T0;
  const a = await pedido('SOLICITADA', 3, 2);
  const s7 = await roda(a, () =>
    gravar(sessaoAnalista, a, 'analise/inicio', { versao: 2 }),
  );
  assert.equal(s7.intervalo.iniciadoEm, new Date(instante).toISOString());
  const s8 = await roda(a, () =>
    gravar(sessaoAnalista, a, 'analise/pausas', {
      intervaloId: s7.intervalo.intervaloId,
    }),
  );
  assert.equal(s8.intervalo.encerradoEm, new Date(instante).toISOString());
  const s9 = await roda(a, () =>
    gravar(sessaoAnalista, a, 'analise/retomadas', {
      intervaloId: s7.intervalo.intervaloId,
    }),
  );
  assert.equal(s9.intervalo.iniciadoEm, new Date(instante).toISOString());
  const doc = await documentoRenda(a);
  const s11 = await roda(a, () =>
    conf(a, {
      versao: 3,
      versaoDocumentoId: doc,
      rendaComprovadaCentavos: 400000,
    }),
  );
  assert.equal(s11.conferencia.conferidaEm, new Date(instante).toISOString());
});
test('R11 conta do analista travada não segura a análise', async () => {
  instante = T0;
  const id = await pedido('SOLICITADA', 3, 2);
  const doc = await documentoRenda(id);
  await admin.query('BEGIN');
  await admin.query(
    'SELECT 1 FROM app.usuario WHERE id IN (1,3) FOR NO KEY UPDATE',
  );
  try {
    const corre = (p) =>
      Promise.race([
        p.then((r) => r.status),
        new Promise((r) => setTimeout(() => r('preso'), 1500)),
      ]);
    const s = gravar(sessaoAnalista, id, 'analise/inicio', { versao: 2 }).then(
      (r) => r,
    );
    assert.equal(await corre(s), 200);
    const i = (await s).body.intervalo.intervaloId;
    assert.equal(
      await corre(
        gravar(sessaoAnalista, id, 'analise/pausas', { intervaloId: i }),
      ),
      200,
    );
    assert.equal(
      await corre(
        gravar(sessaoAnalista, id, 'analise/retomadas', { intervaloId: i }),
      ),
      200,
    );
    assert.equal(
      await corre(put(sessaoAnalista, id, { versao: 3, risco: 'ALTO' })),
      200,
    );
    assert.equal(
      await corre(
        conf(id, {
          versao: 4,
          versaoDocumentoId: doc,
          rendaComprovadaCentavos: 400000,
        }),
      ),
      200,
    );
  } finally {
    await admin.query('COMMIT');
  }
});
test('R12 S06 vale após pausa e é 409 após S07, S10 ou S11', async () => {
  instante = T0;
  const tr = (id, versao) =>
    gravar(sessaoAnalista, id, 'transferencias', { versao, analistaId: '4' });
  const a = await pedido();
  const i = await intervalo(a, T0 - 1000, null);
  await gravar(sessaoAnalista, a, 'analise/pausas', { intervaloId: i }).expect(
    200,
  );
  await gravar(sessaoAnalista, a, 'analise/retomadas', {
    intervaloId: i,
  }).expect(200);
  await tr(a, 3).expect(200);
  const b = await pedido('SOLICITADA', 3, 2);
  await gravar(sessaoAnalista, b, 'analise/inicio', { versao: 2 }).expect(200);
  assert.equal(
    (await tr(b, 2).expect(409)).body.codigo,
    'VERSAO_DESATUALIZADA',
  );
  await put(sessaoAnalista, b, { versao: 3, risco: 'ALTO' }).expect(200);
  assert.equal(
    (await tr(b, 3).expect(409)).body.codigo,
    'VERSAO_DESATUALIZADA',
  );
  const doc = await documentoRenda(b);
  await conf(b, {
    versao: 4,
    versaoDocumentoId: doc,
    rendaComprovadaCentavos: 400000,
  }).expect(200);
  assert.equal(
    (await tr(b, 4).expect(409)).body.codigo,
    'VERSAO_DESATUALIZADA',
  );
  await tr(b, 5).expect(200);
});
test('R13 falha do banco em S11 não escreve renda nem justificativa na saída da API', async () => {
  const id = await pedido();
  const doc = await documentoRenda(id);
  await admin.query(
    'CREATE FUNCTION app.rev_f() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.renda_centavos := 0; RETURN NEW; END $$',
  );
  await admin.query(
    'CREATE TRIGGER rev_f BEFORE INSERT ON app.conferencia_renda FOR EACH ROW EXECUTE FUNCTION app.rev_f()',
  );
  const saida = [];
  const orig = {};
  for (const m of ['log', 'warn', 'error', 'info', 'debug']) {
    orig[m] = console[m];
    console[m] = (...a) =>
      saida.push(
        a
          .map((x) =>
            x instanceof Error
              ? `${x.stack} ${JSON.stringify(x)}`
              : typeof x === 'string'
                ? x
                : JSON.stringify(x),
          )
          .join(' '),
      );
  }
  const wo = process.stdout.write,
    we = process.stderr.write;
  process.stdout.write = function (c, ...r) {
    saida.push(String(c));
    return wo.call(this, c, ...r);
  };
  process.stderr.write = function (c, ...r) {
    saida.push(String(c));
    return we.call(this, c, ...r);
  };
  let r;
  try {
    r = await conf(id, {
      versao: 3,
      versaoDocumentoId: doc,
      rendaComprovadaCentavos: 387654,
      justificativa: 'MARCA-SECRETA',
    });
  } finally {
    Object.assign(console, orig);
    process.stdout.write = wo;
    process.stderr.write = we;
    await admin.query('DROP TRIGGER rev_f ON app.conferencia_renda');
    await admin.query('DROP FUNCTION app.rev_f()');
  }
  assert.equal(r.status, 500);
  const t = saida.join('\n') + JSON.stringify(r.body);
  assert.ok(!t.includes('MARCA-SECRETA') && !t.includes('387654'), t);
  assert.ok(saida.length > 0, 'sem diagnóstico');
});
test('R14 recuo em S07 e nos dois relógios de S06 e S11 com várias conferências', async () => {
  instante = T0;
  const id = await pedido();
  const doc = await documentoRenda(id);
  for (const [k, t] of [
    [3, T0],
    [4, T0 - 5000],
    [5, T0 - 9000],
    [6, T0 + 1],
  ]) {
    instante = t;
    await conf(id, {
      versao: k,
      versaoDocumentoId: doc,
      rendaComprovadaCentavos: 400000,
    }).expect(200);
  }
  const l = await tab(
    'SELECT conferida_em,invalidada_em FROM app.conferencia_renda WHERE solicitacao_id=$1 ORDER BY id',
    [id],
  );
  assert.deepEqual(
    l.map((x) => [+x.conferida_em, x.invalidada_em && +x.invalidada_em]),
    [
      [T0, T0],
      [T0, T0],
      [T0, T0 + 1],
      [T0 + 1, null],
    ],
  );
});
test('R15 S07 com histórico de dois eventos e pedido sem nenhum', async () => {
  instante = T0;
  const id = await pedido('SOLICITADA', 3, 2);
  await admin.query(
    "INSERT INTO app.evento_auditoria (solicitacao_id,autor_id,sequencia,tipo,original_id,observacao_auditoria,ocorrido_em,tipo_autor,perfil_autor,versao_pedido) SELECT $1,3,2,'RETIFICACAO',id,'ajuste',$2,'USUARIO','ANALISTA',1 FROM app.evento_auditoria WHERE solicitacao_id=$1",
    [id, new Date(T0)],
  );
  await gravar(sessaoAnalista, id, 'analise/inicio', { versao: 2 }).expect(200);
  assert.deepEqual(
    (
      await tab(
        'SELECT sequencia FROM app.evento_auditoria WHERE solicitacao_id=$1 ORDER BY sequencia',
        [id],
      )
    ).map((x) => x.sequencia),
    [1, 2, 3],
  );
  const v = await pedido('SOLICITADA', 3, 2);
  await admin
    .query('DELETE FROM app.evento_auditoria WHERE solicitacao_id=$1', [v])
    .catch(() => null);
  if (
    !(
      await tab('SELECT 1 FROM app.evento_auditoria WHERE solicitacao_id=$1', [
        v,
      ])
    ).length
  ) {
    await gravar(sessaoAnalista, v, 'analise/inicio', { versao: 2 }).expect(
      500,
    );
    assert.equal(
      (await linha('SELECT status FROM app.solicitacao WHERE id=$1', [v]))
        .status,
      'SOLICITADA',
    );
  }
});
test('R16 mensagens do contrato, CR isolado e hora da resposta com recuo', async () => {
  instante = T0;
  const id = await pedido();
  const doc = await documentoRenda(id);
  const m = async (r, c, t) => {
    assert.equal(r.body.codigo, c);
    assert.equal(r.body.mensagem, t);
  };
  await m(
    await gravar(sessaoAnalista, id, 'analise/pausas', { intervaloId: '1' }),
    'INTERVALO_ALTERADO',
    'Atualize o estado do relógio.',
  );
  await m(
    await conf(id, {
      versao: 3,
      versaoDocumentoId: doc,
      rendaComprovadaCentavos: 1,
    }),
    'JUSTIFICATIVA_OBRIGATORIA',
    'Informe a justificativa da divergência.',
  );
  await conf(id, {
    versao: 3,
    versaoDocumentoId: doc,
    rendaComprovadaCentavos: 400000,
    justificativa: 'a\rb\r\nc',
  }).expect(200);
  assert.equal(
    (
      await linha(
        'SELECT justificativa FROM app.conferencia_renda WHERE solicitacao_id=$1',
        [id],
      )
    ).justificativa,
    'a\nb\nc',
  );
  instante = T0 - 5000;
  const r = await conf(id, {
    versao: 4,
    versaoDocumentoId: doc,
    rendaComprovadaCentavos: 400000,
  }).expect(200);
  assert.equal(r.body.conferencia.conferidaEm, new Date(T0).toISOString());
  const d = (
    await linha(
      'SELECT documento_id AS d FROM app.versao_documento WHERE id=$1',
      [doc],
    )
  ).d;
  const p = (
    await linha(
      'INSERT INTO app.pendencia (solicitacao_id,analista_id,aberta_em) VALUES ($1,3,$2) RETURNING id',
      [id, new Date(T0)],
    )
  ).id;
  const it = (
    await linha(
      "INSERT INTO app.item_pendencia (solicitacao_id,pendencia_id,documento_id,instrucao) VALUES ($1,$2,$3,'x') RETURNING id",
      [id, p, d],
    )
  ).id;
  await admin.query(
    "INSERT INTO app.versao_documento (solicitacao_id,documento_id,item_pendencia_id,titular_id,numero,tipo_documento,confirmada_em,chave_idempotencia,resumo_conteudo,resultado_confirmacao) VALUES ($1,$2,$3,1,2,'HOLERITE',$4,gen_random_uuid(),'r','{}')",
    [id, d, it, new Date(T0)],
  );
  await m(
    await conf(id, {
      versao: 5,
      versaoDocumentoId: doc,
      rendaComprovadaCentavos: 1,
    }),
    'DOCUMENTO_SUPERADO',
    'Selecione a versão atual do documento.',
  );
});
test('R17 minuta usa taxa e prazo próprios e independe do pedido', async () => {
  instante = T0;
  const id = await pedido();
  const doc = await documentoRenda(id);
  // 1000,00 a 10% ao mês em 6x: parcela 22961; sem juros seria 16667. Pedido: 18000.
  await admin.query(
    'UPDATE app.solicitacao SET minuta_valor_centavos=100000,minuta_taxa_bps=1000,minuta_meses=6 WHERE id=$1',
    [id],
  );
  const r = await conf(id, {
    versao: 3,
    versaoDocumentoId: doc,
    rendaComprovadaCentavos: 70000,
    justificativa: 'x',
  }).expect(200);
  assert.deepEqual(
    [r.body.conferencia.excedeLimite, r.body.minutaExcedeLimite],
    [false, true],
  );
});
test('R18 S09 soma três intervalos encerrados', async () => {
  instante = T0;
  const id = await pedido();
  await intervalo(id, T0 - 9000, T0 - 8000);
  await intervalo(id, T0 - 7000, T0 - 5000);
  const u = await intervalo(id, T0 - 4000, T0 - 1000);
  assert.equal(
    (
      await gravar(sessaoAnalista, id, 'analise/retomadas', {
        intervaloId: u,
      }).expect(200)
    ).body.tempoAtivoMs,
    6000,
  );
});
