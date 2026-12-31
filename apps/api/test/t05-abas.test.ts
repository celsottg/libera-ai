import type { INestApplication } from '@nestjs/common';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { criarAplicacao } from '../src/app';
import { RepositorioMemoria } from '../src/modules/identidade/application/repositorio-memoria.test-helper';
import { validarContrato } from './suporte/contrato';

const origem = 'http://localhost:3000';
const authId = '00000000-0000-4000-8000-0000000000a1';
describe('T05: sessão ativa em duas abas', () => {
  let app: INestApplication;
  let repo: RepositorioMemoria;
  let sessao: string;
  let csrfAtual: string;
  let csrfAntigo: string;
  let tentativa: string;
  let autorizacao: string;
  const criar = jest.fn();
  const alterar = jest.fn();
  const autenticar = jest.fn(async () => ({
    tipo: 'sucesso' as const,
    authId,
    tokens: {
      accessToken: 'acesso-ficticio',
      refreshToken: 'refresh-ficticio',
      expiraEm: Date.now() + 3600000,
    },
  }));
  beforeAll(async () => {
    repo = new RepositorioMemoria([
      {
        id: 1n,
        authId,
        nome: 'Pessoa fictícia',
        cpf: '52998224725',
        emailNormalizado: 'abas@example.test',
        perfil: 'CLIENTE',
        situacao: 'ATIVA',
        cadastroRef: '00000000-0000-4000-8000-0000000000a2',
        perguntaCodigo: 'PRIMEIRO_ANIMAL',
        respostaHash: await hash('lua ficticia'),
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
          autenticarNoProvedor: autenticar,
          criarIdentidade: criar,
          alterarSenhaNoProvedor: alterar,
        },
      },
    } as Parameters<typeof criarAplicacao>[0]);
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    csrfAntigo = contexto.body.csrfToken;
    const preSessao = contexto.headers['set-cookie'] as unknown as string[];
    const inicio = await request(app.getHttpServer())
      .post('/api/v1/recuperacao/tentativas')
      .set('Origin', origem)
      .set('Cookie', preSessao)
      .set('X-CSRF-Token', csrfAntigo)
      .send({ email: 'abas@example.test' })
      .expect(200);
    tentativa = inicio.body.tentativa;
    const validacao = await request(app.getHttpServer())
      .post('/api/v1/recuperacao/validacoes')
      .set('Origin', origem)
      .set('Cookie', preSessao)
      .set('X-CSRF-Token', csrfAntigo)
      .send({ tentativa, resposta: 'lua ficticia' })
      .expect(200);
    autorizacao = validacao.body.autorizacao;
    const login = await request(app.getHttpServer())
      .post('/api/v1/sessao')
      .set('Origin', origem)
      .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', csrfAntigo)
      .send({ email: 'abas@example.test', senha: 'Senha fictícia 123!' })
      .expect(200);
    sessao = (login.headers['set-cookie'] as unknown as string[]).find((c) =>
      c.startsWith('sessao='),
    )!;
    csrfAtual = login.body.csrfToken;
  });
  afterAll(async () => app?.close());
  it.each([
    ['ID01', '/clientes'],
    ['ID04', '/sessao'],
    ['ID09', '/recuperacao/tentativas'],
    ['ID10', '/recuperacao/validacoes'],
    ['ID11', '/recuperacao/redefinicoes'],
  ])(
    '%s preserva conta e sessão com CSRF atual ou antigo',
    async (caso, rota) => {
      const antes = structuredClone({
        contas: repo.contas,
        sessoes: repo.sessoes,
        autorizacoes: repo.autorizacoes,
      });
      const corpos: Record<string, object> = {
        ID01: {
          nome: 'Pessoa fictícia',
          cpf: '16899535009',
          email: 'nova-aba@example.test',
          senha: 'Senha fictícia 123!',
          pergunta: 'PRIMEIRO_ANIMAL',
          resposta: 'lua ficticia',
        },
        ID04: { email: 'abas@example.test', senha: 'Senha fictícia 123!' },
        ID09: { email: 'abas@example.test' },
        ID10: { tentativa, resposta: 'lua ficticia' },
        ID11: {
          tentativa,
          autorizacao,
          novaSenha: 'Outra senha fictícia 123!',
          confirmacaoSenha: 'Outra senha fictícia 123!',
        },
      };
      const chamadasAuth = autenticar.mock.calls.length;
      for (const [token, status, codigo] of [
        [csrfAtual, 409, 'SESSAO_ATIVA'],
        [csrfAntigo, 403, 'CSRF_INVALIDO'],
      ] as const) {
        const r = await request(app.getHttpServer())
          .post(`/api/v1${rota}`)
          .set('Origin', origem)
          .set('Cookie', sessao)
          .set('X-CSRF-Token', token)
          .send(corpos[caso]!)
          .expect(status);
        validarContrato(caso, r);
        expect(r.body.codigo).toBe(codigo);
        expect(r.headers['set-cookie']).toBeUndefined();
      }
      expect({
        contas: repo.contas,
        sessoes: repo.sessoes,
        autorizacoes: repo.autorizacoes,
      }).toEqual(antes);
      expect(autenticar).toHaveBeenCalledTimes(chamadasAuth);
      expect(criar).not.toHaveBeenCalled();
      expect(alterar).not.toHaveBeenCalled();
      const contexto = await request(app.getHttpServer())
        .get('/api/v1/contexto')
        .set('Cookie', sessao)
        .expect(200);
      expect(contexto.body.usuario.nome).toBe('Pessoa fictícia');
      expect(contexto.body.csrfToken).toBe(csrfAtual);
    },
  );
});
