import { RecuperacaoIdentidade } from './recuperacao';
import type {
  Auth,
  HashResposta,
  RepositorioIdentidade,
  SegredosIdentidade,
} from './portas';
import type { Autorizacao, Conta, Tentativa } from '../domain/modelo';

function dependencias() {
  let agora = 0;
  const tentativas = new Map<string, Tentativa>();
  const autorizacoes = new Map<string, Autorizacao>();
  const conta: Conta = {
    id: 1n,
    nome: 'Pessoa Fictícia',
    cpf: '01234567890',
    emailNormalizado: 'conta@example.test',
    authId: '1b15bf43-aa09-478c-a26e-68156784b3a0',
    perfil: 'CLIENTE',
    situacao: 'ATIVA',
    cadastroRef: 'a8456cd6-2a89-4a53-9f5c-263a848bb3ba',
    criadoEm: 0,
    perguntaCodigo: 'FILME_FAVORITO',
    respostaHash: 'hash-ficticio',
  };
  const repositorio: Pick<
    RepositorioIdentidade,
    | 'buscarContaPorEmail'
    | 'buscarContaPorId'
    | 'emitirAutorizacao'
    | 'consumirAutorizacaoERevogarAcessos'
  > = {
    buscarContaPorEmail: async (email) =>
      email === conta.emailNormalizado ? conta : null,
    buscarContaPorId: async (id) => (id === conta.id ? conta : null),
    emitirAutorizacao: jest.fn(async (a: Autorizacao) => {
      if (autorizacoes.has(a.tentativaId)) return false;
      autorizacoes.set(a.tentativaId, a);
      return true;
    }),
    consumirAutorizacaoERevogarAcessos: jest.fn(async (entrada) => {
      const a = autorizacoes.get(entrada.tentativaId);
      if (
        !a ||
        a.expiraEm <= entrada.agora ||
        entrada.tokenHash !== a.tokenHash
      )
        return null;
      autorizacoes.delete(a.tentativaId);
      return conta.authId;
    }),
  };
  const respostas: Pick<HashResposta, 'verificar'> = {
    verificar: jest.fn(
      async (resposta, hash) =>
        resposta === 'meu filme' && hash === conta.respostaHash,
    ),
  };
  const auth: Pick<Auth, 'alterarSenhaNoProvedor'> = {
    alterarSenhaNoProvedor: jest.fn(async () => ({ tipo: 'sucesso' as const })),
  };
  const segredos: Pick<
    SegredosIdentidade,
    | 'uuid'
    | 'token'
    | 'hashToken'
    | 'chaveLimite'
    | 'perguntaFicticia'
    | 'emitirDesafio'
    | 'validarDesafio'
  > = {
    uuid: () => String(tentativas.size + 1),
    token: () => 'autorizacao-teste',
    hashToken: (v) => 'hash:' + v,
    chaveLimite: (v) => 'chave:' + v,
    perguntaFicticia: () => 'FILME_FAVORITO',
    emitirDesafio: (t) => {
      tentativas.set(t.id, t);
      return t.id;
    },
    validarDesafio: (r) => tentativas.get(r) ?? null,
  };
  const registrar = jest.fn();
  const recuperacao = new RecuperacaoIdentidade(
    repositorio,
    auth,
    respostas,
    segredos,
    { agora: () => agora },
    { porConta: async (_chave, agir) => agir() },
    { reservarRecuperacao: () => ({ devolver: jest.fn() }) },
    { registrar },
  );
  return {
    recuperacao,
    repositorio,
    respostas,
    auth,
    registrar,
    avancarPara: (instante: number) => {
      agora = instante;
    },
  };
}

test('não emite autorização para e-mail desconhecido e verifica uma resposta fictícia', async () => {
  const { recuperacao, repositorio, respostas } = dependencias();
  const real = await recuperacao.iniciar({ email: 'conta@example.test' });
  const ficticia = await recuperacao.iniciar({
    email: 'desconhecido@example.test',
  });
  expect(Object.keys(ficticia)).toEqual(Object.keys(real));
  expect(ficticia.pergunta).toBe(real.pergunta);
  await expect(
    recuperacao.validarResposta(
      { tentativa: ficticia.tentativa, resposta: 'meu filme' },
      'origem',
    ),
  ).rejects.toMatchObject({ codigo: 'TENTATIVA_INVALIDA' });
  expect(respostas.verificar).toHaveBeenCalledWith('meu filme', null);
  expect(repositorio.emitirAutorizacao).not.toHaveBeenCalled();
});

test.each([
  [299_000, true],
  [300_000, false],
])(
  'usa a validade da autorização, incluindo quando a tentativa original já venceu (%i ms)',
  async (atraso, aceita) => {
    const { recuperacao, auth, avancarPara } = dependencias();
    const { tentativa } = await recuperacao.iniciar({
      email: 'conta@example.test',
    });
    avancarPara(240_000);
    const { autorizacao } = await recuperacao.validarResposta(
      { tentativa, resposta: 'meu filme' },
      'origem',
    );
    avancarPara(240_000 + atraso);
    const senha = 'Outra senha de teste longa';
    const troca = recuperacao.redefinir({
      tentativa,
      autorizacao,
      novaSenha: senha,
      confirmacaoSenha: senha,
    });
    if (aceita) {
      await troca;
      expect(auth.alterarSenhaNoProvedor).toHaveBeenCalledTimes(1);
    } else {
      await expect(troca).rejects.toMatchObject({
        codigo: 'AUTORIZACAO_INVALIDA',
      });
      expect(auth.alterarSenhaNoProvedor).not.toHaveBeenCalled();
    }
  },
);

test.each([
  {
    desfecho: { tipo: 'incerto', codigoAuth: 'request_timeout' },
    codigo: 'REDEFINICAO_INCERTA',
    ocorrencia: 'REDEFINICAO_INCERTA',
  },
  {
    desfecho: { tipo: 'recusa', codigoAuth: 'validation_failed' },
    codigo: 'SERVICO_INDISPONIVEL',
    ocorrencia: 'REDEFINICAO_AUTH_RECUSADA',
  },
] as const)(
  'redefinição com $desfecho.tipo no Auth falha, limpa a sessão e mantém a autorização consumida',
  async ({ desfecho, codigo, ocorrencia }) => {
    const { recuperacao, repositorio, auth, registrar } = dependencias();
    const { tentativa } = await recuperacao.iniciar({
      email: 'conta@example.test',
    });
    const { autorizacao } = await recuperacao.validarResposta(
      { tentativa, resposta: 'meu filme' },
      'origem',
    );
    jest
      .mocked(auth.alterarSenhaNoProvedor)
      .mockImplementationOnce(async () => {
        expect(
          repositorio.consumirAutorizacaoERevogarAcessos,
        ).toHaveBeenCalledTimes(1);
        return desfecho;
      });
    const entrada = {
      tentativa,
      autorizacao,
      novaSenha: 'Outra senha de teste longa',
      confirmacaoSenha: 'Outra senha de teste longa',
    };

    await expect(recuperacao.redefinir(entrada)).rejects.toMatchObject({
      codigo,
      opcoes: { limparSessao: true },
    });
    expect(registrar).toHaveBeenCalledWith(ocorrencia, desfecho.codigoAuth);
    await expect(recuperacao.redefinir(entrada)).rejects.toMatchObject({
      codigo: 'AUTORIZACAO_INVALIDA',
    });
    expect(auth.alterarSenhaNoProvedor).toHaveBeenCalledTimes(1);
  },
);
