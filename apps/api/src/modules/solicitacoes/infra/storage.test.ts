import { StorageSupabase } from './storage';

test('interpreta ausência por NoSuchKey no endpoint de informações do objeto', async () => {
  const requisitar = jest.fn(async () =>
    Response.json({ statusCode: '404', code: 'NoSuchKey' }, { status: 400 }),
  );
  const storage = new StorageSupabase(
    'https://storage.example.test',
    'credencial-ficticia',
    requisitar,
  );
  await expect(storage.tamanho('envios/objeto')).resolves.toBeNull();
  expect(requisitar).toHaveBeenCalledWith(
    'https://storage.example.test/storage/v1/object/info/comprovantes/envios/objeto',
    expect.any(Object),
  );
});

test.each([
  'NoSuchBucket',
  'AccessDenied',
  'KeyAlreadyExists',
  'EntityTooLarge',
  'MENSAGEM_PRIVADA',
])('classifica %s como indisponibilidade com log limitado', async (code) => {
  const requisitar = jest.fn(async () =>
    Response.json({ statusCode: '404', code }, { status: 400 }),
  );
  const storage = new StorageSupabase(
    'https://storage.example.test',
    'credencial-ficticia',
    requisitar,
  );
  const log = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await expect(storage.tamanho('envios/objeto')).rejects.toMatchObject({
      codigo: 'SERVICO_INDISPONIVEL',
    });
    expect(log.mock.calls[0]).toEqual([
      'Ocorrência no Storage de comprovantes',
      code === 'MENSAGEM_PRIVADA' ? 'SERVICO_INDISPONIVEL' : code,
    ]);
  } finally {
    log.mockRestore();
  }
});

test('percorre duas páginas e devolve as chaves completas', async () => {
  const criadoEm = '2026-12-17T12:00:00.000Z';
  const pagina = (inicio: number, quantidade: number) =>
    Array.from({ length: quantidade }, (_, i) => ({
      name: 'arquivo-' + (inicio + i),
      id: String(inicio + i),
      created_at: criadoEm,
    }));
  const fetchFalso = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValueOnce(Response.json(pagina(0, 100)))
    .mockResolvedValueOnce(Response.json(pagina(100, 1)));
  const storage = new StorageSupabase(
    'https://storage.example.test',
    'ficticia',
    fetchFalso,
  );
  const objetos = [];
  for await (const objeto of storage.listar()) objetos.push(objeto);
  expect(objetos).toHaveLength(101);
  expect(objetos.map(({ objeto }) => objeto)).toEqual(
    pagina(0, 101).map(({ name }) => 'envios/' + name),
  );
  expect(
    fetchFalso.mock.calls.map(([, init]) => JSON.parse(String(init?.body))),
  ).toEqual([
    expect.objectContaining({ prefix: 'envios/', offset: 0, limit: 100 }),
    expect.objectContaining({ prefix: 'envios/', offset: 100, limit: 100 }),
  ]);
});

test('envia sem permitir sobrescrita', async () => {
  const fetchFalso = jest
    .fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>()
    .mockResolvedValue(new Response(null, { status: 200 }));
  const storage = new StorageSupabase(
    'https://storage.example.test',
    'ficticia',
    fetchFalso,
  );
  await storage.guardar('envios/arquivo', 'image/png', Uint8Array.of(137));
  expect(fetchFalso).toHaveBeenCalledWith(
    expect.stringMatching(/\/envios\/arquivo$/),
    expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ 'x-upsert': 'false' }),
    }),
  );
});
