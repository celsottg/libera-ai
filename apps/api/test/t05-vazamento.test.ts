import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { criarAplicacao } from '../src/app';
import { RepositorioMemoria } from '../src/modules/identidade/application/repositorio-memoria.test-helper';
import { validarContrato } from './suporte/contrato';

const origem = 'http://localhost:3000';

describe('T05: respostas e saída do processo não vazam segredos', () => {
  it('cobre sucesso e falhas em cadastro, login, saída e recuperação', async () => {
    const senha = 'Senha ficticia reservada 1888!';
    const resposta = 'Resposta ficticia reservada 1889!';
    const email = 'vazamento-fixture@example.test';
    const cpf = '52998224725';
    const authId = '00000000-0000-4000-8000-0000000000c1';
    const acesso = 'token-acesso-ficticio-reservado-1890';
    const renovacao = 'token-refresh-ficticio-reservado-1891';
    const repo = new RepositorioMemoria();
    const mensagens: string[] = [];
    const spies = (['log', 'warn', 'error'] as const).map((metodo) =>
      jest.spyOn(console, metodo).mockImplementation((...args: unknown[]) => {
        mensagens.push(args.map(String).join(' '));
      }),
    );
    let app: INestApplication | undefined;
    try {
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
            criarIdentidade: async ({
              cadastroRef,
            }: {
              cadastroRef: string;
            }) => ({ tipo: 'sucesso', authId, cadastroRef }),
            autenticarNoProvedor: async () => ({
              tipo: 'sucesso',
              authId,
              tokens: {
                accessToken: acesso,
                refreshToken: renovacao,
                expiraEm: Date.now() + 3600000,
              },
            }),
            revogarNoProvedor: async () => ({ tipo: 'incerto' }),
            alterarSenhaNoProvedor: async () => ({ tipo: 'sucesso' }),
          },
        },
      } as Parameters<typeof criarAplicacao>[0]);
      const respostas: string[] = [];
      const sensiveis = [senha, resposta, email, cpf, acesso, renovacao];
      function registrar(r: request.Response) {
        const corpo = { ...r.body };
        for (const chave of ['csrfToken', 'tentativa', 'autorizacao']) {
          if (typeof corpo[chave] === 'string') sensiveis.push(corpo[chave]);
          delete corpo[chave];
        }
        respostas.push(JSON.stringify(corpo));
        for (const cookie of (r.headers['set-cookie'] ?? []) as string[]) {
          const valor = cookie.split(';')[0]?.split('=')[1];
          if (valor && valor.length > 12) sensiveis.push(valor);
        }
        return r;
      }
      let ctx = registrar(
        await request(app.getHttpServer()).get('/api/v1/contexto').expect(200),
      );
      let cookie = ctx.headers['set-cookie'] as unknown as string[];
      let csrf = ctx.body.csrfToken as string;
      const post = (rota: string, corpo: object) =>
        request(app!.getHttpServer())
          .post(`/api/v1/${rota}`)
          .set('Origin', origem)
          .set('Cookie', cookie)
          .set('X-CSRF-Token', csrf)
          .send(corpo);
      const cadastro = {
        nome: 'Pessoa fictícia',
        cpf,
        email,
        senha,
        pergunta: 'PRIMEIRO_ANIMAL',
        resposta,
      };
      validarContrato(
        'ID01',
        registrar(await post('clientes', cadastro).expect(201)),
      );
      const conta = [...repo.contas.values()][0]!;
      sensiveis.push(conta.respostaHash!, conta.cadastroRef);
      validarContrato(
        'ID01',
        registrar(await post('clientes', cadastro).expect(409)),
      );
      const login = registrar(
        await post('sessao', { email, senha }).expect(200),
      );
      cookie = (login.headers['set-cookie'] as unknown as string[]).filter(
        (c) => c.startsWith('sessao='),
      );
      csrf = login.body.csrfToken;
      registrar(
        await request(app.getHttpServer())
          .delete('/api/v1/sessao')
          .set('Origin', origem)
          .set('Cookie', cookie)
          .set('X-CSRF-Token', csrf)
          .expect(204),
      );
      ctx = registrar(
        await request(app.getHttpServer()).get('/api/v1/contexto').expect(200),
      );
      cookie = ctx.headers['set-cookie'] as unknown as string[];
      csrf = ctx.body.csrfToken;
      const desafio = registrar(
        await post('recuperacao/tentativas', { email }).expect(200),
      );
      const tentativa = desafio.body.tentativa as string;
      registrar(
        await post('recuperacao/validacoes', {
          tentativa,
          resposta: 'resposta incorreta',
        }).expect(422),
      );
      const validacao = registrar(
        await post('recuperacao/validacoes', { tentativa, resposta }).expect(
          200,
        ),
      );
      const autorizacao = validacao.body.autorizacao as string;
      registrar(
        await post('recuperacao/redefinicoes', {
          tentativa,
          autorizacao,
          novaSenha: senha,
          confirmacaoSenha: senha,
        }).expect(204),
      );
      for (const valor of sensiveis) {
        expect(mensagens.join('\n').includes(valor)).toBe(false);
        for (const corpo of respostas)
          expect(corpo.includes(valor)).toBe(false);
      }
      expect(
        mensagens.some((linha) => linha.includes('REVOGACAO_AUTH_FALHOU')),
      ).toBe(true);
    } finally {
      await app?.close();
      spies.forEach((spy) => spy.mockRestore());
    }
  });
});
