import { AuthGoTrue } from './auth-gotrue';

test('só invalid_credentials em 400 recusa definitivamente um login', async () => {
  const cliente = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(
      Response.json({ error_code: 'invalid_credentials' }, { status: 400 }),
    )
    .mockResolvedValueOnce(
      Response.json({ error_code: 'user_banned' }, { status: 400 }),
    )
    .mockResolvedValueOnce(
      Response.json({ error_code: 'invalid_credentials' }, { status: 408 }),
    );
  const auth = new AuthGoTrue(
    'http://auth.example.test',
    'chave-ficticia',
    cliente,
  );
  const entrada = { email: 'pessoa@example.test', senha: 'senha fictícia' };
  await expect(auth.autenticarNoProvedor(entrada)).resolves.toMatchObject({
    tipo: 'recusa',
  });
  await expect(auth.autenticarNoProvedor(entrada)).resolves.toMatchObject({
    tipo: 'incerto',
  });
  await expect(auth.autenticarNoProvedor(entrada)).resolves.toMatchObject({
    tipo: 'incerto',
  });
  expect(cliente).toHaveBeenCalledTimes(3);
});

const cadastroRef = '5a9aeb8a-d71b-40eb-852a-7dae6448180a';
const email = 'pessoa@example.test';
const id = 'e239a570-5b38-4306-8297-b4799edfb195';
const conta = { id, email, app_metadata: { cadastro_ref: cadastroRef } };
const paginaCheia = Array.from({ length: 100 }, (_, indice) => ({
  id: `3b5c3e2a-c814-49bf-ac2d-${String(indice).padStart(12, '0')}`,
  email: `outro-${indice}@example.test`,
}));

test('reconciliação pagina sem pôr e-mail na URL e exige marca única', async () => {
  const cliente = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(Response.json({ users: paginaCheia }))
    .mockResolvedValueOnce(Response.json({ users: [conta] }));
  const auth = new AuthGoTrue(
    'http://auth.example.test',
    'chave-ficticia',
    cliente,
  );
  await expect(
    auth.conferirVinculoExterno({ cadastroRef, email }),
  ).resolves.toEqual({ tipo: 'sucesso', authId: id, cadastroRef });
  expect(cliente).toHaveBeenCalledTimes(2);
  for (const [url] of cliente.mock.calls) {
    expect(String(url)).not.toContain(email);
    expect(String(url)).not.toContain(cadastroRef);
  }
});

describe('reconciliação da marca no Auth', () => {
  test('uma falha na segunda página torna a reconciliação incerta', async () => {
    const solicitar = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(Response.json({ users: paginaCheia }))
      .mockResolvedValueOnce(Response.json({}, { status: 503 }));
    const auth = new AuthGoTrue(
      'http://auth.example.test',
      'chave-ficticia',
      solicitar,
    );

    await expect(
      auth.conferirVinculoExterno({ cadastroRef, email }),
    ).resolves.toEqual({ tipo: 'incerto' });
    expect(solicitar).toHaveBeenCalledTimes(2);
    expect(
      new URL(String(solicitar.mock.calls[1]?.[0])).searchParams.get('page'),
    ).toBe('2');
  });

  test.each([
    { cenario: 'lista vazia', usuarios: [], tipo: 'ausente' },
    {
      cenario: 'mesmo e-mail sem marca',
      usuarios: [{ id, email }],
      tipo: 'divergente',
    },
    {
      cenario: 'marca em duas contas',
      usuarios: [
        conta,
        { ...conta, id: '512efb89-aba7-4b6b-96cd-a2baaf095082' },
      ],
      tipo: 'divergente',
    },
    {
      cenario: 'marca com outro e-mail',
      usuarios: [{ ...conta, email: 'outra-pessoa@example.test' }],
      tipo: 'divergente',
    },
  ])('classifica $cenario como $tipo', async ({ usuarios, tipo }) => {
    const solicitar = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(Response.json({ users: usuarios }));
    const auth = new AuthGoTrue(
      'http://auth.example.test',
      'chave-ficticia',
      solicitar,
    );

    await expect(
      auth.conferirVinculoExterno({ cadastroRef, email }),
    ).resolves.toEqual({ tipo });
    expect(solicitar).toHaveBeenCalledTimes(1);
  });
});

describe('classificação da criação de identidade', () => {
  const entrada = { email, cadastroRef, senha: 'Senha inicial fictícia' };

  test.each([
    [408, 'request_timeout', 'incerto'],
    [500, 'unexpected_failure', 'incerto'],
    [401, 'bad_jwt', 'recusa'],
    [422, 'email_exists', 'ocupado'],
  ])('classifica HTTP %i %s como %s', async (status, codigo, tipo) => {
    const solicitar = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(Response.json({ error_code: codigo }, { status }));
    const auth = new AuthGoTrue(
      'http://auth.example.test',
      'chave-ficticia',
      solicitar,
    );

    await expect(auth.criarIdentidade(entrada)).resolves.toMatchObject({
      tipo,
    });
  });

  test.each([
    ['sem marca', { id, email }],
    [
      'com outra marca',
      {
        ...conta,
        app_metadata: { cadastro_ref: '512efb89-aba7-4b6b-96cd-a2baaf095082' },
      },
    ],
  ])('trata HTTP 200 %s como criação incerta', async (_cenario, corpo) => {
    const solicitar = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(Response.json(corpo, { status: 200 }));
    const auth = new AuthGoTrue(
      'http://auth.example.test',
      'chave-ficticia',
      solicitar,
    );

    await expect(auth.criarIdentidade(entrada)).resolves.toMatchObject({
      tipo: 'incerto',
    });
  });
});

test('revogação de sessão já ausente no Auth é idempotente', async () => {
  const cliente = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(
      Response.json({ error_code: 'session_not_found' }, { status: 403 }),
    )
    .mockResolvedValueOnce(
      Response.json({ error_code: 'bad_jwt' }, { status: 403 }),
    );
  const auth = new AuthGoTrue(
    'http://auth.example.test',
    'chave-ficticia',
    cliente,
  );
  await expect(
    auth.revogarNoProvedor('acesso-ficticio'),
  ).resolves.toMatchObject({ tipo: 'sucesso' });
  await expect(
    auth.revogarNoProvedor('acesso-ficticio'),
  ).resolves.toMatchObject({ tipo: 'incerto' });
});

describe('decisão 7 · classificação de renovação', () => {
  test.each([
    [400, 'refresh_token_not_found'],
    [400, 'refresh_token_already_used'],
    [400, 'session_not_found'],
    [400, 'session_expired'],
    [400, 'user_banned'],
  ])(
    'recusa a renovação de sessão inválida em %i %s',
    async (status, codigo) => {
      const solicitar = jest
        .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
        .mockResolvedValue(Response.json({ error_code: codigo }, { status }));
      const auth = new AuthGoTrue(
        'http://auth.example.test',
        'chave-ficticia',
        solicitar,
      );
      await expect(
        auth.renovarNoProvedor('renovacao-ficticia'),
      ).resolves.toMatchObject({ tipo: 'recusa' });
    },
  );

  test.each([
    [429, 'over_request_rate_limit', 'over_request_rate_limit'],
    [429, 'session_expired', 'session_expired'],
    [408, 'session_expired', 'session_expired'],
    [503, 'session_expired', 'session_expired'],
    [403, 'erro_ficticio_desconhecido', 'resposta_inesperada'],
    [403, 'bad_jwt', 'bad_jwt'],
  ])('preserva a sessão em %i %s', async (status, codigo, codigoAuth) => {
    const solicitar = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValue(Response.json({ error_code: codigo }, { status }));
    const auth = new AuthGoTrue(
      'http://auth.example.test',
      'chave-ficticia',
      solicitar,
    );
    await expect(auth.renovarNoProvedor('renovacao-ficticia')).resolves.toEqual(
      { tipo: 'incerto', codigoAuth },
    );
  });

  test('preserva a sessão quando o Auth não responde', async () => {
    const solicitar = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockRejectedValue(new TypeError('falha de rede fictícia'));
    const auth = new AuthGoTrue(
      'http://auth.example.test',
      'chave-ficticia',
      solicitar,
    );
    await expect(auth.renovarNoProvedor('renovacao-ficticia')).resolves.toEqual(
      {
        tipo: 'incerto',
        codigoAuth: 'sem_resposta',
      },
    );
  });
});

describe('decisão 15 · classificação da troca de senha', () => {
  const id = 'e239a570-5b38-4306-8297-b4799edfb195';

  test.each([
    [400, 'validation_failed', 'recusa', 'validation_failed'],
    [429, 'over_request_rate_limit', 'recusa', 'over_request_rate_limit'],
    [408, undefined, 'incerto', 'request_timeout'],
    [503, 'unexpected_failure', 'incerto', 'unexpected_failure'],
  ])(
    'classifica HTTP %i corretamente',
    async (status, codigo, tipo, codigoAuth) => {
      const solicitar = jest
        .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
        .mockResolvedValue(Response.json({ error_code: codigo }, { status }));
      const auth = new AuthGoTrue(
        'http://auth.example.test',
        'chave-ficticia',
        solicitar,
      );
      await expect(
        auth.alterarSenhaNoProvedor(id, 'Senha fictícia nova'),
      ).resolves.toEqual({ tipo, codigoAuth });
    },
  );

  test('só confirma a troca se a resposta bem-sucedida identificar a conta pedida', async () => {
    const solicitar = jest
      .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
      .mockResolvedValueOnce(
        Response.json({ id: '8174bb45-6226-4fa7-959a-ca11a992e446' }),
      )
      .mockResolvedValueOnce(Response.json({ id }));
    const auth = new AuthGoTrue(
      'http://auth.example.test',
      'chave-ficticia',
      solicitar,
    );
    await expect(
      auth.alterarSenhaNoProvedor(id, 'Senha fictícia nova'),
    ).resolves.toMatchObject({ tipo: 'incerto' });
    await expect(
      auth.alterarSenhaNoProvedor(id, 'Senha fictícia nova'),
    ).resolves.toEqual({ tipo: 'sucesso' });
  });
});
