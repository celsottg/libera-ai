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

describe('T08 QA · S12 HTTP e contrato', () => {
  let app: INestApplication;
  let cookie: string;
  let csrf: string;
  let analistaCookie: string;
  let analistaCsrf: string;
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
    const ctxAnalista = await request(app.getHttpServer()).get(
      '/api/v1/contexto',
    );
    const loginAnalista = await request(app.getHttpServer())
      .post('/api/v1/sessao')
      .set('Origin', origem)
      .set('Cookie', ctxAnalista.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', ctxAnalista.body.csrfToken)
      .send({
        email: 'analista@example.test',
        senha: 'Senha ficticia protegida 1901!',
      })
      .expect(200);
    analistaCookie = (
      loginAnalista.headers['set-cookie'] as unknown as string[]
    ).find((c) => c.startsWith('sessao='))!;
    analistaCsrf = loginAnalista.body.csrfToken;
  });
  afterAll(async () => app?.close());
  const enviar = (bytes: Buffer, nome: string, tipo: string) =>
    request(app.getHttpServer())
      .post('/api/v1/arquivos-temporarios')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .field('destino', 'INICIAL')
      .field('chaveEnvio', 'b7c0caef-2b47-4ced-82db-42b2be4c8080')
      .field('categoria', 'IDENTIDADE')
      .attach('arquivo', bytes, { filename: nome, contentType: tipo });

  it('rejeita 5.000.001 bytes com 413 em JSON', async () => {
    const bytes = Buffer.alloc(5_000_001);
    bytes.write('%PDF-1.7');
    const r = await enviar(bytes, 'identidade.pdf', 'application/pdf').expect(
      413,
    );
    validarContrato('S12', r);
    expect(r.body.codigo).toBe('ARQUIVO_GRANDE');
  });

  it('rejeita assinatura incompatível com extensão e tipo', async () => {
    const r = await enviar(
      Buffer.from('não é um PDF'),
      'identidade.pdf',
      'application/pdf',
    ).expect(422);
    validarContrato('S12', r);
    expect(r.body.codigo).toBe('CONTEUDO_INVALIDO');
  });
  it.each([
    ['identidade.exe', 'application/pdf', Buffer.from('%PDF-1.7')],
    ['identidade.pdf', 'text/plain', Buffer.from('%PDF-1.7')],
  ])(
    'recusa extensão ou tipo declarado fora da lista: %s',
    async (nome, tipo, bytes) => {
      const r = await enviar(bytes, nome, tipo).expect(415);
      validarContrato('S12', r);
      expect(r.body.codigo).toBe('TIPO_NAO_ACEITO');
    },
  );

  it('recusa arquivo vazio como conteúdo inválido', async () => {
    const r = await enviar(
      Buffer.alloc(0),
      'identidade.pdf',
      'application/pdf',
    ).expect(422);
    validarContrato('S12', r);
    expect(r.body.codigo).toBe('CONTEUDO_INVALIDO');
  });

  it('recusa dois arquivos no mesmo multipart', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/v1/arquivos-temporarios')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .field('destino', 'INICIAL')
      .field('chaveEnvio', 'b7c0caef-2b47-4ced-82db-42b2be4c8080')
      .field('categoria', 'IDENTIDADE')
      .attach('arquivo', Buffer.from('%PDF-1.7'), 'um.pdf')
      .attach('arquivo', Buffer.from('%PDF-1.7'), 'dois.pdf')
      .expect(400);
    validarContrato('S12', r);
  });

  it('S12 informa todos os campos de destino ausentes', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/v1/arquivos-temporarios')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .field('destino', 'INICIAL')
      .attach('arquivo', Buffer.from('%PDF-1.7'), {
        filename: 'rg.pdf',
        contentType: 'application/pdf',
      })
      .expect(422);
    validarContrato('S12', r);
    expect(r.body.codigo).toBe('CAMPO_INVALIDO');
    expect(r.body.erros).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ campo: 'chaveEnvio' }),
        expect.objectContaining({ campo: 'categoria' }),
      ]),
    );
  });

  it('S12 recusa destino repetido, sem coerção de array para texto', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/v1/arquivos-temporarios')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .field('destino', 'INICIAL')
      .field('destino', 'PENDENCIA')
      .field('chaveEnvio', 'b7c0caef-2b47-4ced-82db-42b2be4c8080')
      .field('categoria', 'IDENTIDADE')
      .attach('arquivo', Buffer.from('%PDF-1.7'), {
        filename: 'rg.pdf',
        contentType: 'application/pdf',
      })
      .expect(422);
    validarContrato('S12', r);
    expect(r.body.codigo).toBe('CAMPO_INVALIDO');
    expect(r.body.erros).toEqual(
      expect.arrayContaining([expect.objectContaining({ campo: 'destino' })]),
    );
  });

  it('S12 recusa destino em forma de objeto', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/v1/arquivos-temporarios')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .field('destino[tipo]', 'INICIAL')
      .field('chaveEnvio', 'b7c0caef-2b47-4ced-82db-42b2be4c8080')
      .field('categoria', 'IDENTIDADE')
      .attach('arquivo', Buffer.from('%PDF-1.7'), {
        filename: 'rg.pdf',
        contentType: 'application/pdf',
      })
      .expect(422);
    validarContrato('S12', r);
    expect(r.body.codigo).toBe('CAMPO_INVALIDO');
    expect(r.body.erros).toEqual(
      expect.arrayContaining([expect.objectContaining({ campo: 'destino' })]),
    );
  });

  it.each([
    ['S01', 'post', '/api/v1/solicitacoes'],
    ['S02', 'get', '/api/v1/minhas-solicitacoes'],
    ['S03', 'get', '/api/v1/solicitacoes/1'],
    ['S12', 'post', '/api/v1/arquivos-temporarios'],
    ['S26', 'post', '/api/v1/solicitacoes/1/revelacoes'],
    ['S27', 'get', '/api/v1/solicitacoes/1/arquivos/1'],
  ] as const)(
    '%s exige sessão e cumpre o contrato',
    async (caso, metodo, rota) => {
      const r = await request(app.getHttpServer())[metodo](rota).expect(401);
      validarContrato(caso, r);
      expect(r.body.codigo).toBe('SESSAO_INVALIDA');
    },
  );

  it('S01 indica a renda ausente antes de criar uma solicitação', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/v1/solicitacoes')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .send({
        chaveEnvio: 'b7c0caef-2b47-4ced-82db-42b2be4c8080',
        modalidade: 'PESSOAL',
        versaoModalidade: 1,
        valorCentavos: 3000000,
        parcelas: 24,
        finalidade: 'Reforma fictícia',
        rendaDeclaradaCentavos: 400000,
        identidade: { tipo: 'RG', referencias: ['referencia-ficticia'] },
      })
      .expect(422);
    validarContrato('S01', r);
    expect(r.body.codigo).toBe('CAMPO_INVALIDO');
    expect(r.body.erros).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          campo: expect.stringMatching(/^renda(?:\.|$)/),
        }),
      ]),
    );
  });
  it('S02 informa os dois parâmetros de paginação inválidos', async () => {
    const r = await request(app.getHttpServer())
      .get('/api/v1/minhas-solicitacoes?pagina=0&tamanho=101')
      .set('Cookie', cookie)
      .expect(422);
    validarContrato('S02', r);
    expect(r.body.codigo).toBe('CAMPO_INVALIDO');
    expect(r.body.erros).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ campo: 'pagina' }),
        expect.objectContaining({ campo: 'tamanho' }),
      ]),
    );
  });
  it.each([
    ['S01', '/api/v1/solicitacoes'],
    ['S12', '/api/v1/arquivos-temporarios'],
  ] as const)(
    '%s nega perfil analista antes de ler o corpo',
    async (caso, rota) => {
      const r = await request(app.getHttpServer())
        .post(rota)
        .set('Origin', origem)
        .set('Cookie', analistaCookie)
        .set('X-CSRF-Token', analistaCsrf)
        .send({})
        .expect(403);
      validarContrato(caso, r);
      expect(r.body.codigo).toBe('ACESSO_NEGADO');
    },
  );

  it.each([
    ['S01', '/api/v1/solicitacoes'],
    ['S12', '/api/v1/arquivos-temporarios'],
    ['S26', '/api/v1/solicitacoes/1/revelacoes'],
  ] as const)('%s exige CSRF antes do corpo', async (caso, rota) => {
    const r = await request(app.getHttpServer())
      .post(rota)
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', 'invalido')
      .send({})
      .expect(403);
    validarContrato(caso, r);
    expect(r.body.codigo).toBe('CSRF_INVALIDO');
  });

  it.each([
    ['S01', '/api/v1/solicitacoes'],
    ['S26', '/api/v1/solicitacoes/1/revelacoes'],
  ] as const)(
    '%s rejeita JSON malformado e Content-Type incorreto',
    async (caso, rota) => {
      const iniciar = () =>
        request(app.getHttpServer())
          .post(rota)
          .set('Origin', origem)
          .set('Cookie', cookie)
          .set('X-CSRF-Token', csrf);
      const invalido = await iniciar()
        .set('Content-Type', 'application/json')
        .send('{')
        .expect(400);
      validarContrato(caso, invalido);
      expect(invalido.body.codigo).toBe('REQUISICAO_INVALIDA');
      const tipo = await iniciar()
        .set('Content-Type', 'text/plain')
        .send('texto fictício')
        .expect(415);
      validarContrato(caso, tipo);
      expect(tipo.body.codigo).toBe('TIPO_NAO_ACEITO');
    },
  );

  it('S01 agrega erros de Crédito e documentos, inclusive versão ausente', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/v1/solicitacoes')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .send({})
      .expect(422);
    validarContrato('S01', r);
    expect(r.body.codigo).toBe('CAMPO_INVALIDO');
    for (const campo of [
      'versaoModalidade',
      'valorCentavos',
      'identidade.tipo',
      'renda.referencias',
    ])
      expect(r.body.erros).toEqual(
        expect.arrayContaining([expect.objectContaining({ campo })]),
      );
  });

  it('S12 rejeita multipart truncado com REQUISICAO_INVALIDA', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/v1/arquivos-temporarios')
      .set('Origin', origem)
      .set('Cookie', cookie)
      .set('X-CSRF-Token', csrf)
      .set('Content-Type', 'multipart/form-data; boundary=ficticio')
      .send(
        '--ficticio\r\nContent-Disposition: form-data; name="destino"\r\n\r\nINICIAL',
      )
      .expect(400);
    validarContrato('S12', r);
    expect(r.body.codigo).toBe('REQUISICAO_INVALIDA');
  });
});
