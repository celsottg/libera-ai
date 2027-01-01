import { AcessosPedido } from './acessos';

test('arquivo só é lido após autorizar e registrar acesso e exige tamanho correto', async () => {
  const ordem: string[] = [];
  const servico = new AcessosPedido(
    {
      revelar: jest.fn(),
      async autorizarArquivo() {
        ordem.push('registrar');
        return {
          objeto: 'envios/opaco',
          tipoMime: 'image/jpeg',
          tamanhoBytes: 3,
        };
      },
    },
    {
      async ler() {
        ordem.push('ler');
        return Uint8Array.of(255);
      },
    },
    () => 0,
  );
  await expect(
    servico.abrir({ id: '1', perfil: 'CLIENTE' }, '42', '15'),
  ).rejects.toThrow();
  expect(ordem).toEqual(['registrar', 'ler']);
});

test('falha ao registrar bloqueia a leitura no Storage', async () => {
  const ler = jest.fn();
  const servico = new AcessosPedido(
    {
      revelar: jest.fn(),
      async autorizarArquivo() {
        throw new Error('registro falhou');
      },
    },
    { ler },
    () => 0,
  );
  await expect(
    servico.abrir({ id: '1', perfil: 'CLIENTE' }, '42', '15'),
  ).rejects.toThrow();
  expect(ler).not.toHaveBeenCalled();
});
