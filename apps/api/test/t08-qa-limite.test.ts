import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { criarAplicacao } from '../src/app';
import { RepositorioMemoria } from '../src/modules/identidade/application/repositorio-memoria.test-helper';
import { validarContrato } from './suporte/contrato';

const origem = 'http://localhost:3000';
const clientes = [
  {
    id: 1n,
    authId: '00000000-0000-4000-8000-000000000071',
    nome: 'Cliente fictício A',
    cpf: '52998224725',
    emailNormalizado: 'a@example.test',
    perfil: 'CLIENTE' as const,
    situacao: 'ATIVA' as const,
    cadastroRef: '00000000-0000-4000-8000-000000000072',
    perguntaCodigo: 'PRIMEIRO_ANIMAL',
    respostaHash: 'hash-ficticio',
    criadoEm: Date.now(),
  },
  {
    id: 2n,
    authId: '00000000-0000-4000-8000-000000000073',
    nome: 'Cliente fictício B',
    cpf: '16899535009',
    emailNormalizado: 'b@example.test',
    perfil: 'CLIENTE' as const,
    situacao: 'ATIVA' as const,
    cadastroRef: '00000000-0000-4000-8000-000000000074',
    perguntaCodigo: 'PRIMEIRO_ANIMAL',
    respostaHash: 'hash-ficticio',
    criadoEm: Date.now(),
  },
];

describe('T08 QA · limite de upload por titular', () => {
  let app: INestApplication;
  type Sessao = { cookie: string; csrf: string };
  async function login(email: string): Promise<Sessao> {
    const ctx = await request(app.getHttpServer()).get('/api/v1/contexto');
    const r = await request(app.getHttpServer())
      .post('/api/v1/sessao')
      .set('Origin', origem)
      .set('Cookie', ctx.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', ctx.body.csrfToken)
      .send({ email, senha: 'Senha ficticia protegida 1901!' })
      .expect(200);
    return {
      cookie: (r.headers['set-cookie'] as unknown as string[]).find((c) =>
        c.startsWith('sessao='),
      )!,
      csrf: r.body.csrfToken,
    };
  }
  function enviar(sessao: Sessao, csrf = sessao.csrf) {
    return request(app.getHttpServer())
      .post('/api/v1/arquivos-temporarios')
      .set('Origin', origem)
      .set('Cookie', sessao.cookie)
      .set('X-CSRF-Token', csrf)
      .field('destino', 'INICIAL')
      .field('chaveEnvio', 'b7c0caef-2b47-4ced-82db-42b2be4c8080')
      .field('categoria', 'IDENTIDADE')
      .attach('arquivo', Buffer.from('conteúdo inválido'), {
        filename: 'arquivo.pdf',
        contentType: 'application/pdf',
      });
  }
  beforeAll(async () => {
    app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        segredoIdentidade: 'segredo-identidade-ficticio-1234567890',
        origens: [origem],
      },
      banco: { verificar: async () => {} },
      identidade: {
        repositorio: new RepositorioMemoria(clientes),
        auth: {
          autenticarNoProvedor: async ({ email }: { email: string }) => ({
            tipo: 'sucesso',
            authId: clientes.find((c) => c.emailNormalizado === email)!.authId,
            tokens: {
              accessToken: 'acesso-ficticio',
              refreshToken: 'refresh-ficticio',
              expiraEm: Date.now() + 3600000,
            },
          }),
        },
      },
      credito: { catalogo: { listarVersoes: async () => [] } },
    } as Parameters<typeof criarAplicacao>[0]);
  });
  afterAll(async () => app?.close());
  it('soma duas sessões do mesmo cliente, separa outro cliente no mesmo endereço e não conta CSRF inválido', async () => {
    const a = await login('a@example.test');
    const outraSessaoA = await login('a@example.test');
    const b = await login('b@example.test');
    await enviar(a, 'invalido').expect(403);
    for (let n = 0; n < 12; n++) {
      const r = await enviar(n % 2 ? a : outraSessaoA).expect(422);
      expect(r.body.codigo).toBe('CONTEUDO_INVALIDO');
    }
    const limitado = await enviar(a).expect(429);
    validarContrato('S12', limitado);
    expect(limitado.body.codigo).toBe('LIMITE_ENVIOS');
    expect(Number(limitado.headers['retry-after'])).toBeGreaterThan(0);
    expect((await enviar(b).expect(422)).body.codigo).toBe('CONTEUDO_INVALIDO');
  });
});
