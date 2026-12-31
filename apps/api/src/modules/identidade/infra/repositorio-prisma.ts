import type { PrismaClient } from '../../../generated/prisma/client';
import type { RepositorioIdentidade } from '../application/portas';
import type {
  Autorizacao,
  Cadastro,
  CodigoPergunta,
  NovaSessao,
  Sessao,
} from '../domain/modelo';
import type { Sessao as SessaoPrisma } from '../../../generated/prisma/client';

const selecaoReserva = {
  id: true,
  authId: true,
  nome: true,
  cpf: true,
  emailNormalizado: true,
  perfil: true,
  situacao: true,
  criadoEm: true,
  cadastroRef: true,
} as const;

function sessaoDe(row: SessaoPrisma): Sessao {
  return {
    usuarioId: row.usuarioId,
    identificadorHash: row.identificadorHash,
    tokensCifrados: row.tokensCifrados,
    criadaEm: row.criadaEm.getTime(),
    expiraEm: row.expiraEm.getTime(),
    revogadaEm: row.revogadaEm?.getTime() ?? null,
  };
}

export class RepositorioPrisma implements RepositorioIdentidade {
  constructor(private readonly prisma: PrismaClient) {}

  async reservarCadastro(cadastro: Cadastro) {
    const { criadoEm, perguntaCodigo, respostaHash, ...dados } = cadastro;
    const resultado = await this.prisma.usuario.createMany({
      data: {
        ...dados,
        criadoEm: new Date(criadoEm),
        ...(perguntaCodigo === null ? {} : { perguntaCodigo, respostaHash }),
      },
      skipDuplicates: true,
    });
    return resultado.count === 1;
  }

  async ativarCadastro(cadastroRef: string, authId: string) {
    return (
      (
        await this.prisma.usuario.updateMany({
          where: { cadastroRef, situacao: 'PENDENTE', authId: null },
          data: { authId, situacao: 'ATIVA' },
        })
      ).count === 1
    );
  }

  async liberarReserva(cadastroRef: string) {
    return (
      (
        await this.prisma.usuario.deleteMany({
          where: { cadastroRef, situacao: 'PENDENTE', authId: null },
        })
      ).count === 1
    );
  }

  async buscarReserva(cadastroRef: string) {
    const conta = await this.prisma.usuario.findFirst({
      where: { cadastroRef, situacao: 'PENDENTE', authId: null },
      select: selecaoReserva,
    });
    return (
      conta && {
        ...conta,
        criadoEm: conta.criadoEm.getTime(),
        perguntaCodigo: null,
        respostaHash: null,
      }
    );
  }

  async listarReservasPendentes() {
    const reservas = await this.prisma.usuario.findMany({
      where: { situacao: 'PENDENTE', authId: null },
      select: { cadastroRef: true },
      orderBy: { cadastroRef: 'asc' },
    });
    return reservas.map(({ cadastroRef }) => cadastroRef);
  }

  async buscarContaPorEmail(emailNormalizado: string) {
    const conta = await this.prisma.usuario.findUnique({
      where: { emailNormalizado },
    });
    return conta && { ...conta, criadoEm: conta.criadoEm.getTime() };
  }

  async buscarContaPorId(id: bigint) {
    const conta = await this.prisma.usuario.findUnique({ where: { id } });
    return conta && { ...conta, criadoEm: conta.criadoEm.getTime() };
  }

  async criarSessao(sessao: NovaSessao) {
    await this.prisma.sessao.create({
      data: {
        ...sessao,
        tokensCifrados: new Uint8Array(sessao.tokensCifrados),
        criadaEm: new Date(sessao.criadaEm),
        expiraEm: new Date(sessao.expiraEm),
      },
      select: { id: true },
    });
  }

  async buscarSessaoComConta(identificadorHash: string) {
    const sessao = await this.prisma.sessao.findUnique({
      where: { identificadorHash },
      include: { usuario: true },
    });
    return (
      sessao && {
        ...sessaoDe(sessao),
        usuario: {
          ...sessao.usuario,
          criadoEm: sessao.usuario.criadoEm.getTime(),
        },
      }
    );
  }

  async substituirTokensSeAtiva(
    identificadorHash: string,
    tokensLidos: Uint8Array,
    tokensNovos: Uint8Array,
    agora: number,
    expiraEm: number,
  ) {
    return (
      (
        await this.prisma.sessao.updateMany({
          where: {
            identificadorHash,
            revogadaEm: null,
            expiraEm: { gt: new Date(agora) },
            tokensCifrados: new Uint8Array(tokensLidos),
            usuario: { situacao: 'ATIVA' },
          },
          data: {
            tokensCifrados: new Uint8Array(tokensNovos),
            expiraEm: new Date(expiraEm),
          },
        })
      ).count === 1
    );
  }

  async revogarSessao(
    identificadorHash: string,
    agora: number,
    tokensLidos?: Uint8Array,
  ) {
    const [sessao] = await this.prisma.sessao.updateManyAndReturn({
      where: {
        identificadorHash,
        revogadaEm: null,
        ...(tokensLidos && { tokensCifrados: new Uint8Array(tokensLidos) }),
      },
      data: { revogadaEm: new Date(agora) },
    });
    return sessao ? sessaoDe(sessao) : null;
  }

  async definirPrimeiraPergunta(
    id: bigint,
    perguntaCodigo: CodigoPergunta,
    respostaHash: string,
  ) {
    return (
      (
        await this.prisma.usuario.updateMany({
          where: {
            id,
            perfil: 'ANALISTA',
            situacao: 'ATIVA',
            perguntaCodigo: null,
            respostaHash: null,
          },
          data: { perguntaCodigo, respostaHash },
        })
      ).count === 1
    );
  }

  async emitirAutorizacao(autorizacao: Autorizacao) {
    return (
      (
        await this.prisma.autorizacaoRecuperacao.createMany({
          data: {
            ...autorizacao,
            emitidaEm: new Date(autorizacao.emitidaEm),
            expiraEm: new Date(autorizacao.expiraEm),
          },
          skipDuplicates: true,
        })
      ).count === 1
    );
  }

  consumirAutorizacaoERevogarAcessos(entrada: {
    usuarioId: bigint;
    tentativaId: string;
    tokenHash: string;
    agora: number;
  }) {
    const { usuarioId, tentativaId, tokenHash, agora } = entrada;
    const instante = new Date(agora);
    return this.prisma.$transaction(async (transacao) => {
      const conta = await transacao.usuario.findUnique({
        where: { id: usuarioId, situacao: 'ATIVA' },
        select: { authId: true },
      });
      if (!conta?.authId) return null;
      const livre = { usuarioId, consumidaEm: null, invalidadaEm: null };
      const consumo = await transacao.autorizacaoRecuperacao.updateMany({
        where: { ...livre, tentativaId, tokenHash, expiraEm: { gt: instante } },
        data: { consumidaEm: instante },
      });
      if (consumo.count !== 1) return null;
      await transacao.autorizacaoRecuperacao.updateMany({
        where: livre,
        data: { invalidadaEm: instante },
      });
      await transacao.sessao.updateMany({
        where: { usuarioId, revogadaEm: null },
        data: { revogadaEm: instante },
      });
      return conta.authId;
    });
  }

  listarAnalistasAtivos() {
    return this.prisma.usuario.findMany({
      where: { perfil: 'ANALISTA', situacao: 'ATIVA' },
      select: { id: true, nome: true },
    });
  }
}
