import { normalizarTextoLivre } from '../../../shared/lib/normalizacao';
import type { DetalheResponsavel } from './respostas';

export function tempoVisivelMs(
  tempoAtivoMs: number,
  recebidoEm: number,
  agora: number,
) {
  return tempoAtivoMs + Math.max(0, agora - recebidoEm);
}

export function formatarTempo(milissegundos: number) {
  const segundos = Math.floor(milissegundos / 1000);
  return [
    Math.floor(segundos / 3600),
    Math.floor(segundos / 60) % 60,
    segundos % 60,
  ]
    .map((valor) => String(valor).padStart(2, '0'))
    .join(':');
}

export function validarJustificativa(entrada: string): string | undefined {
  const texto = normalizarTextoLivre(entrada);
  if (!texto) return;
  if (
    !/[^\s\u0085]/u.test(texto) ||
    texto.includes('\0') ||
    /[\uD800-\uDFFF]/u.test(texto)
  )
    throw new Error('Revise a justificativa.');
  if ([...texto].length > 1000) throw new Error('Informe até 1000 caracteres.');
  return texto;
}

export function comprovanteAtual(documentos: DetalheResponsavel['documentos']) {
  const comprovante = documentos.find(({ categoria }) => categoria === 'RENDA');
  return comprovante?.versoes.reduce<
    (typeof comprovante.versoes)[number] | undefined
  >(
    (atual, versao) => (atual && atual.numero > versao.numero ? atual : versao),
    undefined,
  );
}
