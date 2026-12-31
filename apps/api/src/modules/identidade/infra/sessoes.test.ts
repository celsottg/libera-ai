import { SessoesIdentidade } from '../application/sessoes';
import { ControleTentativas } from '../application/limites';
import type { Auth, SessaoAuth } from '../application/portas';
import type { Conta } from '../domain/modelo';
import { RepositorioMemoria } from '../application/repositorio-memoria.test-helper';
import { LimitadorEmMemoria } from '../../../infra/limitador-memoria';
import { CoordenacaoMemoria } from './coordenacao';
import { Segredos } from './segredos';

const conta: Conta = {
  id: 1n,
  authId: '44a144fb-48f1-445c-864e-ae3216fa7fc7',
  nome: 'Pessoa Fictícia',
  cpf: '01234567890',
  emailNormalizado: 'pessoa@example.test',
  perfil: 'CLIENTE',
  situacao: 'ATIVA',
  cadastroRef: '89063c05-6b32-4ae3-b58e-a8d2e1c3c430',
  criadoEm: 0,
  perguntaCodigo: null,
  respostaHash: null,
};

function sessaoInicial(
  accessToken = 'acesso-inicial',
  expiraEm = 120_000,
): SessaoAuth {
  return {
    tipo: 'sucesso',
    authId: conta.authId!,
    tokens: { accessToken, refreshToken: 'renovacao-ficticia', expiraEm },
  };
}

function montar() {
  let agora = 0;
  const relogio = { agora: () => agora };
  const segredos = new Segredos('chave-segura-ficticia-somente-para-testes');
  const repo = new RepositorioMemoria([conta]);
  const auth = {
    autenticarNoProvedor: jest
      .fn<
        ReturnType<Auth['autenticarNoProvedor']>,
        Parameters<Auth['autenticarNoProvedor']>
      >()
      .mockResolvedValue(sessaoInicial()),
    renovarNoProvedor: jest
      .fn<
        ReturnType<Auth['renovarNoProvedor']>,
        Parameters<Auth['renovarNoProvedor']>
      >()
      .mockResolvedValue(sessaoInicial('acesso-novo', 240_000)),
    revogarNoProvedor: jest
      .fn<
        ReturnType<Auth['revogarNoProvedor']>,
        Parameters<Auth['revogarNoProvedor']>
      >()
      .mockResolvedValue({ tipo: 'sucesso' }),
  };
  const ocorrencias = { registrar: jest.fn() };
  const sessoes = new SessoesIdentidade(
    repo,
    auth,
    segredos,
    relogio,
    new CoordenacaoMemoria(),
    new ControleTentativas(new LimitadorEmMemoria(relogio), (chave) =>
      segredos.chaveLimite(chave),
    ),
    ocorrencias,
  );
  const login = () =>
    sessoes.entrar(
      { email: conta.emailNormalizado, senha: 'ficticia' },
      'origem',
    );
  return {
    repo,
    auth,
    ocorrencias,
    segredos,
    sessoes,
    login,
    avancar: (v: number) => {
      agora = v;
    },
  };
}

test('falha de banco no login devolve 503 e revoga o acesso recém-criado', async () => {
  const { repo, auth, login } = montar();
  jest
    .spyOn(repo, 'criarSessao')
    .mockRejectedValueOnce(new Error('falha fictícia de banco'));
  await expect(login()).rejects.toMatchObject({
    codigo: 'SERVICO_INDISPONIVEL',
  });
  expect(auth.revogarNoProvedor).toHaveBeenCalledWith('acesso-inicial');
});

test('renovação compartilhada não volta a ativar sessão encerrada em paralelo', async () => {
  const { auth, sessoes, login, avancar } = montar();
  let iniciar!: () => void;
  let responder!: (sessao: SessaoAuth) => void;
  const iniciada = new Promise<void>((r) => {
    iniciar = r;
  });
  auth.renovarNoProvedor.mockImplementationOnce(() => {
    iniciar();
    return new Promise((r) => {
      responder = r;
    });
  });
  const { cookie } = await login();
  avancar(120_000);
  const primeira = sessoes.identificar(cookie, true);
  const segunda = sessoes.identificar(cookie, true);
  await iniciada;
  const contexto = await sessoes.identificar(cookie, false);
  const revogada = new Promise<void>((feito) => {
    void sessoes.encerrar(contexto, feito);
  });
  await revogada;
  responder(sessaoInicial('acesso-novo', 240_000));
  expect(await primeira).toBeNull();
  expect(await segunda).toBeNull();
  expect(await sessoes.identificar(cookie, false)).toBeNull();
  expect(auth.renovarNoProvedor).toHaveBeenCalledTimes(1);
  expect(auth.revogarNoProvedor).toHaveBeenCalledWith('acesso-novo');
});

test('indisponibilidade ao renovar tolera o acesso ainda vigente', async () => {
  const { auth, sessoes, login, avancar } = montar();
  auth.renovarNoProvedor.mockResolvedValue({ tipo: 'incerto' });
  const { cookie } = await login();
  avancar(119_999);
  await expect(sessoes.identificar(cookie, true)).resolves.toMatchObject({
    usuario: { perfil: 'CLIENTE' },
  });
  avancar(120_000);
  await expect(sessoes.identificar(cookie, true)).rejects.toMatchObject({
    codigo: 'SERVICO_INDISPONIVEL',
  });
  await expect(sessoes.identificar(cookie, false)).resolves.not.toBeNull();
});

test('login para conta desconhecida preserva a falha do provedor e descarta acesso sem vínculo', async () => {
  const { auth, sessoes } = montar();
  const entrada = { email: 'desconhecida@example.test', senha: 'ficticia' };
  auth.autenticarNoProvedor.mockResolvedValueOnce({ tipo: 'incerto' });
  await expect(sessoes.entrar(entrada, 'origem')).rejects.toMatchObject({
    codigo: 'SERVICO_INDISPONIVEL',
  });
  await expect(sessoes.entrar(entrada, 'origem')).rejects.toMatchObject({
    codigo: 'CREDENCIAIS_INVALIDAS',
  });
  expect(auth.revogarNoProvedor).toHaveBeenCalledWith('acesso-inicial');
});

test('saída não repete uma renovação pendente que falhou com acesso vencido', async () => {
  const { auth, sessoes, login, avancar } = montar();
  let iniciar!: () => void;
  let responder!: (sessao: SessaoAuth) => void;
  const iniciada = new Promise<void>((r) => {
    iniciar = r;
  });
  auth.renovarNoProvedor.mockImplementationOnce(() => {
    iniciar();
    return new Promise((r) => {
      responder = r;
    });
  });
  const { cookie } = await login();
  avancar(120_000);
  const contexto = await sessoes.identificar(cookie, false);
  const renovacao = expect(
    sessoes.identificar(cookie, true),
  ).rejects.toMatchObject({ codigo: 'SERVICO_INDISPONIVEL' });
  await iniciada;
  const saida = sessoes.encerrar(contexto, () =>
    responder({ tipo: 'incerto' }),
  );
  await saida;
  await renovacao;
  expect(auth.renovarNoProvedor).toHaveBeenCalledTimes(1);
});

test('a saída compartilha uma renovação que começou enquanto o banco gravava a revogação', async () => {
  const { auth, sessoes, repo, login, avancar } = montar();
  const { cookie } = await login();
  avancar(120_000);
  const contexto = await sessoes.identificar(cookie, false);
  let iniciar!: () => void;
  let responder!: (sessao: SessaoAuth) => void;
  let renovacao!: Promise<unknown>;
  const iniciada = new Promise<void>((r) => {
    iniciar = r;
  });
  auth.renovarNoProvedor.mockImplementationOnce(() => {
    iniciar();
    return new Promise((r) => {
      responder = r;
    });
  });
  const revogar = repo.revogarSessao.bind(repo);
  jest.spyOn(repo, 'revogarSessao').mockImplementationOnce(async (...args) => {
    renovacao = sessoes.identificar(cookie, true);
    await iniciada;
    return revogar(...args);
  });
  await sessoes.encerrar(contexto, () =>
    responder(sessaoInicial('acesso-renovado', 240_000)),
  );
  expect(await renovacao).toBeNull();
  expect(auth.renovarNoProvedor).toHaveBeenCalledTimes(1);
  expect(auth.revogarNoProvedor).toHaveBeenCalledTimes(1);
});

test('a recusa definitiva revoga a sessão mesmo quando o acesso anterior ainda está válido', async () => {
  const { auth, repo, sessoes, login, avancar } = montar();
  const { cookie } = await login();
  avancar(61_000);
  auth.renovarNoProvedor.mockResolvedValueOnce({ tipo: 'recusa' });

  await expect(sessoes.identificar(cookie, true)).resolves.toBeNull();
  expect([...repo.sessoes.values()][0]?.revogadaEm).toBe(61_000);
  await expect(sessoes.identificar(cookie, false)).resolves.toBeNull();
});

test('uma renovação vinculada a outra conta revoga a sessão local e o novo acesso no Auth', async () => {
  const { auth, repo, sessoes, login, avancar } = montar();
  const { cookie } = await login();
  avancar(120_000);
  auth.renovarNoProvedor.mockResolvedValueOnce({
    tipo: 'sucesso',
    authId: '2f40f9e6-d487-453d-b3bc-b8295de4fd1d',
    tokens: {
      accessToken: 'acesso-de-outro-vinculo',
      refreshToken: 'renovacao-de-outro-vinculo',
      expiraEm: 240_000,
    },
  });

  await expect(sessoes.identificar(cookie, true)).resolves.toBeNull();
  expect([...repo.sessoes.values()][0]?.revogadaEm).toBe(120_000);
  expect(auth.revogarNoProvedor).toHaveBeenCalledWith(
    'acesso-de-outro-vinculo',
  );
});

test('relê e preserva a sessão se a recusa chegar após outra renovação gravar novos tokens', async () => {
  const { auth, repo, segredos, sessoes, login, avancar } = montar();
  const { cookie } = await login();
  const hash = segredos.hashToken(cookie);
  const anterior = repo.sessoes.get(hash)!;
  const tokensNovos = segredos.cifrarTokens(
    {
      accessToken: 'acesso-mais-recente',
      refreshToken: 'renovacao-mais-recente',
      expiraEm: 240_000,
    },
    hash,
  );
  avancar(120_000);
  auth.renovarNoProvedor.mockImplementationOnce(async () => {
    expect(
      await repo.substituirTokensSeAtiva(
        hash,
        anterior.tokensCifrados,
        tokensNovos,
        120_000,
        anterior.expiraEm,
      ),
    ).toBe(true);
    return { tipo: 'recusa' };
  });

  await expect(sessoes.identificar(cookie, true)).resolves.toMatchObject({
    identificadorHash: hash,
    ator: { id: conta.id },
  });
  expect(repo.sessoes.get(hash)).toMatchObject({
    tokensCifrados: tokensNovos,
    revogadaEm: null,
  });
  expect(auth.renovarNoProvedor).toHaveBeenCalledTimes(1);
});
