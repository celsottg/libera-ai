import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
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
let instante = Date.parse('2026-01-01T00:00:00.000Z');
let relogioAvanca = false;
let leiturasRelogio = 0;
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
          leiturasRelogio++;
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
            expiraEm: instante + 3600000,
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
test('transferência revoga acesso do antigo responsável e dá acesso ao novo', async () => {
  const id = await criarPedido();
  const atribuido = await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  validarContrato('S05', atribuido);
  const transferido = await gravar(sessaoAnalista, id, 'transferencias', {
    versao: 2,
    analistaId: '4',
  }).expect(200);
  validarContrato('S06', transferido);
  assert.deepEqual(transferido.body, { id, versao: 3, transferida: true });
  for (const rota of [
    `/api/v1/solicitacoes/${id}`,
    `/api/v1/solicitacoes/${id}/arquivos/1`,
  ])
    await request(app.getHttpServer())
      .get(rota)
      .set('Cookie', sessaoAnalista.cookie)
      .expect(403);
  await request(app.getHttpServer())
    .post(`/api/v1/solicitacoes/${id}/revelacoes`)
    .set('Origin', origem)
    .set('Cookie', sessaoAnalista.cookie)
    .set('X-CSRF-Token', sessaoAnalista.csrf)
    .send({ campo: 'CPF' })
    .expect(403);
  await gravar(sessaoAnalista, id, 'transferencias', {
    versao: 3,
    analistaId: '3',
  }).expect(403);
  const detalhe = await request(app.getHttpServer())
    .get(`/api/v1/solicitacoes/${id}`)
    .set('Cookie', sessaoOutro.cookie)
    .expect(200);
  validarContrato('S03', detalhe);
});
test('fila nega cliente e não expõe dados privados', async () => {
  await criarPedido();
  const negado = await request(app.getHttpServer())
    .get('/api/v1/solicitacoes')
    .set('Cookie', sessaoA.cookie)
    .expect(403);
  validarContrato('S04', negado);
  const fila = await request(app.getHttpServer())
    .get('/api/v1/solicitacoes')
    .set('Cookie', sessaoAnalista.cookie)
    .expect(200);
  validarContrato('S04', fila);
  assert.ok(fila.body.itens.length > 0);
  for (const proibido of ['cpf', 'renda', 'percentual', 'maiorParcela'])
    assert.ok(
      !JSON.stringify(fila.body).toLowerCase().includes(proibido.toLowerCase()),
      proibido,
    );
});
test('faixa invertida retorna FAIXA_INVALIDA', async () => {
  const r = await request(app.getHttpServer())
    .get('/api/v1/solicitacoes?valorMinCentavos=2&valorMaxCentavos=1')
    .set('Cookie', sessaoAnalista.cookie)
    .expect(422);
  validarContrato('S04', r);
  assert.equal(r.body.codigo, 'FAIXA_INVALIDA');
});

test('dois S05 disputam a mesma versão com bloqueio observado', async () => {
  const id = await criarPedido();
  const vigia = new pg.Client({ connectionString: container.adminUrl });
  await vigia.connect();
  await admin.query('BEGIN');
  await admin.query('SELECT id FROM app.solicitacao WHERE id=$1 FOR UPDATE', [
    id,
  ]);
  const tentativas = [
    gravar(sessaoAnalista, id, 'atribuicoes', {
      versao: 1,
      analistaId: '3',
    }).then((r) => r),
    gravar(sessaoOutro, id, 'atribuicoes', { versao: 1, analistaId: '4' }).then(
      (r) => r,
    ),
  ];
  let bloqueadas = 0;
  try {
    const limite = Date.now() + 2000;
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
  assert.ok(
    bloqueadas >= 2,
    'duas requisições devem aguardar o bloqueio do pedido',
  );
  assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 409]);
  assert.equal(
    respostas.find((r) => r.status === 409).body.codigo,
    'RESPONSAVEL_DEFINIDO',
  );
  const registros = await admin.query(
    'SELECT count(*)::int AS n FROM app.atribuicao WHERE solicitacao_id=$1',
    [id],
  );
  assert.equal(registros.rows[0].n, 1);
});

test('falha na gravação da atribuição desfaz também a alteração do pedido', async () => {
  const id = await criarPedido();
  const antes = (
    await admin.query(
      'SELECT responsavel_id, versao, status FROM app.solicitacao WHERE id=$1',
      [id],
    )
  ).rows[0];
  await admin.query(
    "CREATE FUNCTION app.t09_falhar_atribuicao() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha fictícia'; END $$",
  );
  await admin.query(
    'CREATE TRIGGER t09_falhar_atribuicao BEFORE INSERT ON app.atribuicao FOR EACH ROW EXECUTE FUNCTION app.t09_falhar_atribuicao()',
  );
  try {
    const r = await gravar(sessaoAnalista, id, 'atribuicoes', {
      versao: 1,
      analistaId: '3',
    });
    assert.ok(r.status >= 500);
    const depois = (
      await admin.query(
        'SELECT responsavel_id, versao, status FROM app.solicitacao WHERE id=$1',
        [id],
      )
    ).rows[0];
    assert.deepEqual(depois, antes);
    assert.equal(
      (
        await admin.query(
          'SELECT count(*)::int AS n FROM app.atribuicao WHERE solicitacao_id=$1',
          [id],
        )
      ).rows[0].n,
      0,
    );
  } finally {
    await admin.query('DROP TRIGGER t09_falhar_atribuicao ON app.atribuicao');
    await admin.query('DROP FUNCTION app.t09_falhar_atribuicao()');
  }
});

test('S04 combina filtros por E e aceita limites inclusivos e valores enormes', async () => {
  const id = await criarPedido();
  const consultar = (query) =>
    request(app.getHttpServer())
      .get(`/api/v1/solicitacoes?${query}`)
      .set('Cookie', sessaoAnalista.cookie);
  const exato = await consultar(
    'modalidade=PESSOAL&status=SOLICITADA&risco=SEM_CLASSIFICACAO&valorMinCentavos=100000&valorMaxCentavos=100000',
  ).expect(200);
  validarContrato('S04', exato);
  assert.ok(exato.body.itens.some((item) => item.id === id));
  for (const filtro of [
    'valorMinCentavos=100001',
    'valorMaxCentavos=99999',
    'status=CONTRATADA',
    'risco=ALTO',
    'modalidade=VEICULOS',
  ]) {
    const r = await consultar(filtro).expect(200);
    assert.ok(!r.body.itens.some((item) => item.id === id), filtro);
  }
  const enorme = await consultar(
    'valorMinCentavos=99999999999999999999999999999999999999',
  ).expect(200);
  assert.deepEqual(enorme.body.itens, []);
  const maximo = await consultar(
    'valorMaxCentavos=99999999999999999999999999999999999999',
  ).expect(200);
  assert.ok(maximo.body.itens.some((item) => item.id === id));
});

test('S04 desempata pedidos enviados no mesmo instante pelo id decrescente', async () => {
  const primeiro = await criarPedido();
  const segundo = await criarPedido();
  const r = await request(app.getHttpServer())
    .get('/api/v1/solicitacoes?tamanho=100')
    .set('Cookie', sessaoAnalista.cookie)
    .expect(200);
  const ids = r.body.itens.map((item) => item.id);
  assert.ok(ids.indexOf(segundo) >= 0 && ids.indexOf(primeiro) >= 0);
  assert.ok(ids.indexOf(segundo) < ids.indexOf(primeiro));
});

test('S06 fecha somente intervalo aberto e preserva status, risco, minuta e auditoria', async () => {
  for (const modo of ['aberto', 'pausado', 'sem intervalo']) {
    const id = await criarPedido();
    await gravar(sessaoAnalista, id, 'atribuicoes', {
      versao: 1,
      analistaId: '3',
    }).expect(200);
    await admin.query(
      "UPDATE app.solicitacao SET status=$2::app.status_pedido, risco='MEDIO', minuta_valor_centavos=$3, minuta_taxa_bps=$4, minuta_meses=$5 WHERE id=$1",
      [
        id,
        modo === 'sem intervalo' ? 'APROVADA' : 'EM_ANALISE',
        modo === 'sem intervalo' ? null : 100000,
        modo === 'sem intervalo' ? null : 100,
        modo === 'sem intervalo' ? null : 6,
      ],
    );
    if (modo !== 'sem intervalo') {
      await admin.query(
        `INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em,encerrado_em,motivo_fim)
        VALUES ($1,3,$2,$3,$4)`,
        [
          id,
          new Date(instante - 2000),
          modo === 'pausado' ? new Date(instante - 1000) : null,
          modo === 'pausado' ? 'PAUSA' : null,
        ],
      );
    }
    const antes = (
      await admin.query(
        'SELECT status, risco, minuta_valor_centavos, minuta_taxa_bps, minuta_meses FROM app.solicitacao WHERE id=$1',
        [id],
      )
    ).rows[0];
    const auditoria = (
      await admin.query(
        'SELECT * FROM app.evento_auditoria WHERE solicitacao_id=$1 ORDER BY id',
        [id],
      )
    ).rows;
    const transferencia = await gravar(sessaoAnalista, id, 'transferencias', {
      versao: 2,
      analistaId: '4',
    }).expect(200);
    validarContrato('S06', transferencia);
    assert.deepEqual(
      (
        await admin.query(
          'SELECT status, risco, minuta_valor_centavos, minuta_taxa_bps, minuta_meses FROM app.solicitacao WHERE id=$1',
          [id],
        )
      ).rows[0],
      antes,
    );
    assert.deepEqual(
      (
        await admin.query(
          'SELECT * FROM app.evento_auditoria WHERE solicitacao_id=$1 ORDER BY id',
          [id],
        )
      ).rows,
      auditoria,
    );
    const intervalos = (
      await admin.query(
        'SELECT encerrado_em, motivo_fim FROM app.intervalo_analise WHERE solicitacao_id=$1',
        [id],
      )
    ).rows;
    if (modo === 'sem intervalo') assert.equal(intervalos.length, 0);
    else if (modo === 'pausado') {
      assert.equal(intervalos[0].motivo_fim, 'PAUSA');
      assert.equal(intervalos[0].encerrado_em.getTime(), instante - 1000);
    } else {
      assert.equal(intervalos[0].motivo_fim, 'TRANSFERENCIA');
      assert.equal(intervalos[0].encerrado_em.getTime(), instante);
    }
  }
});

test('A5 limites acima do INTEGER e faixa invertida além da precisão de Number', async () => {
  const id = await criarPedido();
  const buscar = (q) =>
    request(app.getHttpServer())
      .get(`/api/v1/solicitacoes?${q}`)
      .set('Cookie', sessaoAnalista.cookie);
  assert.deepEqual(
    (await buscar('valorMinCentavos=2147483648').expect(200)).body.itens,
    [],
  );
  const maximo = await buscar('valorMaxCentavos=2147483648').expect(200);
  assert.ok(maximo.body.itens.some((i) => i.id === id));
  const faixa = await buscar(
    'valorMinCentavos=9007199254740993&valorMaxCentavos=9007199254740992',
  ).expect(422);
  assert.equal(faixa.body.codigo, 'FAIXA_INVALIDA');
});

test('A6 existência e vínculo precedem corpo JSON nulo ou lista', async () => {
  const id = await criarPedido();
  for (const corpo of [null, []]) {
    for (const operacao of ['atribuicoes', 'transferencias']) {
      const r = await request(app.getHttpServer())
        .post(`/api/v1/solicitacoes/999999999/${operacao}`)
        .set('Origin', origem)
        .set('Cookie', sessaoAnalista.cookie)
        .set('X-CSRF-Token', sessaoAnalista.csrf)
        .set('Content-Type', 'application/json')
        .send(JSON.stringify(corpo))
        .expect(404);
      validarContrato(operacao === 'atribuicoes' ? 'S05' : 'S06', r);
    }
    const negado = await request(app.getHttpServer())
      .post(`/api/v1/solicitacoes/${id}/transferencias`)
      .set('Origin', origem)
      .set('Cookie', sessaoAnalista.cookie)
      .set('X-CSRF-Token', sessaoAnalista.csrf)
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(corpo))
      .expect(403);
    assert.equal(negado.body.codigo, 'ACESSO_NEGADO');
  }
});

test('A2 atribui e transfere a destino ativo com e sem pergunta configurada', async () => {
  for (const configurada of [true, false]) {
    await admin.query(
      'UPDATE app.usuario SET pergunta_codigo=$1, resposta_hash=$2 WHERE id=4',
      [
        configurada ? 'PRIMEIRO_ANIMAL' : null,
        configurada ? 'hash-ficticio' : null,
      ],
    );
    const primeiro = await criarPedido();
    const atribuida = await gravar(sessaoAnalista, primeiro, 'atribuicoes', {
      versao: 1,
      analistaId: '4',
    }).expect(200);
    validarContrato('S05', atribuida);
    const segundo = await criarPedido();
    await gravar(sessaoAnalista, segundo, 'atribuicoes', {
      versao: 1,
      analistaId: '3',
    }).expect(200);
    const transferida = await gravar(
      sessaoAnalista,
      segundo,
      'transferencias',
      { versao: 2, analistaId: '4' },
    ).expect(200);
    validarContrato('S06', transferida);
  }
  await admin.query(
    "UPDATE app.usuario SET pergunta_codigo='PRIMEIRO_ANIMAL', resposta_hash='hash-ficticio' WHERE id=4",
  );
});

test('A3 relógio é lido após bloqueio enquanto outro processo abre intervalo', async () => {
  const id = await criarPedido();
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
  leiturasRelogio = 0;
  relogioAvanca = true;
  const resposta = gravar(sessaoAnalista, id, 'transferencias', {
    versao: 2,
    analistaId: '4',
  }).then((r) => r);
  let bloqueada = false;
  try {
    const limite = Date.now() + 2000;
    while (Date.now() < limite) {
      const r = await vigia.query(
        "SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND query ILIKE '%FOR UPDATE%' AND pid <> pg_backend_pid()",
      );
      if (r.rows[0].n > 0) {
        bloqueada = true;
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    await admin.query(
      'INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em) VALUES ($1,3,$2)',
      [id, new Date(instante + 1)],
    );
  } finally {
    await admin.query('COMMIT');
    await vigia.end();
  }
  const r = await resposta;
  relogioAvanca = false;
  assert.ok(bloqueada, 'S06 precisa aguardar o bloqueio');
  assert.equal(r.status, 200);
  // O relógio é compartilhado também com sessão e limitador HTTP.
  assert.ok(leiturasRelogio >= 1);
  const intervalo = (
    await admin.query(
      'SELECT iniciado_em, encerrado_em FROM app.intervalo_analise WHERE solicitacao_id=$1',
      [id],
    )
  ).rows[0];
  assert.ok(intervalo.encerrado_em >= intervalo.iniciado_em);
});

test('A4 relógio limita intervalo futuro a zero e desempata início igual pelo maior id', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  const futuro = new Date(instante + 5000);
  await admin.query(
    "INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em,encerrado_em,motivo_fim) VALUES ($1,3,$2,$2,'PAUSA')",
    [id, futuro],
  );
  const aberto = (
    await admin.query(
      'INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em) VALUES ($1,3,$2) RETURNING id',
      [id, futuro],
    )
  ).rows[0].id;
  const resposta = await request(app.getHttpServer())
    .get(`/api/v1/solicitacoes/${id}`)
    .set('Cookie', sessaoAnalista.cookie)
    .expect(200);
  validarContrato('S03', resposta);
  assert.equal(resposta.body.relogio.tempoAtivoMs, 0);
  assert.equal(
    resposta.body.relogio.ultimoIntervalo.intervaloId,
    String(aberto),
  );
  assert.equal(resposta.body.relogio.ultimoIntervalo.encerradoEm, null);
});

test('duas transferências simultâneas do mesmo responsável só permitem uma troca', async () => {
  const id = await criarPedido();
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
    gravar(sessaoAnalista, id, 'transferencias', {
      versao: 2,
      analistaId: '4',
    }).then((r) => r),
  );
  let bloqueadas = 0;
  try {
    const limite = Date.now() + 2000;
    while (Date.now() < limite) {
      bloqueadas = (
        await vigia.query(
          "SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND query ILIKE '%FOR UPDATE%' AND pid <> pg_backend_pid()",
        )
      ).rows[0].n;
      if (bloqueadas >= 2) break;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  } finally {
    await admin.query('COMMIT');
    await vigia.end();
  }
  const respostas = await Promise.all(tentativas);
  assert.ok(bloqueadas >= 2);
  assert.deepEqual(respostas.map((r) => r.status).sort(), [200, 403]);
  assert.equal(
    respostas.find((r) => r.status === 403).body.codigo,
    'ACESSO_NEGADO',
  );
  const atribuicoes = (
    await admin.query(
      'SELECT origem_id, destino_id, versao FROM app.atribuicao WHERE solicitacao_id=$1 ORDER BY versao',
      [id],
    )
  ).rows;
  assert.equal(atribuicoes.length, 2);
  assert.deepEqual(
    atribuicoes.map((a) => Number(a.versao)),
    [2, 3],
  );
});

test('versão fora de INTEGER é conflito e destinos inválidos compartilham o código', async () => {
  const livre = await criarPedido();
  for (const operacao of ['atribuicoes', 'transferencias']) {
    const id = operacao === 'atribuicoes' ? livre : await criarPedido();
    if (operacao === 'transferencias')
      await gravar(sessaoAnalista, id, 'atribuicoes', {
        versao: 1,
        analistaId: '3',
      }).expect(200);
    const atual = operacao === 'atribuicoes' ? 1 : 2;
    const grande = await gravar(sessaoAnalista, id, operacao, {
      versao: 2147483648,
      analistaId: '4',
    }).expect(409);
    assert.equal(grande.body.codigo, 'VERSAO_DESATUALIZADA');
    for (const destino of ['1', '999999999']) {
      const invalido = await gravar(sessaoAnalista, id, operacao, {
        versao: atual,
        analistaId: destino,
      }).expect(422);
      assert.equal(invalido.body.codigo, 'DESTINO_INATIVO');
    }
  }
});

test('A7 SEM_CLASSIFICACAO distingue risco nulo de classificado e recusa nomes herdados', async () => {
  const sem = await criarPedido();
  const com = await criarPedido();
  await admin.query("UPDATE app.solicitacao SET risco='ALTO' WHERE id=$1", [
    com,
  ]);
  const consulta = (filtro) =>
    request(app.getHttpServer())
      .get(`/api/v1/solicitacoes?risco=${filtro}&tamanho=100`)
      .set('Cookie', sessaoAnalista.cookie);
  const nulos = await consulta('SEM_CLASSIFICACAO').expect(200);
  assert.ok(nulos.body.itens.some((item) => item.id === sem));
  assert.ok(!nulos.body.itens.some((item) => item.id === com));
  const altos = await consulta('ALTO').expect(200);
  assert.ok(altos.body.itens.some((item) => item.id === com));
  assert.ok(!altos.body.itens.some((item) => item.id === sem));
  const rejeitado = await consulta('toString').expect(422);
  assert.equal(rejeitado.body.codigo, 'CAMPO_INVALIDO');
});

for (const operacao of ['S26', 'S27']) {
  test(`${operacao} em curso termina antes de S06 trocar o vínculo`, async () => {
    const id = await criarPedido();
    await gravar(sessaoAnalista, id, 'atribuicoes', {
      versao: 1,
      analistaId: '3',
    }).expect(200);
    let arquivoId;
    if (operacao === 'S27') {
      const doc = (
        await admin.query(
          "INSERT INTO app.documento (solicitacao_id,categoria,descricao) VALUES ($1,'IDENTIDADE','Identidade') RETURNING id",
          [id],
        )
      ).rows[0].id;
      const versao = (
        await admin.query(
          "INSERT INTO app.versao_documento (solicitacao_id,documento_id,titular_id,numero,tipo_documento,confirmada_em,chave_idempotencia,resumo_conteudo,resultado_confirmacao) VALUES ($1,$2,1,1,'RG',$3,gen_random_uuid(),'resumo','{}') RETURNING id",
          [id, doc, new Date(instante)],
        )
      ).rows[0].id;
      const objeto = `qa-t09/${id}.pdf`;
      const bytes = Buffer.from('%PDF-1.7');
      objetos.set(objeto, {
        bytes,
        tipo: 'application/pdf',
        criadoEm: instante,
      });
      arquivoId = (
        await admin.query(
          "INSERT INTO app.arquivo (solicitacao_id,versao_id,posicao,objeto_storage,nome_original,tipo_mime,tamanho_bytes,enviado_em) VALUES ($1,$2,1,$3,'arquivo.pdf','application/pdf',$4,$5) RETURNING id",
          [id, versao, objeto, bytes.length, new Date(instante)],
        )
      ).rows[0].id;
    }
    await admin.query(
      'CREATE OR REPLACE FUNCTION app.t09_barreira_acesso() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_advisory_xact_lock(918273600); RETURN NEW; END $$',
    );
    await admin.query(
      'CREATE TRIGGER t09_barreira_acesso BEFORE INSERT ON app.acesso_restrito FOR EACH ROW EXECUTE FUNCTION app.t09_barreira_acesso()',
    );
    await admin.query('SELECT pg_advisory_lock(918273600)');
    const vigia = new pg.Client({ connectionString: container.adminUrl });
    await vigia.connect();
    const leitura =
      operacao === 'S26'
        ? request(app.getHttpServer())
            .post(`/api/v1/solicitacoes/${id}/revelacoes`)
            .set('Origin', origem)
            .set('Cookie', sessaoAnalista.cookie)
            .set('X-CSRF-Token', sessaoAnalista.csrf)
            .send({ campo: 'CPF' })
            .then((r) => r)
        : request(app.getHttpServer())
            .get(`/api/v1/solicitacoes/${id}/arquivos/${arquivoId}`)
            .set('Cookie', sessaoAnalista.cookie)
            .then((r) => r);
    let aguardouLeitura = false;
    let aguardouTransferencia = false;
    let troca;
    try {
      const limite = Date.now() + 2000;
      while (Date.now() < limite) {
        const r = await vigia.query(
          "SELECT count(*)::int AS n FROM pg_locks WHERE locktype='advisory' AND NOT granted AND objid=918273600",
        );
        if (r.rows[0].n > 0) {
          aguardouLeitura = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      troca = gravar(sessaoAnalista, id, 'transferencias', {
        versao: 2,
        analistaId: '4',
      }).then((r) => r);
      while (Date.now() < limite) {
        const r = await vigia.query(
          "SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type='Lock' AND query ILIKE '%FOR UPDATE%' AND pid <> pg_backend_pid()",
        );
        if (r.rows[0].n > 0) {
          aguardouTransferencia = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
    } finally {
      await admin.query('SELECT pg_advisory_unlock(918273600)');
      await vigia.end();
    }
    try {
      const [l, t] = await Promise.all([leitura, troca]);
      assert.ok(
        aguardouLeitura && aguardouTransferencia,
        'ambas as barreiras precisam ser observadas',
      );
      assert.equal(l.status, 200);
      assert.equal(t.status, 200);
      const registros = (
        await admin.query(
          'SELECT ocorrido_em FROM app.acesso_restrito WHERE solicitacao_id=$1',
          [id],
        )
      ).rows;
      const atribuicao = (
        await admin.query(
          'SELECT atribuida_em FROM app.atribuicao WHERE solicitacao_id=$1 AND versao=3',
          [id],
        )
      ).rows[0];
      assert.equal(registros.length, 1);
      assert.ok(registros[0].ocorrido_em <= atribuicao.atribuida_em);
    } finally {
      await admin.query(
        'DROP TRIGGER t09_barreira_acesso ON app.acesso_restrito',
      );
      await admin.query('DROP FUNCTION app.t09_barreira_acesso()');
    }
  });
}

test('S04 total e itens usam a mesma fotografia apesar de inserção intermediária', async () => {
  await criarPedido();
  const { criarPrisma } = apiRequire('./src/infra/prisma.ts');
  const { ConsultasPrisma } = apiRequire(
    './src/modules/solicitacoes/infra/consultas-prisma.ts',
  );
  const prisma = criarPrisma(container.apiUrl);
  let inserido;
  let chamadas = 0;
  const estendido = prisma.$extends({
    query: {
      solicitacao: {
        async count({ args, query }) {
          const total = await query(args);
          chamadas++;
          inserido = await criarPedido();
          return total;
        },
      },
    },
  });
  try {
    const antes = (
      await admin.query('SELECT count(*)::int AS n FROM app.solicitacao')
    ).rows[0].n;
    const resultado = await new ConsultasPrisma(estendido).lerFila({
      pagina: 1,
      tamanho: 100,
    });
    assert.equal(chamadas, 1);
    assert.equal(resultado.total, antes);
    assert.equal(resultado.itens.length, antes);
    assert.ok(!resultado.itens.some((item) => item.id === inserido));
    assert.equal(
      (await admin.query('SELECT count(*)::int AS n FROM app.solicitacao'))
        .rows[0].n,
      antes + 1,
    );
  } finally {
    await prisma.$disconnect();
  }
});

test('S03 responsável mantém dados em máscara e titular não recebe campos internos', async () => {
  const id = await criarPedido();
  await admin.query(
    "INSERT INTO app.evento_auditoria (solicitacao_id,autor_id,sequencia,tipo,novo_status,ocorrido_em,tipo_autor,perfil_autor,versao_pedido) VALUES ($1,1,1,'CRIACAO','SOLICITADA',$2,'USUARIO','CLIENTE',1)",
    [id, new Date(instante)],
  );
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  const detalhe = (sessao) =>
    request(app.getHttpServer())
      .get(`/api/v1/solicitacoes/${id}`)
      .set('Cookie', sessao.cookie);
  const responsavel = await detalhe(sessaoAnalista).expect(200);
  const titular = await detalhe(sessaoA).expect(200);
  validarContrato('S03', responsavel);
  validarContrato('S03', titular);
  assert.equal(responsavel.body.visao, 'RESPONSAVEL');
  assert.equal(titular.body.visao, 'TITULAR');
  for (const chave of [
    'cronologia',
    'justificativa',
    'rendaCentavos',
    'observacaoAuditoria',
    'authId',
  ])
    assert.ok(!JSON.stringify(responsavel.body).includes(`"${chave}"`), chave);
  for (const chave of [
    'risco',
    'minuta',
    'conferencia',
    'alertaInicial',
    'relogio',
  ])
    assert.ok(!JSON.stringify(titular.body).includes(`"${chave}"`), chave);
  assert.ok(!JSON.stringify(responsavel.body).includes(usuarios[0].cpf));
});

test('S04 a S06 e os logs não revelam marcadores privados', async () => {
  const id = await criarPedido();
  const marcadores = [
    usuarios[0].cpf,
    usuarios[0].nome,
    usuarios[2].nome,
    '400000',
    '18000',
    '100000',
    'Finalidade fictícia',
  ];
  const logs = [];
  const originais = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
  };
  for (const nivel of Object.keys(originais))
    console[nivel] = (...argumentos) => logs.push(argumentos);
  try {
    const fila = await request(app.getHttpServer())
      .get('/api/v1/solicitacoes?tamanho=100')
      .set('Cookie', sessaoAnalista.cookie)
      .expect(200);
    const atribuida = await gravar(sessaoAnalista, id, 'atribuicoes', {
      versao: 1,
      analistaId: '3',
    }).expect(200);
    const transferida = await gravar(sessaoAnalista, id, 'transferencias', {
      versao: 2,
      analistaId: '4',
    }).expect(200);
    const respostas = JSON.stringify([
      fila.body,
      atribuida.body,
      transferida.body,
    ]);
    for (const palavra of [
      usuarios[0].cpf,
      'rendaDeclarada',
      'maiorParcela',
      'percentual',
      'justificativa',
      'observacaoAuditoria',
      'minuta',
    ])
      assert.ok(!respostas.includes(palavra), palavra);
    const saida = JSON.stringify(logs);
    for (const marcador of marcadores)
      assert.ok(
        !saida.includes(marcador),
        'log não deve conter marcadores privados',
      );
  } finally {
    Object.assign(console, originais);
  }
});

test('P4 destino inativo e pendente rejeitado em S05 e S06 sem novo histórico', async () => {
  try {
    for (const situacao of ['INATIVA', 'PENDENTE']) {
      await admin.query(
        'UPDATE app.usuario SET situacao=$2::app.situacao_conta WHERE id=$1',
        [4, situacao],
      );
      for (const operacao of ['atribuicoes', 'transferencias']) {
        const id = await criarPedido();
        if (operacao === 'transferencias')
          await gravar(sessaoAnalista, id, 'atribuicoes', {
            versao: 1,
            analistaId: '3',
          }).expect(200);
        const antes = (
          await admin.query(
            'SELECT * FROM app.atribuicao WHERE solicitacao_id=$1 ORDER BY id',
            [id],
          )
        ).rows;
        const r = await gravar(sessaoAnalista, id, operacao, {
          versao: operacao === 'atribuicoes' ? 1 : 2,
          analistaId: '4',
        }).expect(422);
        assert.equal(r.body.codigo, 'DESTINO_INATIVO');
        assert.deepEqual(
          (
            await admin.query(
              'SELECT * FROM app.atribuicao WHERE solicitacao_id=$1 ORDER BY id',
              [id],
            )
          ).rows,
          antes,
        );
      }
    }
  } finally {
    await admin.query("UPDATE app.usuario SET situacao='ATIVA' WHERE id=4");
  }
});

test('R6 P11 P12 atribuição e transferência registram autor, origem e destino reais', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '4',
  }).expect(200);
  await gravar(sessaoOutro, id, 'transferencias', {
    versao: 2,
    analistaId: '3',
  }).expect(200);
  const historico = (
    await admin.query(
      'SELECT autor_id, origem_id, destino_id, versao FROM app.atribuicao WHERE solicitacao_id=$1 ORDER BY versao',
      [id],
    )
  ).rows;
  assert.deepEqual(historico, [
    { autor_id: '3', origem_id: null, destino_id: '4', versao: 2 },
    { autor_id: '4', origem_id: '4', destino_id: '3', versao: 3 },
  ]);
});

test('P18 P19 transferência preserva pendência, itens e auditoria existente', async () => {
  const id = await criarPedido();
  await admin.query(
    "INSERT INTO app.evento_auditoria (solicitacao_id,autor_id,sequencia,tipo,novo_status,ocorrido_em,tipo_autor,perfil_autor,versao_pedido) VALUES ($1,1,1,'CRIACAO','SOLICITADA',$2,'USUARIO','CLIENTE',1)",
    [id, new Date(instante)],
  );
  const eventos = async () =>
    (
      await admin.query(
        'SELECT * FROM app.evento_auditoria WHERE solicitacao_id=$1 ORDER BY id',
        [id],
      )
    ).rows;
  const antesAtribuicao = await eventos();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  assert.deepEqual(await eventos(), antesAtribuicao);
  await admin.query(
    "UPDATE app.solicitacao SET status='PENDENTE_DOCUMENTACAO' WHERE id=$1",
    [id],
  );
  const pendencia = (
    await admin.query(
      'INSERT INTO app.pendencia (solicitacao_id,analista_id,aberta_em) VALUES ($1,3,$2) RETURNING id',
      [id, new Date(instante)],
    )
  ).rows[0].id;
  const documento = (
    await admin.query(
      "INSERT INTO app.documento (solicitacao_id,categoria,descricao) VALUES ($1,'COMPLEMENTAR','Comprovante fictício') RETURNING id",
      [id],
    )
  ).rows[0].id;
  await admin.query(
    'INSERT INTO app.item_pendencia (solicitacao_id,pendencia_id,documento_id,instrucao) VALUES ($1,$2,$3,$4)',
    [id, pendencia, documento, 'Enviar comprovante fictício'],
  );
  await criarConferencia(id, 433334);
  await admin.query(
    "INSERT INTO app.comentario (solicitacao_id,autor_id,perfil_autor,mensagem,criado_em) VALUES ($1,3,'ANALISTA','Mensagem fictícia',$2)",
    [id, new Date(instante)],
  );
  const foto = async () => ({
    conferencia: (
      await admin.query(
        'SELECT * FROM app.conferencia_renda WHERE solicitacao_id=$1 ORDER BY id',
        [id],
      )
    ).rows,
    conversa: (
      await admin.query(
        'SELECT * FROM app.comentario WHERE solicitacao_id=$1 ORDER BY id',
        [id],
      )
    ).rows,
    pendencias: (
      await admin.query(
        'SELECT * FROM app.pendencia WHERE solicitacao_id=$1 ORDER BY id',
        [id],
      )
    ).rows,
    itens: (
      await admin.query(
        'SELECT * FROM app.item_pendencia WHERE solicitacao_id=$1 ORDER BY id',
        [id],
      )
    ).rows,
    eventos: await eventos(),
  });
  const antes = await foto();
  await gravar(sessaoAnalista, id, 'transferencias', {
    versao: 2,
    analistaId: '4',
  }).expect(200);
  assert.deepEqual(await foto(), antes);
});

async function criarConferencia(id, renda, invalidada = false) {
  const doc = (
    await admin.query(
      "INSERT INTO app.documento (solicitacao_id,categoria,descricao) VALUES ($1,'RENDA','Renda fictícia') RETURNING id",
      [id],
    )
  ).rows[0].id;
  const versao = (
    await admin.query(
      "INSERT INTO app.versao_documento (solicitacao_id,documento_id,titular_id,numero,tipo_documento,confirmada_em,chave_idempotencia,resumo_conteudo,resultado_confirmacao) VALUES ($1,$2,1,1,'HOLERITE',$3,gen_random_uuid(),'resumo','{}') RETURNING id",
      [id, doc, new Date(instante)],
    )
  ).rows[0].id;
  await admin.query(
    "INSERT INTO app.arquivo (solicitacao_id,versao_id,posicao,objeto_storage,nome_original,tipo_mime,tamanho_bytes,enviado_em) VALUES ($1,$2,1,$3,'renda.pdf','application/pdf',8,$4)",
    [id, versao, `qa-conferencia/${id}.pdf`, new Date(instante)],
  );
  await admin.query(
    'INSERT INTO app.conferencia_renda (solicitacao_id,versao_documento_id,analista_id,renda_centavos,justificativa,conferida_em,invalidada_em,motivo_invalidacao) VALUES ($1,$2,3,$3,$4,$5,$6,$7)',
    [
      id,
      versao,
      renda,
      'justificativa privada fictícia',
      new Date(instante),
      invalidada ? new Date(instante) : null,
      invalidada ? 'documento substituído' : null,
    ],
  );
  return String(versao);
}

test('A4 D3 D7 D8 conferência vigente é exata, sigilosa e usa limite de 30%; invalidada não aparece', async () => {
  for (const [renda, excede, invalidada] of [
    [433333, true, false],
    [433334, false, false],
    [433333, false, true],
  ]) {
    const id = await criarPedido();
    await gravar(sessaoAnalista, id, 'atribuicoes', {
      versao: 1,
      analistaId: '3',
    }).expect(200);
    await admin.query(
      "UPDATE app.solicitacao SET valor_centavos=200000, maior_parcela_centavos=130000, alerta_inicial=true, status='EM_ANALISE', risco='MEDIO', minuta_valor_centavos=150000, minuta_taxa_bps=200, minuta_meses=8 WHERE id=$1",
      [id],
    );
    const versaoDocumentoId = await criarConferencia(id, renda, invalidada);
    const r = await request(app.getHttpServer())
      .get(`/api/v1/solicitacoes/${id}`)
      .set('Cookie', sessaoAnalista.cookie)
      .expect(200);
    validarContrato('S03', r);
    assert.deepEqual(
      r.body.conferencia,
      invalidada
        ? null
        : {
            versaoDocumentoId,
            conferidaEm: new Date(instante).toISOString(),
            excedeLimite: excede,
          },
    );
    assert.equal(
      r.body.rendaComprovadaMascarada,
      invalidada ? null : 'R$ ••••,••',
    );
    assert.ok(!JSON.stringify(r.body).includes(String(renda)));
    assert.ok(
      !JSON.stringify(r.body).includes('justificativa privada fictícia'),
    );
    assert.equal(r.body.risco, 'MEDIO');
    assert.equal(r.body.alertaInicial, true);
    assert.deepEqual(r.body.minuta, {
      valorCentavos: 150000,
      taxaMensal: '0.02',
      parcelas: 8,
    });
    assert.equal(r.body.nomeCliente, usuarios[0].nome);
  }
});

test('dado inconsistente S03 retorna 500 e não 503 em ambas as visões', async () => {
  const id = await criarPedido();
  const titular = await request(app.getHttpServer())
    .get(`/api/v1/solicitacoes/${id}`)
    .set('Cookie', sessaoA.cookie)
    .expect(500);
  assert.equal(titular.body.codigo, 'ERRO_INTERNO');
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET status='APROVADA' WHERE id=$1",
    [id],
  );
  const responsavel = await request(app.getHttpServer())
    .get(`/api/v1/solicitacoes/${id}`)
    .set('Cookie', sessaoAnalista.cookie)
    .expect(500);
  assert.equal(responsavel.body.codigo, 'ERRO_INTERNO');
});

test('L2 L4 L5 L15 L16 L18 L19 fila ordena, pagina e mantém total filtrado inclusive além do fim', async () => {
  const ids = [];
  for (const deslocamento of [3000, 1000, 5000, 2000, 4000]) {
    const id = await criarPedido();
    await admin.query(
      'UPDATE app.solicitacao SET valor_centavos=234567, enviada_em=$2 WHERE id=$1',
      [id, new Date(instante + deslocamento)],
    );
    ids.push({ id, deslocamento });
  }
  const ordenados = ids
    .sort((a, b) => b.deslocamento - a.deslocamento)
    .map((item) => item.id);
  const busca = (pagina) =>
    request(app.getHttpServer())
      .get(
        `/api/v1/solicitacoes?valorMinCentavos=234567&valorMaxCentavos=234567&tamanho=2&pagina=${pagina}`,
      )
      .set('Cookie', sessaoAnalista.cookie);
  const segunda = await busca('2').expect(200);
  assert.equal(segunda.body.total, 5);
  assert.deepEqual(
    segunda.body.itens.map((item) => item.id),
    ordenados.slice(2, 4),
  );
  for (const pagina of ['4', '99999999999999999999999']) {
    const r = await busca(pagina).expect(200);
    assert.equal(r.body.total, 5);
    assert.deepEqual(r.body.itens, []);
  }
  for (const [index, status] of [
    'REPROVADA',
    'CONTRATADA',
    'CANCELADA',
  ].entries())
    await admin.query(
      'UPDATE app.solicitacao SET status=$2::app.status_pedido WHERE id=$1',
      [ordenados[index], status],
    );
  const todos = await request(app.getHttpServer())
    .get(
      '/api/v1/solicitacoes?valorMinCentavos=234567&valorMaxCentavos=234567&tamanho=100',
    )
    .set('Cookie', sessaoAnalista.cookie)
    .expect(200);
  for (const status of ['REPROVADA', 'CONTRATADA', 'CANCELADA'])
    assert.ok(
      todos.body.itens.some((item) => item.status === status),
      status,
    );
});

test('L12 L13 L14 L17 fila traz cada item completo e dois responsáveis distintos', async () => {
  const ids = [await criarPedido(), await criarPedido()];
  await gravar(sessaoAnalista, ids[0], 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await gravar(sessaoAnalista, ids[1], 'atribuicoes', {
    versao: 1,
    analistaId: '4',
  }).expect(200);
  await admin.query(
    "UPDATE app.solicitacao SET valor_centavos=345678, maior_parcela_centavos=130000, alerta_inicial=true, risco='ALTO' WHERE id=ANY($1::bigint[])",
    [ids],
  );
  const r = await request(app.getHttpServer())
    .get(
      '/api/v1/solicitacoes?valorMinCentavos=345678&valorMaxCentavos=345678&tamanho=100',
    )
    .set('Cookie', sessaoAnalista.cookie)
    .expect(200);
  validarContrato('S04', r);
  assert.deepEqual(
    r.body.itens,
    [...ids].reverse().map((id) => ({
      id,
      status: 'SOLICITADA',
      versao: 2,
      modalidade: 'PESSOAL',
      valorCentavos: 345678,
      parcelas: 6,
      enviadaEm: new Date(instante).toISOString(),
      risco: 'ALTO',
      alertaInicial: true,
      responsavel:
        id === ids[0]
          ? { id: '3', nome: usuarios[2].nome }
          : { id: '4', nome: usuarios[3].nome },
    })),
  );
});

test('R12 R13 R14 H9 H10 valida corpo e id em S05 e S06', async () => {
  for (const operacao of ['atribuicoes', 'transferencias']) {
    const id = await criarPedido();
    if (operacao === 'transferencias')
      await gravar(sessaoAnalista, id, 'atribuicoes', {
        versao: 1,
        analistaId: '3',
      }).expect(200);
    const atual = operacao === 'atribuicoes' ? 1 : 2;
    for (const corpo of [
      { versao: 0, analistaId: '4' },
      { versao: 1.5, analistaId: '4' },
      { versao: atual, analistaId: '4', extra: 'ignorar?' },
    ]) {
      const r = await gravar(sessaoAnalista, id, operacao, corpo).expect(422);
      assert.equal(r.body.codigo, 'CAMPO_INVALIDO');
    }
    const invalido = await gravar(sessaoAnalista, 'abc', operacao, {
      versao: atual,
      analistaId: '4',
    }).expect(404);
    assert.equal(invalido.body.codigo, 'NAO_ENCONTRADO');
  }
});

test('falha de S06 após fechar intervalo reverte pedido, intervalo e histórico', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    'INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em) VALUES ($1,3,$2)',
    [id, new Date(instante - 1000)],
  );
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
    atribuicoes: (
      await admin.query(
        'SELECT * FROM app.atribuicao WHERE solicitacao_id=$1',
        [id],
      )
    ).rows,
  });
  const antes = await foto();
  await admin.query(
    "CREATE FUNCTION app.t09_falhar_transferencia() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'falha fictícia'; END $$",
  );
  await admin.query(
    'CREATE TRIGGER t09_falhar_transferencia BEFORE INSERT ON app.atribuicao FOR EACH ROW EXECUTE FUNCTION app.t09_falhar_transferencia()',
  );
  try {
    const r = await gravar(sessaoAnalista, id, 'transferencias', {
      versao: 2,
      analistaId: '4',
    });
    assert.ok(r.status >= 500);
    assert.deepEqual(await foto(), antes);
  } finally {
    await admin.query(
      'DROP TRIGGER t09_falhar_transferencia ON app.atribuicao',
    );
    await admin.query('DROP FUNCTION app.t09_falhar_transferencia()');
  }
});

test('D4 A3 S03 devolve intervalo mais recente encerrado', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  await admin.query(
    "INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em,encerrado_em,motivo_fim) VALUES ($1,3,$2,$3,'PAUSA')",
    [id, new Date(instante - 6000), new Date(instante - 5000)],
  );
  const ultimo = (
    await admin.query(
      "INSERT INTO app.intervalo_analise (solicitacao_id,analista_id,iniciado_em,encerrado_em,motivo_fim) VALUES ($1,3,$2,$3,'PAUSA') RETURNING id",
      [id, new Date(instante - 2000), new Date(instante - 1000)],
    )
  ).rows[0].id;
  const r = await request(app.getHttpServer())
    .get(`/api/v1/solicitacoes/${id}`)
    .set('Cookie', sessaoAnalista.cookie)
    .expect(200);
  assert.deepEqual(r.body.relogio, {
    ultimoIntervalo: {
      intervaloId: String(ultimo),
      iniciadoEm: new Date(instante - 2000).toISOString(),
      encerradoEm: new Date(instante - 1000).toISOString(),
    },
    tempoAtivoMs: 2000,
  });
});

test('E3 E4 E5 mensagens públicas coincidem com o contrato', async () => {
  const id = await criarPedido();
  const destino = await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '1',
  }).expect(422);
  assert.deepEqual(destino.body, {
    codigo: 'DESTINO_INATIVO',
    mensagem: 'Selecione um analista ativo.',
  });
  const faixa = await request(app.getHttpServer())
    .get('/api/v1/solicitacoes?valorMinCentavos=2&valorMaxCentavos=1')
    .set('Cookie', sessaoAnalista.cookie)
    .expect(422);
  assert.deepEqual(faixa.body, {
    codigo: 'FAIXA_INVALIDA',
    mensagem: 'O valor mínimo não pode superar o máximo.',
  });
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  const atribuida = await gravar(sessaoOutro, id, 'atribuicoes', {
    versao: 1,
    analistaId: '4',
  }).expect(409);
  assert.deepEqual(atribuida.body, {
    codigo: 'RESPONSAVEL_DEFINIDO',
    mensagem: 'Este pedido já foi atribuído.',
  });
});

test('D2 S03 responsável mantém fotografia após mudança entre vínculo e dados', async () => {
  const id = await criarPedido();
  await gravar(sessaoAnalista, id, 'atribuicoes', {
    versao: 1,
    analistaId: '3',
  }).expect(200);
  const { criarPrisma } = apiRequire('./src/infra/prisma.ts');
  const { ConsultasPrisma } = apiRequire(
    './src/modules/solicitacoes/infra/consultas-prisma.ts',
  );
  const prisma = criarPrisma(container.apiUrl);
  let alteracoes = 0;
  const estendido = prisma.$extends({
    query: {
      solicitacao: {
        async findUnique({ args, query }) {
          const linha = await query(args);
          await admin.query(
            "UPDATE app.solicitacao SET status='EM_ANALISE' WHERE id=$1",
            [id],
          );
          alteracoes++;
          return linha;
        },
      },
    },
  });
  try {
    const r = await new ConsultasPrisma(estendido).detalheResponsavel(id, '3');
    assert.equal(alteracoes, 1);
    assert.equal(r.dados.status, 'SOLICITADA');
    assert.equal(
      (
        await admin.query('SELECT status FROM app.solicitacao WHERE id=$1', [
          id,
        ])
      ).rows[0].status,
      'EM_ANALISE',
    );
  } finally {
    await prisma.$disconnect();
  }
});
