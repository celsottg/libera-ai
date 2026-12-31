import { CadastroIdentidade } from './cadastro';
import { RepositorioMemoria } from './repositorio-memoria.test-helper';
import type { Auth, HashResposta, RepositorioCadastro } from './portas';
import type { Cadastro } from '../domain/modelo';

test('dois cadastros com o mesmo CPF só criam uma identidade no Auth', async () => {
  const reservas = new Map<string, Cadastro>();
  const repositorio: RepositorioCadastro = {
    reservarCadastro: jest.fn(async (reserva: Cadastro) => {
      if (reservas.has(reserva.cpf)) return false;
      reservas.set(reserva.cpf, reserva);
      return true;
    }),
    ativarCadastro: jest.fn(async () => true),
    liberarReserva: jest.fn(async () => true),
    buscarReserva: jest.fn(async () => null),
    listarReservasPendentes: jest.fn(async () => []),
  };
  const auth: Pick<Auth, 'criarIdentidade' | 'conferirVinculoExterno'> = {
    criarIdentidade: jest.fn(async ({ cadastroRef }) => ({
      tipo: 'sucesso' as const,
      authId: '10aee44f-de13-4071-be08-c06e403fed8b',
      cadastroRef,
    })),
    conferirVinculoExterno: jest.fn(async () => ({ tipo: 'ausente' as const })),
  };
  const resposta: HashResposta = {
    gerar: async () => 'hash-ficticio',
    verificar: async () => false,
  };
  const cadastro = new CadastroIdentidade(
    repositorio,
    auth,
    resposta,
    { uuid: () => '47230699-389b-41cd-947d-fb376ca792c8' },
    { agora: () => 0 },
    { registrar: jest.fn() },
  );
  const entrada = {
    nome: 'Pessoa Fictícia',
    cpf: '01234567890',
    senha: 'Senha de teste longa',
    pergunta: 'FILME_FAVORITO',
    resposta: 'Filme fictício',
  };
  const resultados = await Promise.allSettled([
    cadastro.cadastrarCliente({ ...entrada, email: 'primeira@example.test' }),
    cadastro.cadastrarCliente({ ...entrada, email: 'segunda@example.test' }),
  ]);
  expect(resultados[0]).toEqual({
    status: 'fulfilled',
    value: { contaAtiva: true },
  });
  expect(resultados[1]).toMatchObject({
    status: 'rejected',
    reason: { codigo: 'CADASTRO_INDISPONIVEL' },
  });
  expect(auth.criarIdentidade).toHaveBeenCalledTimes(1);
  expect(repositorio.ativarCadastro).toHaveBeenCalledTimes(1);
});

test('uma reserva antiga demais para iniciar a criação fica para reconciliação', async () => {
  const repositorio: RepositorioCadastro = {
    reservarCadastro: jest.fn(async () => true),
    ativarCadastro: jest.fn(async () => true),
    liberarReserva: jest.fn(async () => true),
    buscarReserva: jest.fn(async () => null),
    listarReservasPendentes: jest.fn(async () => []),
  };
  const criarIdentidade = jest
    .fn<
      ReturnType<Auth['criarIdentidade']>,
      Parameters<Auth['criarIdentidade']>
    >()
    .mockResolvedValue({
      tipo: 'sucesso',
      authId: '10aee44f-de13-4071-be08-c06e403fed8b',
      cadastroRef: '47230699-389b-41cd-947d-fb376ca792c8',
    });
  const relogio = {
    agora: jest.fn().mockReturnValueOnce(0).mockReturnValue(30_001),
  };
  const cadastro = new CadastroIdentidade(
    repositorio,
    {
      criarIdentidade,
      conferirVinculoExterno: async () => ({ tipo: 'ausente' }),
    },
    { gerar: async () => 'hash-ficticio' },
    { uuid: () => '47230699-389b-41cd-947d-fb376ca792c8' },
    relogio,
    { registrar: jest.fn() },
  );
  await expect(
    cadastro.provisionarAnalista({
      nome: 'Analista Fictício',
      email: 'pessoa@example.test',
      cpf: '01234567890',
      senha: 'Senha de teste longa',
    }),
  ).rejects.toMatchObject({ codigo: 'CADASTRO_EM_CONFERENCIA' });
  expect(criarIdentidade).not.toHaveBeenCalled();
  expect(repositorio.liberarReserva).not.toHaveBeenCalled();
});

test('reconcilia as reservas pendentes sem exigir referência de entrada', async () => {
  const cadastroRef = '47230699-389b-41cd-947d-fb376ca792c8';
  const repositorio = {
    listarReservasPendentes: jest.fn(async () => [cadastroRef]),
    buscarReserva: jest.fn(async () => ({
      id: 1n,
      nome: 'Pessoa Fictícia',
      cpf: '01234567890',
      emailNormalizado: 'pessoa@example.test',
      perfil: 'CLIENTE' as const,
      situacao: 'PENDENTE' as const,
      authId: null,
      cadastroRef,
      criadoEm: 0,
      perguntaCodigo: null,
      respostaHash: null,
    })),
    ativarCadastro: jest.fn(async () => true),
    reservarCadastro: jest.fn(async () => false),
    liberarReserva: jest.fn(async () => false),
  };
  const cadastro = new CadastroIdentidade(
    repositorio,
    {
      criarIdentidade: async () => ({ tipo: 'incerto' }),
      conferirVinculoExterno: async () => ({
        tipo: 'sucesso',
        authId: '10aee44f-de13-4071-be08-c06e403fed8b',
        cadastroRef,
      }),
    },
    { gerar: async () => 'hash-ficticio' },
    { uuid: () => cadastroRef },
    { agora: () => 0 },
    { registrar: jest.fn() },
  );
  expect(await cadastro.reconciliarPendentes()).toMatchObject({
    ATIVADA: 1,
    LIBERADA: 0,
    PRESERVADA: 0,
  });
  expect(repositorio.buscarReserva).toHaveBeenCalledWith(cadastroRef);
});

test('recusa administrativa libera a reserva e registra apenas o código conhecido', async () => {
  const registrar = jest.fn();
  const cadastrar = new CadastroIdentidade(
    {
      reservarCadastro: async () => true,
      ativarCadastro: async () => false,
      liberarReserva: jest.fn(async () => true),
      buscarReserva: async () => null,
      listarReservasPendentes: async () => [],
    },
    {
      criarIdentidade: async () => ({ tipo: 'recusa', codigoAuth: 'bad_jwt' }),
      conferirVinculoExterno: async () => ({ tipo: 'ausente' }),
    },
    { gerar: async () => 'hash-ficticio' },
    { uuid: () => '47230699-389b-41cd-947d-fb376ca792c8' },
    { agora: () => 0 },
    { registrar },
  );
  await expect(
    cadastrar.provisionarAnalista({
      nome: 'Analista Fictício',
      email: 'pessoa@example.test',
      cpf: '01234567890',
      senha: 'Senha de teste longa',
    }),
  ).rejects.toMatchObject({ codigo: 'SERVICO_INDISPONIVEL' });
  expect(registrar).toHaveBeenCalledWith('CADASTRO_AUTH_RECUSADO', 'bad_jwt');
});

const cadastroRef = '07ff93dd-e7a1-4ab0-ab07-27f578943670';
const authId = 'c1f92c64-782a-4e24-a653-62070b566c66';
const cliente = {
  nome: 'Pessoa Fictícia',
  cpf: '01234567890',
  email: 'exemplo@example.test',
  senha: 'Senha fictícia inicial',
  pergunta: 'FILME_FAVORITO',
  resposta: 'Filme fictício',
};

test.each([
  {
    cenario: 'resultado incerto',
    criar: async () =>
      ({ tipo: 'incerto', codigoAuth: 'request_timeout' }) as const,
    codigoAuth: 'request_timeout',
  },
  {
    cenario: 'queda na comunicação',
    criar: async () => {
      throw new Error('falha de rede fictícia');
    },
    codigoAuth: 'sem_resposta',
  },
])(
  'ID01 preserva a reserva após $cenario no Auth',
  async ({ criar, codigoAuth }) => {
    const repositorio = new RepositorioMemoria();
    const registrar = jest.fn();
    const cadastro = new CadastroIdentidade(
      repositorio,
      {
        criarIdentidade: jest.fn(criar),
        conferirVinculoExterno: async () => ({ tipo: 'incerto' }),
      },
      { gerar: async () => 'hash-ficticio' },
      { uuid: () => cadastroRef },
      { agora: () => 0 },
      { registrar },
    );

    await expect(cadastro.cadastrarCliente(cliente)).rejects.toMatchObject({
      codigo: 'CADASTRO_EM_CONFERENCIA',
    });
    expect(await repositorio.buscarReserva(cadastroRef)).toMatchObject({
      cadastroRef,
      situacao: 'PENDENTE',
      authId: null,
    });
    expect(registrar).toHaveBeenCalledWith(
      'CADASTRO_EM_CONFERENCIA',
      codigoAuth,
    );
  },
);

const quinzeMinutos = 15 * 60_000;
const id03: Array<{
  cenario: string;
  idade: number;
  vinculo: Awaited<ReturnType<Auth['conferirVinculoExterno']>>;
  esperado: 'PRESERVADA' | 'LIBERADA' | 'ATIVADA';
}> = [
  {
    cenario: 'ausência antes do limite',
    idade: quinzeMinutos - 1,
    vinculo: { tipo: 'ausente' },
    esperado: 'PRESERVADA',
  },
  {
    cenario: 'ausência no limite',
    idade: quinzeMinutos,
    vinculo: { tipo: 'ausente' },
    esperado: 'PRESERVADA',
  },
  {
    cenario: 'ausência após o limite',
    idade: quinzeMinutos + 1,
    vinculo: { tipo: 'ausente' },
    esperado: 'LIBERADA',
  },
  {
    cenario: 'marca confirmada antes do limite',
    idade: quinzeMinutos - 1,
    vinculo: { tipo: 'sucesso', authId, cadastroRef },
    esperado: 'ATIVADA',
  },
  {
    cenario: 'marca confirmada no limite',
    idade: quinzeMinutos,
    vinculo: { tipo: 'sucesso', authId, cadastroRef },
    esperado: 'ATIVADA',
  },
  {
    cenario: 'marca confirmada após o limite',
    idade: quinzeMinutos + 1,
    vinculo: { tipo: 'sucesso', authId, cadastroRef },
    esperado: 'ATIVADA',
  },
  {
    cenario: 'marca divergente após o limite',
    idade: quinzeMinutos + 1,
    vinculo: { tipo: 'divergente' },
    esperado: 'PRESERVADA',
  },
  {
    cenario: 'consulta incompleta após o limite',
    idade: quinzeMinutos + 1,
    vinculo: { tipo: 'incerto' },
    esperado: 'PRESERVADA',
  },
];

test.each(id03)(
  'ID03 decide pelo prazo e pela marca: $cenario',
  async ({ idade, vinculo, esperado }) => {
    const repositorio = new RepositorioMemoria();
    await repositorio.reservarCadastro({
      nome: cliente.nome,
      cpf: cliente.cpf,
      emailNormalizado: cliente.email,
      perfil: 'CLIENTE',
      cadastroRef,
      perguntaCodigo: 'FILME_FAVORITO',
      respostaHash: 'hash-ficticio',
      criadoEm: 123,
    });
    const conferirVinculoExterno = jest.fn(async () => vinculo);
    const cadastro = new CadastroIdentidade(
      repositorio,
      {
        criarIdentidade: async () => ({ tipo: 'incerto' }),
        conferirVinculoExterno,
      },
      { gerar: async () => 'hash-ficticio' },
      { uuid: () => cadastroRef },
      { agora: () => 123 + idade },
      { registrar: jest.fn() },
    );

    await expect(cadastro.reconciliarCadastro(cadastroRef)).resolves.toBe(
      esperado,
    );
    expect(conferirVinculoExterno).toHaveBeenCalledWith({
      email: cliente.email,
      cadastroRef,
    });
    const conta = await repositorio.buscarContaPorEmail(cliente.email);
    if (esperado === 'LIBERADA') expect(conta).toBeNull();
    if (esperado === 'PRESERVADA')
      expect(conta).toMatchObject({ situacao: 'PENDENTE', authId: null });
    if (esperado === 'ATIVADA')
      expect(conta).toMatchObject({ situacao: 'ATIVA', authId });
  },
);
