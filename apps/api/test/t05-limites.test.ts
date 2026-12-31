import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { criarAplicacao } from '../src/app';
import { RepositorioMemoria } from '../src/modules/identidade/application/repositorio-memoria.test-helper';
import { validarContrato } from './suporte/contrato';

const origem = 'http://localhost:3000';

describe('T05: limites de login', () => {
  let app: INestApplication;
  let cookie: string[];
  let csrf: string;
  const autenticar = jest.fn<Promise<{ tipo: 'recusa' | 'incerto' }>, []>();

  beforeEach(async () => {
    autenticar.mockReset().mockResolvedValue({ tipo: 'recusa' });
    const repositorio = new RepositorioMemoria();
    for (const [index, nome] of ['csrf', 'falha', 'paralelo'].entries()) {
      repositorio.adicionarConta({
        id: BigInt(index + 1),
        authId: `00000000-0000-4000-8000-00000000000${index + 1}`,
        nome: 'Pessoa fictícia',
        cpf: `0000000000${index}`,
        emailNormalizado: `${nome}@example.test`,
        perfil: 'CLIENTE',
        situacao: 'ATIVA',
        cadastroRef: `00000000-0000-4000-8000-00000000001${index}`,
        perguntaCodigo: 'PRIMEIRO_ANIMAL',
        respostaHash: 'hash-ficticio',
        criadoEm: 0,
      });
    }
    app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        ...{ segredoIdentidade: 'segredo-identidade-ficticio-1234567890' },
        origens: [origem],
      },
      banco: { verificar: async () => {} },
      identidade: {
        repositorio,
        auth: { autenticarNoProvedor: autenticar },
        limites: {
          loginConta: { maximo: 2, janelaMs: 300000 },
          loginOrigem: { maximo: 100, janelaMs: 300000 },
        },
      },
    } as Parameters<typeof criarAplicacao>[0]);
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    cookie = contexto.headers['set-cookie'] as unknown as string[];
    csrf = contexto.body.csrfToken;
  });
  afterEach(async () => app?.close());

  function login(email: string, token = csrf) {
    return request(app.getHttpServer())
      .post('/api/v1/sessao')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', token)
      .send({ email, senha: 'Senha fictícia 123!' });
  }

  it('conta desconhecida recebe limite por e-mail normalizado e Retry-After inteiro', async () => {
    await login('DESCONHECIDO@example.test').expect(401);
    await login('desconhecido@example.test').expect(401);
    const bloqueada = await login('desconhecido@example.test').expect(429);
    validarContrato('ID04', bloqueada);
    expect(bloqueada.body.codigo).toBe('LIMITE_TENTATIVAS');
    expect(bloqueada.headers['retry-after']).toMatch(/^[1-9][0-9]*$/);
    await login('outra@example.test').expect(401);
  });

  it('CSRF inválido não consome cota por conta', async () => {
    for (let i = 0; i < 3; i++)
      await login('csrf@example.test', 'antigo').expect(403);
    await login('csrf@example.test').expect(401);
    await login('csrf@example.test').expect(401);
    await login('csrf@example.test').expect(429);
  });

  it('falha incerta do Auth devolve vaga', async () => {
    autenticar.mockResolvedValueOnce({ tipo: 'incerto' });
    await login('falha@example.test').expect(503);
    await login('falha@example.test').expect(401);
    await login('falha@example.test').expect(401);
    await login('falha@example.test').expect(429);
  });

  it('requisições paralelas não excedem a cota por conta', async () => {
    let liberar!: () => void;
    const espera = new Promise<void>((resolve) => {
      liberar = resolve;
    });
    const prazo = setTimeout(liberar, 250);
    autenticar.mockImplementation(async () => {
      await espera;
      return { tipo: 'recusa' };
    });
    const respostas = await Promise.all(
      Array.from({ length: 5 }, () => login('paralelo@example.test')),
    );
    clearTimeout(prazo);
    expect(respostas.map((r) => r.status).sort()).toEqual([
      401, 401, 429, 429, 429,
    ]);
    expect(autenticar).toHaveBeenCalledTimes(2);
    for (const r of respostas) validarContrato('ID04', r);
  });
});

describe('T05: limites de cadastro e recuperação', () => {
  let app: INestApplication;
  let cookie: string[];
  let csrf: string;
  beforeEach(async () => {
    app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        ...{ segredoIdentidade: 'segredo-identidade-ficticio-1234567890' },
        origens: [origem],
        saltosProxy: 1,
      },
      banco: { verificar: async () => {} },
      identidade: {
        repositorio: new RepositorioMemoria(),
        limites: {
          cadastroOrigem: { maximo: 2, janelaMs: 600000 },
          recuperacaoConta: { maximo: 2, janelaMs: 900000 },
          recuperacaoOrigem: { maximo: 100, janelaMs: 900000 },
        },
      },
    } as Parameters<typeof criarAplicacao>[0]);
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    cookie = contexto.headers['set-cookie'] as unknown as string[];
    csrf = contexto.body.csrfToken;
  });
  afterEach(async () => app?.close());
  function enviar(rota: string, corpo: object, ip = '192.0.2.1') {
    return request(app.getHttpServer())
      .post(`/api/v1/${rota}`)
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .set('X-Forwarded-For', ip)
      .send(corpo);
  }
  it('cadastro conta por origem e mantém cota separada para outro endereço', async () => {
    await enviar('clientes', {}).expect(422);
    await enviar('clientes', {}).expect(422);
    const bloqueada = await enviar('clientes', {}).expect(429);
    validarContrato('ID01', bloqueada);
    expect(bloqueada.headers['retry-after']).toMatch(/^[1-9][0-9]*$/);
    await enviar('clientes', {}, '192.0.2.2').expect(422);
  });
  it('respostas paralelas para conta desconhecida respeitam cota de recuperação', async () => {
    const inicio = await enviar('recuperacao/tentativas', {
      email: 'ausente@example.test',
    }).expect(200);
    validarContrato('ID09', inicio);
    const respostas = await Promise.all(
      Array.from({ length: 5 }, () =>
        enviar('recuperacao/validacoes', {
          tentativa: inicio.body.tentativa,
          resposta: 'resposta fictícia',
        }),
      ),
    );
    expect(respostas.map((r) => r.status).sort()).toEqual([
      422, 422, 429, 429, 429,
    ]);
    for (const r of respostas) {
      validarContrato('ID10', r);
      if (r.status === 422) expect(r.body.codigo).toBe('TENTATIVA_INVALIDA');
      else expect(r.headers['retry-after']).toMatch(/^[1-9][0-9]*$/);
    }
    await enviar('recuperacao/tentativas', {
      email: 'ausente@example.test',
    }).expect(200);
  });
});

describe('T05: limites por origem são independentes por operação', () => {
  let app: INestApplication;
  let cookie: string[];
  let csrf: string;
  beforeAll(async () => {
    app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        ...{ segredoIdentidade: 'segredo-identidade-ficticio-1234567890' },
        origens: [origem],
        saltosProxy: 1,
      },
      banco: { verificar: async () => {} },
      identidade: {
        repositorio: new RepositorioMemoria(),
        auth: { autenticarNoProvedor: async () => ({ tipo: 'recusa' }) },
        limites: {
          loginConta: { maximo: 100, janelaMs: 300000 },
          loginOrigem: { maximo: 2, janelaMs: 300000 },
          recuperacaoConta: { maximo: 100, janelaMs: 900000 },
          recuperacaoOrigem: { maximo: 2, janelaMs: 900000 },
        },
      },
    } as Parameters<typeof criarAplicacao>[0]);
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    cookie = contexto.headers['set-cookie'] as unknown as string[];
    csrf = contexto.body.csrfToken;
  });
  afterAll(async () => app?.close());
  function enviar(rota: string, corpo: object, ip = '192.0.2.10') {
    return request(app.getHttpServer())
      .post(`/api/v1/${rota}`)
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .set('X-Forwarded-For', ip)
      .send(corpo);
  }
  it('limita tentativas paralelas de login por origem mesmo com e-mails distintos', async () => {
    const resultados = await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        enviar('sessao', {
          email: `ausente${i}@example.test`,
          senha: 'Senha fictícia 123!',
        }),
      ),
    );
    expect(resultados.map((r) => r.status).sort()).toEqual([
      401, 401, 429, 429,
    ]);
    for (const r of resultados) validarContrato('ID04', r);
    await enviar(
      'sessao',
      { email: 'outra-origem@example.test', senha: 'Senha fictícia 123!' },
      '192.0.2.11',
    ).expect(401);
  });
  it('limita respostas de recuperação por origem sem afetar ID09', async () => {
    const desafios = await Promise.all(
      Array.from({ length: 4 }, (_, i) =>
        enviar('recuperacao/tentativas', {
          email: `recuperacao${i}@example.test`,
        }),
      ),
    );
    expect(desafios.map((r) => r.status)).toEqual([200, 200, 200, 200]);
    const resultados = await Promise.all(
      desafios.map((r) =>
        enviar('recuperacao/validacoes', {
          tentativa: r.body.tentativa,
          resposta: 'resposta fictícia',
        }),
      ),
    );
    expect(resultados.map((r) => r.status).sort()).toEqual([
      422, 422, 429, 429,
    ]);
    for (const r of resultados) validarContrato('ID10', r);
    await enviar('recuperacao/tentativas', {
      email: 'outra@example.test',
    }).expect(200);
    await enviar(
      'recuperacao/validacoes',
      { tentativa: desafios[0]!.body.tentativa, resposta: 'resposta fictícia' },
      '192.0.2.11',
    ).expect(422);
  });
});
