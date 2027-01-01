import { EnviarArquivo } from './enviar-arquivo';

const destino = {
  destino: 'INICIAL',
  chaveEnvio: 'B7C0CAEF-2B47-4CED-82DB-42B2BE4C8080',
  categoria: 'RENDA',
};
const pdf = {
  nome: ' pasta/comprovação de renda.pdf ',
  mime: 'application/pdf',
  bytes: Uint8Array.of(37, 80, 68, 70, 45),
};

test('assina metadados e guarda o arquivo sob chave privada', async () => {
  const guardar = jest.fn();
  const emitir = jest.fn(() => 'referencia-opaca');
  const destinoPendente = jest.fn(async () => 'aberto' as const);
  const agora = jest.fn(() => 1_000);
  const envio = new EnviarArquivo(
    { destinoPendente },
    { guardar },
    { emitir },
    agora,
    1_800_000,
    () => 'envios/objeto',
    () => 'resumo',
  );
  const resposta = await envio.executar('1', destino, pdf);
  expect(resposta).toEqual({
    referencia: 'referencia-opaca',
    tipoMime: 'application/pdf',
    tamanhoBytes: 5,
    expiraEm: new Date(1_801_000).toISOString(),
  });
  expect(guardar).toHaveBeenCalledWith(
    'envios/objeto',
    'application/pdf',
    pdf.bytes,
  );
  expect(emitir).toHaveBeenCalledWith(
    expect.objectContaining({
      nomeOriginal: 'comprovação de renda.pdf',
      destino: {
        tipo: 'INICIAL',
        chaveEnvio: destino.chaveEnvio.toLowerCase(),
        categoria: 'RENDA',
      },
    }),
  );
  expect(destinoPendente).not.toHaveBeenCalled();
  expect(agora).toHaveBeenCalledTimes(1);
});

test.each([
  ['ausente', 'NAO_ENCONTRADO'],
  ['fechado', 'ESTADO_INVALIDO'],
] as const)(
  'não grava objeto com destino pendente %s',
  async (estado, codigo) => {
    const guardar = jest.fn();
    const envio = new EnviarArquivo(
      { destinoPendente: async () => estado },
      { guardar },
      { emitir: () => 'ref' },
      () => 1_000,
      1_800_000,
      () => 'envios/objeto',
      () => 'resumo',
    );
    await expect(
      envio.executar(
        '1',
        {
          destino: 'PENDENCIA',
          solicitacaoId: '1',
          pendenciaId: '2',
          itemId: '3',
        },
        pdf,
      ),
    ).rejects.toMatchObject({ codigo });
    expect(guardar).not.toHaveBeenCalled();
  },
);

test('valida o nome normalizado pelo número de pontos de código e indica a correção', async () => {
  const guardar = jest.fn();
  const envio = new EnviarArquivo(
    { destinoPendente: jest.fn() },
    { guardar },
    { emitir: () => 'ref' },
    () => 1_000,
    1_800_000,
    () => 'envios/objeto',
    () => 'resumo',
  );
  const sufixo = '.pdf';
  await expect(
    envio.executar('1', destino, {
      ...pdf,
      nome: 'a\u0301'.repeat(251) + sufixo,
    }),
  ).resolves.toMatchObject({ referencia: 'ref' });
  await expect(
    envio.executar('1', destino, { ...pdf, nome: 'á'.repeat(252) + sufixo }),
  ).rejects.toMatchObject({
    codigo: 'CAMPO_INVALIDO',
    erros: [
      expect.objectContaining({
        campo: 'arquivo',
        mensagem: 'Use um nome de arquivo com até 255 caracteres.',
      }),
    ],
  });
  expect(guardar).toHaveBeenCalledTimes(1);
});
