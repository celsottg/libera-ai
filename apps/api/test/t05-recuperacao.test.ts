import type { INestApplication } from '@nestjs/common';
import { hash } from '@node-rs/argon2';
import request from 'supertest';
import { criarAplicacao } from '../src/app';
import { RepositorioMemoria } from '../src/modules/identidade/application/repositorio-memoria.test-helper';
import { validarContrato } from './suporte/contrato';

const origem = 'http://localhost:3000';
const email = 'recuperacao@example.test';
const resposta = 'planeta de papel';

describe('T05: recuperação HTTP com relógio controlado', () => {
  let agora: number;
  let app: INestApplication;
  let repositorio: RepositorioMemoria;
  let cookie: string[];
  let csrf: string;
  const alterarSenha = jest.fn(async () => ({ tipo: 'sucesso' as const }));

  beforeEach(async () => {
    agora = Date.parse('2026-01-01T10:00:00Z');
    alterarSenha.mockClear();
    repositorio = new RepositorioMemoria([
      {
        id: 1n,
        authId: '00000000-0000-4000-8000-000000000081',
        nome: 'Pessoa fictícia',
        cpf: '52998224725',
        emailNormalizado: email,
        perfil: 'CLIENTE',
        situacao: 'ATIVA',
        cadastroRef: '00000000-0000-4000-8000-000000000082',
        perguntaCodigo: 'PRIMEIRO_ANIMAL',
        respostaHash: await hash(resposta),
        criadoEm: agora,
      },
    ]);
    app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        ...{ segredoIdentidade: 'segredo-identidade-ficticio-1234567890' },
        origens: [origem],
      },
      relogio: { agora: () => agora, dataEmSaoPaulo: () => '2026-01-01' },
      banco: { verificar: async () => {} },
      identidade: {
        repositorio,
        auth: { alterarSenhaNoProvedor: alterarSenha },
      },
    } as Parameters<typeof criarAplicacao>[0]);
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    cookie = contexto.headers['set-cookie'] as unknown as string[];
    csrf = contexto.body.csrfToken;
  });
  afterEach(async () => app?.close());
  function enviar(rota: string, corpo: object) {
    return request(app.getHttpServer())
      .post(`/api/v1/recuperacao/${rota}`)
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .send(corpo);
  }

  it('aceita autorização vigente às 10h06 mesmo com tentativa das 10h00 vencida', async () => {
    const inicio = await enviar('tentativas', { email }).expect(200);
    validarContrato('ID09', inicio);
    agora += 4 * 60000;
    const validacao = await enviar('validacoes', {
      tentativa: inicio.body.tentativa,
      resposta: '  PLANETA  de papel ',
    }).expect(200);
    validarContrato('ID10', validacao);
    agora += 2 * 60000;
    const base = {
      tentativa: inicio.body.tentativa,
      autorizacao: validacao.body.autorizacao,
    };
    const senhaLonga = 'é'.repeat(36) + 'a';
    const invalida = await enviar('redefinicoes', {
      ...base,
      novaSenha: senhaLonga,
      confirmacaoSenha: senhaLonga,
    }).expect(422);
    validarContrato('ID11', invalida);
    expect(alterarSenha).not.toHaveBeenCalled();
    const senhaValida = 'é'.repeat(36);
    const trocada = await enviar('redefinicoes', {
      ...base,
      novaSenha: senhaValida,
      confirmacaoSenha: senhaValida,
    }).expect(204);
    validarContrato('ID11', trocada);
    expect(alterarSenha).toHaveBeenCalledTimes(1);
  });

  it('duas respostas corretas simultâneas não geram duas autorizações', async () => {
    const inicio = await enviar('tentativas', { email }).expect(200);
    const chamadas = await Promise.all(
      Array.from({ length: 2 }, () =>
        enviar('validacoes', { tentativa: inicio.body.tentativa, resposta }),
      ),
    );
    expect(chamadas.map((r) => r.status).sort()).toEqual([200, 422]);
    for (const r of chamadas) validarContrato('ID10', r);
    expect(repositorio.autorizacoes.size).toBe(1);
  });

  it.each([
    [299999, 204],
    [300000, 422],
  ])('autorização após %i ms devolve %i', async (delta, status) => {
    const inicio = await enviar('tentativas', { email }).expect(200);
    const validacao = await enviar('validacoes', {
      tentativa: inicio.body.tentativa,
      resposta,
    }).expect(200);
    agora += delta;
    const novaSenha = 'Senha ficticia protegida 1923!';
    const r = await enviar('redefinicoes', {
      tentativa: inicio.body.tentativa,
      autorizacao: validacao.body.autorizacao,
      novaSenha,
      confirmacaoSenha: novaSenha,
    }).expect(status);
    validarContrato('ID11', r);
    expect(alterarSenha).toHaveBeenCalledTimes(status === 204 ? 1 : 0);
  });
});
