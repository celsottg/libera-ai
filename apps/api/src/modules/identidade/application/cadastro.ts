import type { Perfil } from '../domain/modelo';
import { validarPergunta } from '../domain/modelo';
import {
  CampoInvalido,
  normalizarResposta,
  validarCpf,
  validarEmail,
  validarNome,
  validarResposta,
  validarSenha,
  verificarCampos,
} from '../domain/validacao';
import { FalhaIdentidade, consultarBanco } from './falha';
import type {
  Auth,
  CodigoAuth,
  HashResposta,
  Ocorrencias,
  RelogioIdentidade,
  RepositorioCadastro,
  SegredosIdentidade,
} from './portas';

const CAMPOS = ['nome', 'email', 'cpf', 'senha'] as const;
const IDADE_MINIMA_RESERVA_MS = 15 * 60_000;
const PRAZO_INICIAR_CRIACAO_MS = 30_000;

export function uuidValido(valor: string): boolean {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(valor);
}

export class CadastroIdentidade {
  constructor(
    private readonly repositorio: RepositorioCadastro,
    private readonly auth: Pick<
      Auth,
      'criarIdentidade' | 'conferirVinculoExterno'
    >,
    private readonly respostas: Pick<HashResposta, 'gerar'>,
    private readonly segredos: Pick<SegredosIdentidade, 'uuid'>,
    private readonly relogio: RelogioIdentidade,
    private readonly ocorrencias: Ocorrencias,
  ) {}

  cadastrarCliente(entrada: Record<string, unknown>) {
    return this.cadastrar(entrada, 'CLIENTE');
  }

  provisionarAnalista(entrada: Record<string, unknown>) {
    return this.cadastrar(entrada, 'ANALISTA');
  }

  private async cadastrar(entrada: Record<string, unknown>, perfil: Perfil) {
    verificarCampos(
      entrada,
      perfil === 'CLIENTE' ? [...CAMPOS, 'pergunta', 'resposta'] : CAMPOS,
    );
    const nome = validarNome(entrada.nome);
    const cpf = validarCpf(entrada.cpf);
    const email = validarEmail(entrada.email);
    const senha = validarSenha(entrada.senha, 'senha', 15);
    const perguntaCodigo =
      perfil === 'CLIENTE' ? validarPergunta(entrada.pergunta) : null;
    const resposta =
      perfil === 'CLIENTE' ? validarResposta(entrada.resposta) : null;
    if (resposta === normalizarResposta(senha))
      throw new CampoInvalido('resposta');
    const respostaHash =
      resposta === null ? null : await this.respostas.gerar(resposta);
    const cadastroRef = this.segredos.uuid();

    const criadoEm = this.relogio.agora();
    if (
      !(await consultarBanco(() =>
        this.repositorio.reservarCadastro({
          nome,
          cpf,
          emailNormalizado: email,
          perfil,
          cadastroRef,
          perguntaCodigo,
          respostaHash,
          criadoEm,
        }),
      ))
    )
      throw new FalhaIdentidade('CADASTRO_INDISPONIVEL');

    if (this.relogio.agora() - criadoEm > PRAZO_INICIAR_CRIACAO_MS)
      this.emConferencia();
    const criacao = await this.auth
      .criarIdentidade({ email, senha, cadastroRef })
      .catch(() => ({
        tipo: 'incerto' as const,
        codigoAuth: 'sem_resposta' as const,
      }));
    const codigoAuth = 'codigoAuth' in criacao ? criacao.codigoAuth : undefined;
    if (criacao.tipo === 'recusa' || criacao.tipo === 'ocupado') {
      if (criacao.tipo === 'recusa')
        this.ocorrencias.registrar('CADASTRO_AUTH_RECUSADO', codigoAuth);
      if (
        !(await this.repositorio.liberarReserva(cadastroRef).catch(() => false))
      )
        this.emConferencia(codigoAuth);
      throw new FalhaIdentidade(
        criacao.tipo === 'ocupado'
          ? 'CADASTRO_INDISPONIVEL'
          : 'SERVICO_INDISPONIVEL',
      );
    }
    if (
      criacao.tipo !== 'sucesso' ||
      criacao.cadastroRef !== cadastroRef ||
      !uuidValido(criacao.authId) ||
      !(await this.repositorio
        .ativarCadastro(cadastroRef, criacao.authId)
        .catch(() => false))
    ) {
      this.emConferencia(codigoAuth);
    }
    return { contaAtiva: true };
  }

  private emConferencia(codigoAuth?: CodigoAuth): never {
    this.ocorrencias.registrar('CADASTRO_EM_CONFERENCIA', codigoAuth);
    throw new FalhaIdentidade('CADASTRO_EM_CONFERENCIA');
  }

  async reconciliarPendentes() {
    const totais = { ATIVADA: 0, LIBERADA: 0, PRESERVADA: 0, SEM_RESERVA: 0 };
    for (const cadastroRef of await this.repositorio.listarReservasPendentes())
      totais[await this.reconciliarCadastro(cadastroRef)]++;
    return totais;
  }

  async reconciliarCadastro(cadastroRef: string) {
    if (!uuidValido(cadastroRef)) throw new CampoInvalido('cadastroRef');
    const reserva = await this.repositorio.buscarReserva(cadastroRef);
    if (!reserva) return 'SEM_RESERVA';
    const antiga =
      this.relogio.agora() - reserva.criadoEm > IDADE_MINIMA_RESERVA_MS;
    const vinculo = await this.auth.conferirVinculoExterno({
      email: reserva.emailNormalizado,
      cadastroRef,
    });
    if (
      vinculo.tipo === 'sucesso' &&
      vinculo.cadastroRef === cadastroRef &&
      uuidValido(vinculo.authId)
    ) {
      return (await this.repositorio.ativarCadastro(
        cadastroRef,
        vinculo.authId,
      ))
        ? 'ATIVADA'
        : 'SEM_RESERVA';
    }
    if (vinculo.tipo === 'ausente' && antiga) {
      return (await this.repositorio.liberarReserva(cadastroRef))
        ? 'LIBERADA'
        : 'SEM_RESERVA';
    }
    return 'PRESERVADA';
  }
}
