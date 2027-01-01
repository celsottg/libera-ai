import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { criarAplicacao } from '../src/app';
import { RepositorioMemoria } from '../src/modules/identidade/application/repositorio-memoria.test-helper';
import { validarContrato } from './suporte/contrato';

const origem = 'http://localhost:3000';
const authId = '00000000-0000-4000-8000-000000000071';
const analistaAuthId = '00000000-0000-4000-8000-000000000073';
const versao = {
  id: '1',
  codigo: 'PESSOAL',
  nome: 'Crédito pessoal',
  versao: 1,
  taxaMensalBps: 100,
  vigenteDesde: new Date('2020-01-01T00:00:00Z'),
};

describe('T07 QA · HTTP e contrato', () => {
  let app: INestApplication;
  let cookie: string;
  let csrf: string;
  const listarVersoes = jest.fn(async (): Promise<(typeof versao)[]> => [
    versao,
  ]);
  beforeAll(async () => {
    const repo = new RepositorioMemoria([
      {
        id: 1n,
        authId,
        nome: 'Cliente fictício',
        cpf: '52998224725',
        emailNormalizado: 'qa@example.test',
        perfil: 'CLIENTE',
        situacao: 'ATIVA',
        cadastroRef: '00000000-0000-4000-8000-000000000072',
        perguntaCodigo: 'PRIMEIRO_ANIMAL',
        respostaHash: 'hash-ficticio',
        criadoEm: Date.now(),
      },
      {
        id: 2n,
        authId: analistaAuthId,
        nome: 'Analista fictício',
        cpf: '16899535009',
        emailNormalizado: 'analista@example.test',
        perfil: 'ANALISTA',
        situacao: 'ATIVA',
        cadastroRef: '00000000-0000-4000-8000-000000000074',
        perguntaCodigo: 'PRIMEIRO_ANIMAL',
        respostaHash: 'hash-ficticio',
        criadoEm: Date.now(),
      },
    ]);
    app = await criarAplicacao({
      configuracao: {
        segredoPreSessao: 'segredo-ficticio-somente-teste-123456',
        segredoIdentidade: 'segredo-identidade-ficticio-1234567890',
        origens: [origem],
      },
      banco: { verificar: async () => {} },
      identidade: {
        repositorio: repo,
        auth: {
          autenticarNoProvedor: async ({ email }: { email: string }) => ({
            tipo: 'sucesso',
            authId: email === 'analista@example.test' ? analistaAuthId : authId,
            tokens: {
              accessToken: 'acesso-ficticio',
              refreshToken: 'refresh-ficticio',
              expiraEm: Date.now() + 3600000,
            },
          }),
        },
      },
      credito: { catalogo: { listarVersoes } },
    } as Parameters<typeof criarAplicacao>[0]);
    const ctx = await request(app.getHttpServer()).get('/api/v1/contexto');
    const login = await request(app.getHttpServer())
      .post('/api/v1/sessao')
      .set('Origin', origem)
      .set('Cookie', ctx.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', ctx.body.csrfToken)
      .send({
        email: 'qa@example.test',
        senha: 'Senha ficticia protegida 1901!',
      })
      .expect(200);
    cookie = (login.headers['set-cookie'] as unknown as string[]).find((c) =>
      c.startsWith('sessao='),
    )!;
    csrf = login.body.csrfToken;
  });
  afterAll(async () => app?.close());
  beforeEach(() => listarVersoes.mockClear());
  const simular = (corpo: object) =>
    request(app.getHttpServer())
      .post('/api/v1/simulacoes')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .send(corpo);
  it('rejeita simultaneamente valor, prazo e finalidade inválidos antes do catálogo', async () => {
    const r = await simular({
      modalidade: 'PESSOAL',
      valorCentavos: 5000001,
      parcelas: 5,
      finalidade: '  ',
    }).expect(422);
    validarContrato('CR02', r);
    expect(r.body.codigo).toBe('CAMPO_INVALIDO');
    expect(r.body.erros).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          campo: 'valorCentavos',
          codigo: 'FORA_DA_FAIXA',
        }),
        expect.objectContaining({ campo: 'parcelas', codigo: 'FORA_DA_FAIXA' }),
        expect.objectContaining({
          campo: 'finalidade',
          codigo: 'CAMPO_INVALIDO',
        }),
      ]),
    );
    expect(listarVersoes).not.toHaveBeenCalled();
  });
  it('CR01 respeita contrato e limites do produto', async () => {
    const r = await request(app.getHttpServer())
      .get('/api/v1/modalidades')
      .set('Cookie', cookie)
      .expect(200);
    validarContrato('CR01', r);
    expect(r.body.itens).toHaveLength(1);
    for (const item of r.body.itens) {
      expect(item.valorMinCentavos).toBeGreaterThanOrEqual(100000);
      expect(item.valorMaxCentavos).toBeLessThanOrEqual(5000000);
      expect(item.parcelasMin).toBeGreaterThanOrEqual(6);
      expect(item.parcelasMax).toBeLessThanOrEqual(48);
    }
  });
  it('CR02 devolve valores calculados pelo servidor e ignora campos adicionais', async () => {
    const corpo = {
      modalidade: 'PESSOAL',
      valorCentavos: 3000000,
      parcelas: 24,
      finalidade: '  Reforma  ',
      taxaMensal: '0.1',
      totalCentavos: 1,
      parcelaRegularCentavos: 1,
    };
    const r = await simular(corpo).expect(200);
    validarContrato('CR02', r);
    expect(r.body).toEqual({
      modalidade: 'PESSOAL',
      versaoModalidade: 1,
      valorCentavos: 3000000,
      taxaMensal: '0.01',
      parcelas: 24,
      parcelaRegularCentavos: 141220,
      ultimaParcelaCentavos: 141231,
      maiorParcelaCentavos: 141231,
      jurosCentavos: 389291,
      totalCentavos: 3389291,
    });
    const outra = await simular({ ...corpo, finalidade: 'Outro uso' }).expect(
      200,
    );
    expect(outra.body).toEqual(r.body);
  });
  it.each([
    ['modalidade', 'DESCONHECIDA', 'CAMPO_INVALIDO'],
    ['modalidade', 'constructor', 'CAMPO_INVALIDO'],
    ['valorCentavos', 99999, 'FORA_DA_FAIXA'],
    ['valorCentavos', 5000001, 'FORA_DA_FAIXA'],
    ['valorCentavos', 100000.5, 'CAMPO_INVALIDO'],
    ['valorCentavos', '100000', 'CAMPO_INVALIDO'],
    ['parcelas', 5, 'FORA_DA_FAIXA'],
    ['parcelas', 49, 'FORA_DA_FAIXA'],
    ['parcelas', 6.5, 'CAMPO_INVALIDO'],
    ['finalidade', '', 'CAMPO_INVALIDO'],
    ['finalidade', 'a'.repeat(201), 'CAMPO_INVALIDO'],
    ['finalidade', 'a\0b', 'CAMPO_INVALIDO'],
  ])('CR02 rejeita %s inválido (%s)', async (campo, valor, codigo) => {
    const r = await simular({
      modalidade: 'PESSOAL',
      valorCentavos: 3000000,
      parcelas: 24,
      finalidade: 'Reforma',
      [campo]: valor,
    }).expect(422);
    validarContrato('CR02', r);
    expect(r.body.erros).toEqual(
      expect.arrayContaining([expect.objectContaining({ campo, codigo })]),
    );
    expect(listarVersoes).not.toHaveBeenCalled();
  });
  it('modalidade válida sem versão vigente retorna erro específico', async () => {
    const r = await simular({
      modalidade: 'VEICULOS',
      valorCentavos: 100000,
      parcelas: 6,
      finalidade: 'Viagem',
    }).expect(422);
    validarContrato('CR02', r);
    expect(r.body.codigo).toBe('MODALIDADE_INDISPONIVEL');
  });
  it.each([
    ['CR01', 'get', '/api/v1/modalidades'],
    ['CR02', 'post', '/api/v1/simulacoes'],
  ] as const)('%s exige sessão', async (caso, metodo, rota) => {
    const r = await request(app.getHttpServer())[metodo](rota).expect(401);
    validarContrato(caso, r);
    expect(r.body.codigo).toBe('SESSAO_INVALIDA');
  });
  it('CR02 exige CSRF válido', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/v1/simulacoes')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'invalido')
      .send({})
      .expect(403);
    validarContrato('CR02', r);
    expect(r.body.codigo).toBe('CSRF_INVALIDO');
  });

  it.each([1001, -1])(
    'taxa vigente inválida %i gera 500 em CR01 e CR02',
    async (taxaMensalBps) => {
      listarVersoes.mockResolvedValue([{ ...versao, taxaMensalBps }]);
      try {
        const a = await request(app.getHttpServer())
          .get('/api/v1/modalidades')
          .set('Cookie', cookie)
          .expect(500);
        validarContrato('CR01', a);
        expect(a.body.codigo).toBe('ERRO_INTERNO');
        const b = await simular({
          modalidade: 'PESSOAL',
          valorCentavos: 100000,
          parcelas: 6,
          finalidade: 'Reforma',
        }).expect(500);
        validarContrato('CR02', b);
        expect(b.body.codigo).toBe('ERRO_INTERNO');
      } finally {
        listarVersoes.mockResolvedValue([versao]);
      }
    },
  );
  it('nome vigente em branco gera 500 em CR01 e CR02', async () => {
    listarVersoes.mockResolvedValue([{ ...versao, nome: '  ' }]);
    try {
      expect(
        (
          await request(app.getHttpServer())
            .get('/api/v1/modalidades')
            .set('Cookie', cookie)
            .expect(500)
        ).body.codigo,
      ).toBe('ERRO_INTERNO');
      expect(
        (
          await simular({
            modalidade: 'PESSOAL',
            valorCentavos: 100000,
            parcelas: 6,
            finalidade: 'Reforma',
          }).expect(500)
        ).body.codigo,
      ).toBe('ERRO_INTERNO');
    } finally {
      listarVersoes.mockResolvedValue([versao]);
    }
  });
  it('falha na leitura do catálogo gera 503 sem revelar detalhes', async () => {
    listarVersoes.mockRejectedValue(new Error('detalhe-interno-ficticio'));
    try {
      const a = await request(app.getHttpServer())
        .get('/api/v1/modalidades')
        .set('Cookie', cookie)
        .expect(503);
      const b = await simular({
        modalidade: 'PESSOAL',
        valorCentavos: 100000,
        parcelas: 6,
        finalidade: 'Reforma',
      }).expect(503);
      for (const [caso, r] of [
        ['CR01', a],
        ['CR02', b],
      ] as const) {
        validarContrato(caso, r);
        expect(r.body.codigo).toBe('SERVICO_INDISPONIVEL');
        expect(JSON.stringify(r.body)).not.toContain(
          'detalhe-interno-ficticio',
        );
      }
    } finally {
      listarVersoes.mockResolvedValue([versao]);
    }
  });
  it.each(['CR01', 'CR02'] as const)(
    'analista recebe ACESSO_NEGADO em %s',
    async (caso) => {
      const ctx = await request(app.getHttpServer()).get('/api/v1/contexto');
      const login = await request(app.getHttpServer())
        .post('/api/v1/sessao')
        .set('Origin', origem)
        .set('Cookie', ctx.headers['set-cookie'] as unknown as string[])
        .set('X-CSRF-Token', ctx.body.csrfToken)
        .send({
          email: 'analista@example.test',
          senha: 'Senha ficticia protegida 1901!',
        })
        .expect(200);
      const analistaCookie = (
        login.headers['set-cookie'] as unknown as string[]
      ).find((c) => c.startsWith('sessao='))!;
      const r =
        caso === 'CR01'
          ? await request(app.getHttpServer())
              .get('/api/v1/modalidades')
              .set('Cookie', analistaCookie)
              .expect(403)
          : await request(app.getHttpServer())
              .post('/api/v1/simulacoes')
              .set('Cookie', analistaCookie)
              .set('Origin', origem)
              .set('X-CSRF-Token', login.body.csrfToken)
              .send({
                modalidade: 'PESSOAL',
                valorCentavos: 100000,
                parcelas: 6,
                finalidade: 'Reforma',
              })
              .expect(403);
      validarContrato(caso, r);
      expect(r.body.codigo).toBe('ACESSO_NEGADO');
    },
  );
  it('log de erro 500 não expõe finalidade, valor ou cliente', async () => {
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    listarVersoes.mockResolvedValue([{ ...versao, nome: '' }]);
    try {
      await simular({
        modalidade: 'PESSOAL',
        valorCentavos: 456789,
        parcelas: 24,
        finalidade: 'finalidade-privada-ficticia',
      }).expect(500);
      const saida = JSON.stringify(log.mock.calls);
      expect(saida).not.toContain('finalidade-privada-ficticia');
      expect(saida).not.toContain('456789');
      expect(saida).not.toContain('qa@example.test');
      expect(log).toHaveBeenCalled();
    } finally {
      listarVersoes.mockResolvedValue([versao]);
      log.mockRestore();
    }
  });
  it('CR02 recusa JSON ilegível', async () => {
    const json = await request(app.getHttpServer())
      .post('/api/v1/simulacoes')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .set('Content-Type', 'application/json')
      .send('{')
      .expect(400);
    validarContrato('CR02', json);
    expect(json.body.codigo).toBe('REQUISICAO_INVALIDA');
  });
  it('CR02 recusa tipo não aceito', async () => {
    const tipo = await request(app.getHttpServer())
      .post('/api/v1/simulacoes')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .set('Content-Type', 'text/plain')
      .send('fictício')
      .expect(415);
    validarContrato('CR02', tipo);
    expect(tipo.body.codigo).toBe('TIPO_NAO_ACEITO');
  });
});
