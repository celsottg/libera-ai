import type {
  Autorizacao,
  Cadastro,
  CodigoPergunta,
  Conta,
  NovaSessao,
  Sessao,
} from '../domain/modelo';
import { contaAtiva } from '../domain/modelo';
import type { RepositorioIdentidade } from './portas';

type AutorizacaoEmMemoria = Autorizacao & {
  consumidaEm?: number;
  invalidadaEm?: number;
};

export class RepositorioMemoria implements RepositorioIdentidade {
  readonly contas = new Map<bigint, Conta>();
  readonly sessoes = new Map<string, Sessao>();
  readonly autorizacoes = new Map<string, AutorizacaoEmMemoria>();
  private ultimoId = 0n;

  constructor(contas: readonly Conta[] = []) {
    for (const conta of contas) this.adicionarConta(conta);
  }

  adicionarConta(conta: Conta) {
    this.contas.set(conta.id, { ...conta });
    if (conta.id > this.ultimoId) this.ultimoId = conta.id;
  }

  async reservarCadastro(cadastro: Cadastro) {
    if (
      [...this.contas.values()].some(
        (conta) =>
          conta.cpf === cadastro.cpf ||
          conta.emailNormalizado === cadastro.emailNormalizado ||
          conta.cadastroRef === cadastro.cadastroRef,
      )
    )
      return false;
    this.adicionarConta({
      ...cadastro,
      id: this.ultimoId + 1n,
      authId: null,
      situacao: 'PENDENTE',
    });
    return true;
  }

  async ativarCadastro(cadastroRef: string, authId: string) {
    const conta = this.reserva(cadastroRef);
    if (!conta) return false;
    conta.authId = authId;
    conta.situacao = 'ATIVA';
    return true;
  }

  async liberarReserva(cadastroRef: string) {
    const conta = this.reserva(cadastroRef);
    return conta ? this.contas.delete(conta.id) : false;
  }

  async buscarReserva(cadastroRef: string) {
    const conta = this.reserva(cadastroRef);
    return conta ? { ...conta } : null;
  }

  async listarReservasPendentes() {
    return [...this.contas.values()]
      .filter((conta) => conta.situacao === 'PENDENTE' && conta.authId === null)
      .map((conta) => conta.cadastroRef);
  }

  private reserva(cadastroRef: string) {
    return [...this.contas.values()].find(
      (conta) =>
        conta.cadastroRef === cadastroRef &&
        conta.situacao === 'PENDENTE' &&
        !conta.authId,
    );
  }

  async buscarContaPorEmail(email: string) {
    const conta = [...this.contas.values()].find(
      (c) => c.emailNormalizado === email,
    );
    return conta ? { ...conta } : null;
  }

  async buscarContaPorId(id: bigint) {
    const conta = this.contas.get(id);
    return conta ? { ...conta } : null;
  }

  async criarSessao(sessao: NovaSessao) {
    this.sessoes.set(sessao.identificadorHash, { ...sessao, revogadaEm: null });
  }

  async buscarSessaoComConta(identificadorHash: string) {
    const sessao = this.sessoes.get(identificadorHash);
    const conta = sessao && this.contas.get(sessao.usuarioId);
    return sessao && conta ? { ...sessao, usuario: { ...conta } } : null;
  }

  async substituirTokensSeAtiva(
    hash: string,
    tokensLidos: Uint8Array,
    tokensNovos: Uint8Array,
    agora: number,
    expiraEm: number,
  ) {
    const sessao = this.sessoes.get(hash);
    if (
      !sessao ||
      sessao.revogadaEm !== null ||
      sessao.expiraEm <= agora ||
      !Buffer.from(sessao.tokensCifrados).equals(tokensLidos)
    )
      return false;
    sessao.tokensCifrados = tokensNovos;
    sessao.expiraEm = expiraEm;
    return true;
  }

  async revogarSessao(hash: string, agora: number, tokensLidos?: Uint8Array) {
    const sessao = this.sessoes.get(hash);
    if (
      !sessao ||
      sessao.revogadaEm !== null ||
      (tokensLidos && !Buffer.from(sessao.tokensCifrados).equals(tokensLidos))
    )
      return null;
    sessao.revogadaEm = agora;
    return { ...sessao };
  }

  async definirPrimeiraPergunta(
    id: bigint,
    pergunta: CodigoPergunta,
    hash: string,
  ) {
    const conta = this.contas.get(id);
    if (
      !contaAtiva(conta) ||
      conta.perfil !== 'ANALISTA' ||
      conta.perguntaCodigo !== null ||
      conta.respostaHash !== null
    )
      return false;
    conta.perguntaCodigo = pergunta;
    conta.respostaHash = hash;
    return true;
  }

  async emitirAutorizacao(autorizacao: Autorizacao) {
    if (this.autorizacoes.has(autorizacao.tentativaId)) return false;
    this.autorizacoes.set(autorizacao.tentativaId, { ...autorizacao });
    return true;
  }

  async consumirAutorizacaoERevogarAcessos(entrada: {
    usuarioId: bigint;
    tentativaId: string;
    tokenHash: string;
    agora: number;
  }) {
    const { usuarioId, tentativaId, tokenHash, agora } = entrada;
    const conta = this.contas.get(usuarioId);
    const autorizacao = this.autorizacoes.get(tentativaId);
    if (
      !contaAtiva(conta) ||
      !autorizacao ||
      autorizacao.usuarioId !== usuarioId ||
      autorizacao.tokenHash !== tokenHash ||
      autorizacao.expiraEm <= agora ||
      autorizacao.consumidaEm !== undefined ||
      autorizacao.invalidadaEm !== undefined
    )
      return null;
    autorizacao.consumidaEm = agora;
    for (const outra of this.autorizacoes.values())
      if (
        outra.usuarioId === usuarioId &&
        outra.consumidaEm === undefined &&
        outra.invalidadaEm === undefined
      )
        outra.invalidadaEm = agora;
    for (const sessao of this.sessoes.values())
      if (sessao.usuarioId === usuarioId && sessao.revogadaEm === null)
        sessao.revogadaEm = agora;
    return conta.authId;
  }

  async listarAnalistasAtivos() {
    return [...this.contas.values()]
      .filter((conta) => contaAtiva(conta) && conta.perfil === 'ANALISTA')
      .map(({ id, nome }) => ({ id, nome }));
  }
}
