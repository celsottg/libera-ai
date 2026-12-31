import { CampoInvalido } from './validacao';

export const PERGUNTAS = [
  { codigo: 'NOME_MAE', texto: 'Qual é o nome completo da sua mãe?' },
  {
    codigo: 'PRIMEIRO_ANIMAL',
    texto: 'Qual era o nome do seu primeiro animal de estimação?',
  },
  { codigo: 'FILME_FAVORITO', texto: 'Qual é o seu filme favorito?' },
] as const;

export type CodigoPergunta = (typeof PERGUNTAS)[number]['codigo'];
export type Perfil = 'CLIENTE' | 'ANALISTA';

export function obterPergunta(valor: unknown) {
  return PERGUNTAS.find(({ codigo }) => codigo === valor);
}

export function validarPergunta(valor: unknown): CodigoPergunta {
  const pergunta = obterPergunta(valor);
  if (!pergunta) throw new CampoInvalido('pergunta');
  return pergunta.codigo;
}

export interface Cadastro {
  nome: string;
  cpf: string;
  emailNormalizado: string;
  perfil: Perfil;
  cadastroRef: string;
  perguntaCodigo: string | null;
  respostaHash: string | null;
  criadoEm: number;
}

export interface Conta extends Cadastro {
  id: bigint;
  authId: string | null;
  situacao: 'PENDENTE' | 'ATIVA' | 'INATIVA';
}

export interface ContaAtiva extends Conta {
  situacao: 'ATIVA';
  authId: string;
}

export function contaAtiva(
  conta: Conta | null | undefined,
): conta is ContaAtiva {
  return conta?.situacao === 'ATIVA' && Boolean(conta.authId);
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiraEm: number;
}

export interface NovaSessao {
  usuarioId: bigint;
  identificadorHash: string;
  tokensCifrados: Uint8Array;
  criadaEm: number;
  expiraEm: number;
}

export interface Sessao extends NovaSessao {
  revogadaEm: number | null;
}

export interface SessaoComConta extends Sessao {
  usuario: Conta;
}

export interface Tentativa {
  id: string;
  pergunta: CodigoPergunta;
  usuarioId: bigint | null;
  chaveConta: string;
  expiraEm: number;
}

export interface Autorizacao {
  usuarioId: bigint;
  tentativaId: string;
  tokenHash: string;
  emitidaEm: number;
  expiraEm: number;
}

export interface AtorAutenticado {
  id: bigint;
  perfil: Perfil;
}

export function usuarioPublico(conta: Conta) {
  return {
    id: conta.id.toString(),
    nome: conta.nome,
    perfil: conta.perfil,
    configurarPergunta: conta.perfil === 'ANALISTA' && !conta.perguntaCodigo,
  };
}
