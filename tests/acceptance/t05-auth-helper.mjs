import assert from 'node:assert/strict';
import { solicitarHttp } from '../support/http-aceite.mjs';

// Exercita o mesmo GoTrue e banco já iniciados pelo teste de aceite.
export async function verificarIdentidadeT05(
  port,
  obterLogs,
  operador,
  sql,
  criarIdentidade,
) {
  const origem = `http://127.0.0.1:${port}`;
  const cookies = new Map();
  const valoresSensiveis = [];
  const email = 'qa-identidade@example.test';
  const cpf = '52998224725';
  const senha = 'Senha ficticia inicial 1052!';
  const novaSenha = 'Senha ficticia alterada 1053!';
  const resposta = 'Planeta de papel';
  async function enviar(metodo, caminho, corpo, csrf) {
    const headers = { Origin: origem };
    if (cookies.size)
      headers.Cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (csrf) headers['X-CSRF-Token'] = csrf;
    if (corpo !== undefined) headers['Content-Type'] = 'application/json';
    const r = await solicitarHttp(port, `/api/v1${caminho}`, {
      method: metodo,
      headers,
      ...(corpo === undefined ? {} : { body: JSON.stringify(corpo) }),
    });
    const alteracoes = r.headers['set-cookie'] ?? [];
    for (const valor of alteracoes) {
      const [par] = valor.split(';');
      const i = par.indexOf('=');
      const chave = par.slice(0, i);
      const conteudo = par.slice(i + 1);
      if (conteudo) {
        cookies.set(chave, conteudo);
        if (conteudo.length > 12) valoresSensiveis.push(conteudo);
      } else cookies.delete(chave);
    }
    const texto = r.body;
    const json = r.headers['content-type']?.includes('application/json');
    const recebido = texto && json ? JSON.parse(texto) : null;
    for (const campo of ['csrfToken', 'tentativa', 'autorizacao'])
      if (typeof recebido?.[campo] === 'string')
        valoresSensiveis.push(recebido[campo]);
    return {
      status: r.status,
      corpo: recebido,
      alteracoes,
    };
  }
  async function contexto() {
    const r = await enviar('GET', '/contexto');
    assert.equal(r.status, 200, 'AP1');
    return r.corpo;
  }
  let ctx = await contexto();
  assert.equal(ctx.usuario, null);
  const csrfAntigo = ctx.csrfToken;
  let r = await enviar(
    'POST',
    '/clientes',
    {
      nome: 'Pessoa fictícia QA',
      cpf,
      email,
      senha,
      pergunta: 'PRIMEIRO_ANIMAL',
      resposta,
    },
    csrfAntigo,
  );
  assert.equal(r.status, 201, 'cadastro no Auth real');
  assert.equal(r.corpo.contaAtiva, true);
  r = await enviar('POST', '/sessao', { email, senha }, csrfAntigo);
  assert.equal(r.status, 200, 'login no Auth real');
  assert.equal(r.corpo.nome, 'Pessoa fictícia QA');
  assert.equal(r.corpo.configurarPergunta, false);
  assert.equal(r.alteracoes.length, 2, 'login substitui pré-sessão');
  const csrfSessao = r.corpo.csrfToken;
  assert.notEqual(csrfSessao, csrfAntigo);
  for (const rota of [
    '/clientes',
    '/sessao',
    '/recuperacao/tentativas',
    '/recuperacao/validacoes',
    '/recuperacao/redefinicoes',
  ]) {
    for (const [csrf, status, codigo] of [
      [csrfSessao, 409, 'SESSAO_ATIVA'],
      [csrfAntigo, 403, 'CSRF_INVALIDO'],
    ]) {
      r = await enviar('POST', rota, {}, csrf);
      assert.equal(r.status, status, `${rota}: precedência da sessão`);
      assert.equal(r.corpo.codigo, codigo);
      assert.equal(r.alteracoes.length, 0, `${rota}: não altera cookie`);
    }
  }
  ctx = await contexto();
  assert.equal(ctx.usuario.nome, 'Pessoa fictícia QA');
  assert.equal(ctx.csrfToken, csrfSessao);
  r = await enviar('DELETE', '/sessao', undefined, csrfSessao);
  assert.equal(r.status, 204, 'saída');
  ctx = await contexto();
  assert.equal(ctx.usuario, null);
  r = await enviar('POST', '/recuperacao/tentativas', { email }, ctx.csrfToken);
  assert.equal(r.status, 200, 'início de recuperação');
  assert.equal(r.corpo.pergunta, 'PRIMEIRO_ANIMAL');
  const tentativa = r.corpo.tentativa;
  r = await enviar(
    'POST',
    '/recuperacao/validacoes',
    { tentativa, resposta },
    ctx.csrfToken,
  );
  assert.equal(r.status, 200, 'resposta de recuperação');
  const autorizacao = r.corpo.autorizacao;
  r = await enviar(
    'POST',
    '/recuperacao/redefinicoes',
    {
      tentativa,
      autorizacao,
      novaSenha,
      confirmacaoSenha: novaSenha,
    },
    ctx.csrfToken,
  );
  assert.equal(r.status, 204, 'redefinição no Auth real');
  ctx = await contexto();
  assert.equal(ctx.usuario, null);
  r = await enviar('POST', '/sessao', { email, senha }, ctx.csrfToken);
  assert.equal(r.status, 401, 'senha antiga deixa de autenticar');
  r = await enviar(
    'POST',
    '/sessao',
    { email, senha: novaSenha },
    ctx.csrfToken,
  );
  assert.equal(r.status, 200, 'nova senha autentica');
  r = await enviar('DELETE', '/sessao', undefined, r.corpo.csrfToken);
  assert.equal(r.status, 204, 'saída após primeira recuperação');
  ctx = await contexto();
  r = await enviar('POST', '/recuperacao/tentativas', { email }, ctx.csrfToken);
  assert.equal(r.status, 200, 'segunda tentativa de recuperação');
  const segundaTentativa = r.corpo.tentativa;
  r = await enviar(
    'POST',
    '/recuperacao/validacoes',
    { tentativa: segundaTentativa, resposta },
    ctx.csrfToken,
  );
  assert.equal(r.status, 200, 'segunda autorização de recuperação');
  r = await enviar(
    'POST',
    '/recuperacao/redefinicoes',
    {
      tentativa: segundaTentativa,
      autorizacao: r.corpo.autorizacao,
      novaSenha: senha,
      confirmacaoSenha: senha,
    },
    ctx.csrfToken,
  );
  assert.equal(r.status, 204, 'segunda recuperação da mesma conta');
  const dadosAnalista = {
    nome: 'Analista fictício QA',
    cpf: '39053344705',
    email: 'analista-qa@example.test',
    senha: 'Credencial ficticia 1852!',
  };
  operador('identidade:provisionar-analista', dadosAnalista);
  assert.equal(
    sql(
      "SELECT count(*) FROM app.usuario WHERE email_normalizado='analista-qa@example.test' AND perfil='ANALISTA' AND situacao='ATIVA' AND pergunta_codigo IS NULL AND resposta_hash IS NULL",
    ).trim(),
    '1',
  );
  const cadastroRef = '00000000-0000-4000-8000-0000000000b1';
  const dadosPendentes = {
    email: 'pendente-qa@example.test',
    senha: 'Credencial pendente 1853!',
    cadastroRef,
  };
  sql(`INSERT INTO app.usuario (nome,cpf,email_normalizado,perfil,situacao,cadastro_ref,pergunta_codigo,resposta_hash,criado_em)
    VALUES ('Pendente fictício','16899535009','pendente-qa@example.test','CLIENTE','PENDENTE',
      '${cadastroRef}','PRIMEIRO_ANIMAL','hash-ficticio',now())`);
  criarIdentidade(dadosPendentes);
  operador('identidade:reconciliar-cadastro', { cadastroRef });
  const vinculo = sql(
    `SELECT auth_id FROM app.usuario WHERE cadastro_ref='${cadastroRef}' AND situacao='ATIVA'`,
  ).trim();
  assert.match(vinculo, /^[0-9a-f-]{36}$/i);
  operador('identidade:reconciliar-cadastro', { cadastroRef });
  assert.equal(
    sql(
      `SELECT auth_id FROM app.usuario WHERE cadastro_ref='${cadastroRef}'`,
    ).trim(),
    vinculo,
  );
  const logs = obterLogs();
  for (const valor of [
    email,
    cpf,
    senha,
    novaSenha,
    resposta,
    csrfAntigo,
    csrfSessao,
    tentativa,
    autorizacao,
    segundaTentativa,
    dadosAnalista.cpf,
    dadosAnalista.email,
    dadosAnalista.senha,
    dadosPendentes.email,
    dadosPendentes.senha,
    '16899535009',
    cadastroRef,
    ...valoresSensiveis,
  ]) {
    assert.ok(
      !logs.includes(valor),
      'logs de API, Postgres, Auth e gateway não contêm dados de identidade',
    );
  }
}
