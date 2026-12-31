import type { INestApplication } from '@nestjs/common';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { criarAplicacao } from '../src/app';
import { RepositorioMemoria } from '../src/modules/identidade/application/repositorio-memoria.test-helper';
import { validarContrato } from './suporte/contrato';

const origem = 'http://localhost:3000';
const email = 'indisponivel@example.test';
const senha = 'Senha ficticia protegida 1901!';
const resposta = 'Resposta ficticia protegida 1902!';
const authId = '00000000-0000-4000-8000-0000000000d1';
describe('T05: indisponibilidade não vira credencial inválida', () => {
  let app: INestApplication;
  let repo: RepositorioMemoria;
  let cookieAnonimo: string[];
  let csrfAnonimo: string;
  let cookieSessao: string;
  let csrfSessao: string;
  const alterar = jest.fn(async () => ({ tipo: 'sucesso' as const }));
  beforeEach(async () => {
    alterar.mockClear();
    repo = new RepositorioMemoria([
      {
        id: 1n,
        authId,
        nome: 'Analista fictício',
        cpf: '52998224725',
        emailNormalizado: email,
        perfil: 'ANALISTA',
        situacao: 'ATIVA',
        cadastroRef: '00000000-0000-4000-8000-0000000000d2',
        perguntaCodigo: 'PRIMEIRO_ANIMAL',
        respostaHash: await hash(resposta.toLocaleLowerCase('pt-BR')),
        criadoEm: Date.now(),
      },
    ]);
    app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        ...{ segredoIdentidade: 'segredo-identidade-ficticio-1234567890' },
        origens: [origem],
      },
      banco: { verificar: async () => {} },
      identidade: {
        repositorio: repo,
        auth: {
          autenticarNoProvedor: async () => ({
            tipo: 'sucesso',
            authId,
            tokens: {
              accessToken: 'acesso-ficticio',
              refreshToken: 'refresh-ficticio',
              expiraEm: Date.now() + 3600000,
            },
          }),
          alterarSenhaNoProvedor: alterar,
          revogarNoProvedor: async () => ({ tipo: 'sucesso' }),
        },
      },
    } as Parameters<typeof criarAplicacao>[0]);
    const anonimo = await request(app.getHttpServer()).get('/api/v1/contexto');
    cookieAnonimo = anonimo.headers['set-cookie'] as unknown as string[];
    csrfAnonimo = anonimo.body.csrfToken;
    const outro = await request(app.getHttpServer()).get('/api/v1/contexto');
    const login = await request(app.getHttpServer())
      .post('/api/v1/sessao')
      .set('Origin', origem)
      .set('Cookie', outro.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', outro.body.csrfToken)
      .send({ email, senha })
      .expect(200);
    cookieSessao = (login.headers['set-cookie'] as unknown as string[]).find(
      (c) => c.startsWith('sessao='),
    )!;
    csrfSessao = login.body.csrfToken;
  });
  afterEach(async () => app?.close());
  function visitante(rota: string, corpo: object) {
    return request(app.getHttpServer())
      .post(`/api/v1/${rota}`)
      .set('Origin', origem)
      .set('Cookie', cookieAnonimo)
      .set('X-CSRF-Token', csrfAnonimo)
      .send(corpo);
  }
  function conferir(caso: string, r: request.Response) {
    validarContrato(caso, r);
    expect(r.body.codigo).toBe('SERVICO_INDISPONIVEL');
    expect(r.headers['set-cookie']).toBeUndefined();
    expect(JSON.stringify(r.body).includes('detalhe-interno-ficticio')).toBe(
      false,
    );
  }
  const erro = () => new Error('detalhe-interno-ficticio');

  it('AP1 e cinco rotas visitantes devolvem 503 em falha da leitura de sessão', async () => {
    jest.spyOn(repo, 'buscarSessaoComConta').mockRejectedValue(erro());
    conferir(
      'AP1',
      await request(app.getHttpServer())
        .get('/api/v1/contexto')
        .set('Cookie', cookieSessao)
        .expect(503),
    );
    for (const [caso, rota] of [
      ['ID01', '/clientes'],
      ['ID04', '/sessao'],
      ['ID09', '/recuperacao/tentativas'],
      ['ID10', '/recuperacao/validacoes'],
      ['ID11', '/recuperacao/redefinicoes'],
    ]) {
      const r = await request(app.getHttpServer())
        .post(`/api/v1${rota}`)
        .set('Origin', origem)
        .set('Cookie', cookieSessao)
        .set('X-CSRF-Token', csrfSessao)
        .send({})
        .expect(503);
      conferir(caso!, r);
    }
  });
  it('ID01 devolve 503 se não consegue reservar', async () => {
    jest.spyOn(repo, 'reservarCadastro').mockRejectedValue(erro());
    const r = await visitante('clientes', {
      nome: 'Cliente fictício',
      cpf: '16899535009',
      email: 'novo@example.test',
      senha,
      pergunta: 'PRIMEIRO_ANIMAL',
      resposta,
    }).expect(503);
    conferir('ID01', r);
  });
  it('ID04 e ID09 devolvem 503 se a conta está indisponível', async () => {
    jest.spyOn(repo, 'buscarContaPorEmail').mockRejectedValue(erro());
    conferir('ID04', await visitante('sessao', { email, senha }).expect(503));
    conferir(
      'ID09',
      await visitante('recuperacao/tentativas', { email }).expect(503),
    );
  });
  it('ID05, ID08 e AP2 devolvem 503 se a escrita ou consulta falhar', async () => {
    jest.spyOn(repo, 'definirPrimeiraPergunta').mockRejectedValue(erro());
    const pergunta = await request(app.getHttpServer())
      .put('/api/v1/conta/pergunta')
      .set('Origin', origem)
      .set('Cookie', cookieSessao)
      .set('X-CSRF-Token', csrfSessao)
      .send({ pergunta: 'FILME_FAVORITO', resposta })
      .expect(503);
    conferir('ID05', pergunta);
    jest.spyOn(repo, 'listarAnalistasAtivos').mockRejectedValue(erro());
    conferir(
      'AP2',
      await request(app.getHttpServer())
        .get('/api/v1/analistas/ativos')
        .set('Cookie', cookieSessao)
        .expect(503),
    );
    jest.spyOn(repo, 'revogarSessao').mockRejectedValue(erro());
    const saida = await request(app.getHttpServer())
      .delete('/api/v1/sessao')
      .set('Origin', origem)
      .set('Cookie', cookieSessao)
      .set('X-CSRF-Token', csrfSessao)
      .expect(503);
    conferir('ID08', saida);
  });
  it('ID10 e ID11 devolvem 503 quando a verificação ou consumo não acessa banco', async () => {
    const desafio = await visitante('recuperacao/tentativas', { email }).expect(
      200,
    );
    const tentativa = desafio.body.tentativa as string;
    const busca = jest
      .spyOn(repo, 'buscarContaPorId')
      .mockRejectedValueOnce(erro());
    conferir(
      'ID10',
      await visitante('recuperacao/validacoes', { tentativa, resposta }).expect(
        503,
      ),
    );
    busca.mockRestore();
    const validacao = await visitante('recuperacao/validacoes', {
      tentativa,
      resposta,
    }).expect(200);
    jest
      .spyOn(repo, 'consumirAutorizacaoERevogarAcessos')
      .mockRejectedValue(erro());
    const r = await visitante('recuperacao/redefinicoes', {
      tentativa,
      autorizacao: validacao.body.autorizacao,
      novaSenha: senha,
      confirmacaoSenha: senha,
    }).expect(503);
    conferir('ID11', r);
    expect(alterar).not.toHaveBeenCalled();
  });
});

describe('T05: falha inesperada tem resposta 500 contratual', () => {
  let app: INestApplication;
  let falhar = false;
  let cookieSessao: string;
  let csrfSessao: string;
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  beforeAll(async () => {
    const repo = new RepositorioMemoria([
      {
        id: 1n,
        authId,
        nome: 'Analista fictício',
        cpf: '52998224725',
        emailNormalizado: email,
        perfil: 'ANALISTA',
        situacao: 'ATIVA',
        cadastroRef: '00000000-0000-4000-8000-0000000000d2',
        perguntaCodigo: 'PRIMEIRO_ANIMAL',
        respostaHash: 'hash-ficticio',
        criadoEm: Date.now(),
      },
    ]);
    app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        ...{ segredoIdentidade: 'segredo-identidade-ficticio-1234567890' },
        origens: [origem],
      },
      banco: { verificar: async () => {} },
      relogio: {
        agora: () => {
          if (falhar) throw new Error('erro-interno-ficticio');
          return Date.now();
        },
        dataEmSaoPaulo: () => '2026-01-01',
      },
      identidade: {
        repositorio: repo,
        auth: {
          autenticarNoProvedor: async () => ({
            tipo: 'sucesso',
            authId,
            tokens: {
              accessToken: 'acesso-ficticio',
              refreshToken: 'refresh-ficticio',
              expiraEm: Date.now() + 3600000,
            },
          }),
        },
      },
    } as Parameters<typeof criarAplicacao>[0]);
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    const login = await request(app.getHttpServer())
      .post('/api/v1/sessao')
      .set('Origin', origem)
      .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', contexto.body.csrfToken)
      .send({ email, senha })
      .expect(200);
    cookieSessao = (login.headers['set-cookie'] as unknown as string[]).find(
      (c) => c.startsWith('sessao='),
    )!;
    csrfSessao = login.body.csrfToken;
    falhar = true;
  });
  afterAll(async () => {
    falhar = false;
    await app?.close();
    log.mockRestore();
  });
  it.each([
    ['ID01', 'post', '/clientes'],
    ['ID04', 'post', '/sessao'],
    ['ID05', 'put', '/conta/pergunta'],
    ['ID08', 'delete', '/sessao'],
    ['ID09', 'post', '/recuperacao/tentativas'],
    ['ID10', 'post', '/recuperacao/validacoes'],
    ['ID11', 'post', '/recuperacao/redefinicoes'],
    ['AP1', 'get', '/contexto'],
    ['AP2', 'get', '/analistas/ativos'],
  ])('%s recebe resposta 500 genérica', async (caso, metodo, rota) => {
    const chamada = request(app.getHttpServer())
      [metodo as 'get' | 'post' | 'put' | 'delete'](`/api/v1${rota}`)
      .set('Origin', origem)
      .set('Cookie', cookieSessao)
      .set('X-CSRF-Token', csrfSessao);
    if (metodo === 'post' || metodo === 'put') chamada.send({});
    const r = await chamada.expect(500);
    validarContrato(caso, r);
    expect(r.body.codigo).toBe('ERRO_INTERNO');
    expect(JSON.stringify(r.body).includes('erro-interno-ficticio')).toBe(
      false,
    );
    expect(r.headers['set-cookie']).toBeUndefined();
  });
});
