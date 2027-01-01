import { bancoDisponivel, DefeitoDados } from './banco';

function falhaPrisma(originalCode: string) {
  return Object.assign(new Error('linha de teste com conteúdo privado'), {
    code: 'P2039',
    meta: { driverAdapterError: { cause: { originalCode } } },
  });
}

test('violação de CHECK é defeito e conserva somente o SQLSTATE para diagnóstico', async () => {
  const operacao = async () => {
    throw falhaPrisma('23514');
  };
  await expect(bancoDisponivel(operacao)).rejects.toBeInstanceOf(DefeitoDados);
  await expect(bancoDisponivel(operacao)).rejects.toMatchObject({
    code: '23514',
    message: 'Defeito nos dados do pedido.',
  });
});

test('permissão negada é indisponibilidade com diagnóstico sem dados', async () => {
  const log = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await expect(
      bancoDisponivel(async () => {
        throw falhaPrisma('42501');
      }),
    ).rejects.toMatchObject({ codigo: 'SERVICO_INDISPONIVEL' });
    expect(log).toHaveBeenCalledWith('Falha no banco de Solicitações', '42501');
  } finally {
    log.mockRestore();
  }
});

test('conexão encerrada sem SQLSTATE é indisponibilidade com diagnóstico fixo', async () => {
  const log = jest.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await expect(
      bancoDisponivel(async () => {
        throw new Error('Connection terminated unexpectedly');
      }),
    ).rejects.toMatchObject({ codigo: 'SERVICO_INDISPONIVEL' });
    expect(log).toHaveBeenCalledWith(
      'Falha no banco de Solicitações',
      'SERVICO_INDISPONIVEL',
    );
  } finally {
    log.mockRestore();
  }
});

test('TypeError sem código é defeito', async () => {
  await expect(
    bancoDisponivel(async () => {
      throw new TypeError('argumento de teste');
    }),
  ).rejects.toBeInstanceOf(DefeitoDados);
});
