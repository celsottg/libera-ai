import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { criarAplicacao } from '../src/app';
import type { Conta } from '../src/modules/identidade/domain/modelo';
import { RepositorioMemoria } from '../src/modules/identidade/application/repositorio-memoria.test-helper';
import { validarContrato } from './suporte/contrato';

const origem = 'http://localhost:3000';
const usuarios: Conta[] = [
  [1n, 'Cliente', 'CLIENTE', 'ATIVA'],
  [10n, 'Ana', 'ANALISTA', 'ATIVA'],
  [2n, 'Ana', 'ANALISTA', 'ATIVA'],
  [3n, 'Álvaro', 'ANALISTA', 'ATIVA'],
  [4n, 'Zélia', 'ANALISTA', 'INATIVA'],
].map(([id, nome, perfil, situacao]) => ({
  id: id as bigint,
  nome: nome as string,
  perfil: perfil as Conta['perfil'],
  situacao: situacao as Conta['situacao'],
  authId: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
  cpf: String(id).padStart(11, '0'),
  emailNormalizado: `pessoa${id}@example.test`,
  cadastroRef: `10000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
  perguntaCodigo: perfil === 'ANALISTA' ? null : 'PRIMEIRO_ANIMAL',
  respostaHash: perfil === 'ANALISTA' ? null : 'hash-ficticio',
  criadoEm: Date.now(),
}));

describe('T05: acesso e documentação protegida', () => {
  let app: INestApplication;
  let repo: RepositorioMemoria;
  let cliente: { cookie: string; csrf: string };
  let analista: { cookie: string; csrf: string };
  beforeAll(async () => {
    repo = new RepositorioMemoria(usuarios);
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
          autenticarNoProvedor: async ({ email }: { email: string }) => ({
            tipo: 'sucesso',
            authId: usuarios.find((u) => u.emailNormalizado === email)!.authId,
            tokens: {
              accessToken: 'acesso-ficticio',
              refreshToken: 'refresh-ficticio',
              expiraEm: Date.now() + 3600000,
            },
          }),
        },
      },
    } as Parameters<typeof criarAplicacao>[0]);
    async function entrar(email: string) {
      const contexto = await request(app.getHttpServer()).get(
        '/api/v1/contexto',
      );
      const r = await request(app.getHttpServer())
        .post('/api/v1/sessao')
        .set('Origin', origem)
        .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
        .set('X-CSRF-Token', contexto.body.csrfToken)
        .send({ email, senha: 'Senha fictícia 123!' })
        .expect(200);
      validarContrato('ID04', r);
      return {
        cookie: (r.headers['set-cookie'] as unknown as string[]).find((c) =>
          c.startsWith('sessao='),
        )!,
        csrf: r.body.csrfToken,
      };
    }
    cliente = await entrar('pessoa1@example.test');
    analista = await entrar('pessoa10@example.test');
  });
  afterAll(async () => app?.close());
  it('AP2 só admite analista e ordena ativos por nome e id', async () => {
    validarContrato(
      'AP2',
      await request(app.getHttpServer())
        .get('/api/v1/analistas/ativos')
        .expect(401),
    );
    validarContrato(
      'AP2',
      await request(app.getHttpServer())
        .get('/api/v1/analistas/ativos')
        .set('Cookie', cliente.cookie)
        .expect(403),
    );
    const r = await request(app.getHttpServer())
      .get('/api/v1/analistas/ativos')
      .set('Cookie', analista.cookie)
      .expect(200);
    validarContrato('AP2', r);
    expect(r.body.itens).toEqual([
      { id: '3', nome: 'Álvaro' },
      { id: '2', nome: 'Ana' },
      { id: '10', nome: 'Ana' },
    ]);
  });
  it('ID05 verifica CSRF antes do perfil e perfil antes do corpo', async () => {
    const chamada = (token: string) =>
      request(app.getHttpServer())
        .put('/api/v1/conta/pergunta')
        .set('Origin', origem)
        .set('Cookie', cliente.cookie)
        .set('X-CSRF-Token', token)
        .send({});
    const csrf = await chamada('incorreto').expect(403);
    validarContrato('ID05', csrf);
    expect(csrf.body.codigo).toBe('CSRF_INVALIDO');
    const perfil = await chamada(cliente.csrf).expect(403);
    validarContrato('ID05', perfil);
    expect(perfil.body.codigo).toBe('ACESSO_NEGADO');
  });
  it('ID05 valida conteúdo, configura uma vez e rejeita repetição', async () => {
    const chamada = () =>
      request(app.getHttpServer())
        .put('/api/v1/conta/pergunta')
        .set('Origin', origem)
        .set('Cookie', analista.cookie)
        .set('X-CSRF-Token', analista.csrf);
    const invalido = await chamada()
      .set('Content-Type', 'application/json')
      .send('{')
      .expect(400);
    validarContrato('ID05', invalido);
    const tipo = await chamada()
      .set('Content-Type', 'text/plain')
      .send('ficticio')
      .expect(415);
    validarContrato('ID05', tipo);
    const campos = await chamada().send({}).expect(422);
    validarContrato('ID05', campos);
    const corpo = { pergunta: 'FILME_FAVORITO', resposta: 'Filme fictício' };
    const configurada = await chamada().send(corpo).expect(204);
    validarContrato('ID05', configurada);
    const repetida = await chamada().send(corpo).expect(409);
    validarContrato('ID05', repetida);
    expect(repetida.body.codigo).toBe('PERGUNTA_CONFIGURADA');
  });
  it('documentação e recursos exigem analista, com interface restrita a GET', async () => {
    for (const caminho of [
      '/api/docs',
      '/api/docs/openapi.json',
      '/api/docs/openapi.yaml',
      '/api/docs/swagger-ui.css',
      '/api/docs/swagger-ui-bundle.js',
      '/api/docs/swagger-initializer.js',
    ]) {
      await request(app.getHttpServer()).get(caminho).expect(401);
      await request(app.getHttpServer())
        .get(caminho)
        .set('Cookie', cliente.cookie)
        .expect(403);
      await request(app.getHttpServer())
        .get(caminho)
        .set('Cookie', analista.cookie)
        .expect(200);
    }
    const js = await request(app.getHttpServer())
      .get('/api/docs/swagger-initializer.js')
      .set('Cookie', analista.cookie)
      .expect(200);
    expect(js.text).toMatch(/supportedSubmitMethods:\s*\['get'\]/);
  });
  it('AP2 responde 503 em indisponibilidade do repositório', async () => {
    const spy = jest
      .spyOn(repo, 'listarAnalistasAtivos')
      .mockRejectedValueOnce(new Error('falha-ficticia'));
    const r = await request(app.getHttpServer())
      .get('/api/v1/analistas/ativos')
      .set('Cookie', analista.cookie)
      .expect(503);
    validarContrato('AP2', r);
    expect(r.body.codigo).toBe('SERVICO_INDISPONIVEL');
    spy.mockRestore();
  });
});
