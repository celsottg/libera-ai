import type { Relogio } from '../../application/relogio';
import { LimitadorEmMemoria } from '../../infra/limitador-memoria';
import { CadastroIdentidade } from './application/cadastro';
import { ConsultasIdentidade } from './application/consultas';
import {
  ControleTentativas,
  type LimitesIdentidade,
} from './application/limites';
import type {
  Auth,
  Ocorrencias,
  RepositorioIdentidade,
} from './application/portas';
import { RecuperacaoIdentidade } from './application/recuperacao';
import { SessoesIdentidade } from './application/sessoes';
import { AuthGoTrue } from './infra/auth-gotrue';
import { CoordenacaoMemoria } from './infra/coordenacao';
import { criarPrisma } from './infra/prisma';
import { RepositorioPrisma } from './infra/repositorio-prisma';
import { RespostasArgon2 } from './infra/respostas';
import { Segredos } from './infra/segredos';

export interface OpcoesIdentidade {
  repositorio?: RepositorioIdentidade;
  auth?: Partial<Auth>;
  limites?: Partial<LimitesIdentidade>;
  ocorrencias?: Ocorrencias;
}

export interface ConfiguracaoIdentidade {
  segredoIdentidade: string;
  bancoIdentidadeUrl?: string;
  supabaseUrl?: string;
  supabaseServiceRoleKey?: string;
}

export function comporIdentidade(
  configuracao: ConfiguracaoIdentidade,
  relogio: Relogio,
  opcoes: OpcoesIdentidade = {},
) {
  const segredos = new Segredos(configuracao.segredoIdentidade);
  const prisma =
    !opcoes.repositorio && configuracao.bancoIdentidadeUrl
      ? criarPrisma(configuracao.bancoIdentidadeUrl)
      : undefined;
  const repositorio =
    opcoes.repositorio ??
    (prisma ? new RepositorioPrisma(prisma) : indisponivel);
  const auth = Object.assign(
    new AuthGoTrue(
      configuracao.supabaseUrl ?? '',
      configuracao.supabaseServiceRoleKey ?? '',
    ),
    opcoes.auth,
  );
  const ocorrencias = opcoes.ocorrencias ?? ocorrenciasIdentidade;
  const respostas = new RespostasArgon2();
  const coordenacao = new CoordenacaoMemoria();
  const tentativas = new ControleTentativas(
    new LimitadorEmMemoria(relogio),
    (chave) => segredos.chaveLimite(chave),
    opcoes.limites,
  );
  return {
    cadastro: new CadastroIdentidade(
      repositorio,
      auth,
      respostas,
      segredos,
      relogio,
      ocorrencias,
    ),
    sessoes: new SessoesIdentidade(
      repositorio,
      auth,
      segredos,
      relogio,
      coordenacao,
      tentativas,
      ocorrencias,
      () => AbortSignal.timeout(5_000),
    ),
    recuperacao: new RecuperacaoIdentidade(
      repositorio,
      auth,
      respostas,
      segredos,
      relogio,
      coordenacao,
      tentativas,
      ocorrencias,
    ),
    consultas: new ConsultasIdentidade(repositorio, respostas),
    tentativas,
    encerrar: async () => prisma?.$disconnect(),
  };
}

export const ocorrenciasIdentidade: Ocorrencias = {
  registrar(codigo, codigoAuth) {
    console.warn('Ocorrência de Identidade', codigo, codigoAuth ?? '');
  },
};

async function indisponibilidade(): Promise<never> {
  throw new Error('Banco de Identidade indisponível.');
}

const indisponivel: RepositorioIdentidade = {
  reservarCadastro: indisponibilidade,
  ativarCadastro: indisponibilidade,
  liberarReserva: indisponibilidade,
  buscarReserva: indisponibilidade,
  listarReservasPendentes: indisponibilidade,
  buscarContaPorEmail: indisponibilidade,
  buscarContaPorId: indisponibilidade,
  criarSessao: indisponibilidade,
  buscarSessaoComConta: indisponibilidade,
  substituirTokensSeAtiva: indisponibilidade,
  revogarSessao: indisponibilidade,
  definirPrimeiraPergunta: indisponibilidade,
  emitirAutorizacao: indisponibilidade,
  consumirAutorizacaoERevogarAcessos: indisponibilidade,
  listarAnalistasAtivos: indisponibilidade,
};
