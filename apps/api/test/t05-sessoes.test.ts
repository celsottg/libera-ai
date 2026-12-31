import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { criarAplicacao } from '../src/app';
import { RepositorioMemoria } from '../src/modules/identidade/application/repositorio-memoria.test-helper';
import { validarContrato } from './suporte/contrato';

const origem = 'http://localhost:3000';
const authId = '00000000-0000-4000-8000-000000000091';

describe('T05: renovação e saída HTTP', () => {
  let agora: number;
  let app: INestApplication;
  let repositorio: RepositorioMemoria;
  let sessao: string;
  let csrf: string;
  const renovar = jest.fn();
  const revogar = jest.fn();
  const ocorrencias = { registrar: jest.fn() };
  beforeEach(async () => {
    agora = Date.parse('2026-01-01T10:00:00Z');
    renovar.mockReset().mockResolvedValue({ tipo: 'incerto' });
    revogar.mockReset().mockResolvedValue({ tipo: 'sucesso' });
    ocorrencias.registrar.mockReset();
    repositorio = new RepositorioMemoria([
      {
        id: 1n,
        authId,
        nome: 'Pessoa fictícia',
        cpf: '52998224725',
        emailNormalizado: 'sessao@example.test',
        perfil: 'CLIENTE',
        situacao: 'ATIVA',
        cadastroRef: '00000000-0000-4000-8000-000000000092',
        perguntaCodigo: 'PRIMEIRO_ANIMAL',
        respostaHash: 'hash-ficticio',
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
        ocorrencias,
        auth: {
          autenticarNoProvedor: async () => ({
            tipo: 'sucesso',
            authId,
            tokens: {
              accessToken: 'acesso-ficticio',
              refreshToken: 'refresh-ficticio',
              expiraEm: agora + 90000,
            },
          }),
          renovarNoProvedor: renovar,
          revogarNoProvedor: revogar,
        },
      },
    } as Parameters<typeof criarAplicacao>[0]);
    const contexto = await request(app.getHttpServer()).get('/api/v1/contexto');
    const login = await request(app.getHttpServer())
      .post('/api/v1/sessao')
      .set('Origin', origem)
      .set('Cookie', contexto.headers['set-cookie'] as unknown as string[])
      .set('X-CSRF-Token', contexto.body.csrfToken)
      .send({ email: 'sessao@example.test', senha: 'Senha fictícia 123!' })
      .expect(200);
    sessao = (login.headers['set-cookie'] as unknown as string[]).find((c) =>
      c.startsWith('sessao='),
    )!;
    csrf = login.body.csrfToken;
  });
  afterEach(async () => app?.close());
  const contexto = () =>
    request(app.getHttpServer()).get('/api/v1/contexto').set('Cookie', sessao);
  const sair = () =>
    request(app.getHttpServer())
      .delete('/api/v1/sessao')
      .set('Cookie', sessao)
      .set('Origin', origem)
      .set('X-CSRF-Token', csrf);

  it('encerra uma sessão com tokens ilegíveis e responde 401', async () => {
    const registro = [...repositorio.sessoes.values()][0]!;
    registro.tokensCifrados = Uint8Array.of(1, 2, 3);

    const falha = await request(app.getHttpServer())
      .get('/api/v1/analistas/ativos')
      .set('Cookie', sessao)
      .expect(401);
    expect(falha.body.codigo).toBe('SESSAO_INVALIDA');
    expect(registro.revogadaEm).toBe(agora);
    expect(ocorrencias.registrar).toHaveBeenCalledWith('TOKENS_ILEGIVEIS');
    expect(renovar).not.toHaveBeenCalled();
    expect(revogar).not.toHaveBeenCalled();
  });

  it('indisponibilidade antes do vencimento mantém acesso; após vencer retorna 503 e tenta de novo', async () => {
    agora += 31000;
    const antes = await contexto().expect(200);
    validarContrato('AP1', antes);
    expect(antes.body.usuario.nome).toBe('Pessoa fictícia');
    expect(antes.body.csrfToken).toBe(csrf);
    expect(antes.headers['set-cookie']).toBeUndefined();
    agora += 60000;
    const depois = await contexto().expect(503);
    validarContrato('AP1', depois);
    expect(depois.body.codigo).toBe('SERVICO_INDISPONIVEL');
    expect(depois.headers['set-cookie']).toBeUndefined();
    expect(renovar).toHaveBeenCalledTimes(2);
    expect([...repositorio.sessoes.values()][0]!.revogadaEm).toBeNull();
  });

  it('saída com token vencido renova sem gravar e revoga no Auth', async () => {
    agora += 91000;
    renovar.mockResolvedValue({
      tipo: 'sucesso',
      authId,
      tokens: {
        accessToken: 'acesso-renovado-ficticio',
        refreshToken: 'refresh-renovado-ficticio',
        expiraEm: agora + 60000,
      },
    });
    const r = await sair().expect(204);
    validarContrato('ID08', r);
    expect(renovar).toHaveBeenCalledTimes(1);
    expect(revogar).toHaveBeenCalledWith(
      'acesso-renovado-ficticio',
      expect.any(AbortSignal),
    );
    expect([...repositorio.sessoes.values()][0]!.revogadaEm).not.toBeNull();
    const anonimo = await contexto().expect(200);
    expect(anonimo.body.usuario).toBeNull();
  });

  it('saída com Auth indisponível continua 204 e revoga localmente', async () => {
    agora += 91000;
    const r = await sair().expect(204);
    validarContrato('ID08', r);
    expect(renovar).toHaveBeenCalledTimes(1);
    expect([...repositorio.sessoes.values()][0]!.revogadaEm).not.toBeNull();
    expect(ocorrencias.registrar).toHaveBeenCalledWith(
      'REVOGACAO_AUTH_FALHOU',
      undefined,
    );
    expect((await contexto().expect(200)).body.usuario).toBeNull();
  });

  it('saída prevalece sobre renovação pendente e revoga o token recebido depois', async () => {
    agora += 31000;
    let iniciou!: () => void;
    let liberar!: () => void;
    let revogouLocal!: () => void;
    const iniciouRenovacao = new Promise<void>((resolve) => {
      iniciou = resolve;
    });
    const aguardarRenovacao = new Promise<void>((resolve) => {
      liberar = resolve;
    });
    const saiuLocalmente = new Promise<void>((resolve) => {
      revogouLocal = resolve;
    });
    const original = repositorio.revogarSessao.bind(repositorio);
    jest
      .spyOn(repositorio, 'revogarSessao')
      .mockImplementation(async (...args) => {
        const resultado = await original(...args);
        revogouLocal();
        return resultado;
      });
    renovar.mockImplementation(async () => {
      iniciou();
      await aguardarRenovacao;
      return {
        tipo: 'sucesso',
        authId,
        tokens: {
          accessToken: 'acesso-tardio-ficticio',
          refreshToken: 'refresh-tardio-ficticio',
          expiraEm: agora + 60000,
        },
      };
    });
    const prazo = setTimeout(liberar, 1000);
    try {
      const consulta = contexto().then((r) => r);
      await iniciouRenovacao;
      const saida = sair().then((r) => r);
      await saiuLocalmente;
      liberar();
      expect((await saida).status).toBe(204);
      await consulta;
      expect(renovar).toHaveBeenCalledTimes(1);
      expect(revogar).toHaveBeenCalledWith('acesso-tardio-ficticio');
      expect([...repositorio.sessoes.values()][0]!.revogadaEm).not.toBeNull();
      expect((await contexto().expect(200)).body.usuario).toBeNull();
    } finally {
      clearTimeout(prazo);
      liberar();
    }
  });
});
