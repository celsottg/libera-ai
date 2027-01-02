import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { dataHoraEmBrasilia } from '../../../shared/lib/datas';
import { Botao } from '../../../shared/ui/Botao';
import type { ComandoAnalise } from '../api/analise';
import { formatarTempo, tempoVisivelMs } from '../model/analise';
import type { DetalheResponsavel } from '../model/respostas';
import { AvisoDaAnalise } from './AvisoDaAnalise';
import type { RetornoAnalise } from './use-acoes-analise';

type ComandoTempo = Extract<
  ComandoAnalise,
  { tipo: 'iniciar' | 'pausar' | 'retomar' }
>;

export function TempoAnalise({
  pedido,
  acoes,
  recebidoEm,
  enviando,
  bloqueada,
  retorno,
  executar,
}: {
  pedido: DetalheResponsavel;
  acoes: readonly string[];
  recebidoEm: number;
  enviando?: ComandoAnalise['tipo'];
  bloqueada: boolean;
  retorno?: RetornoAnalise;
  executar: (comando: ComandoTempo) => void;
}) {
  const botao = useRef<HTMLButtonElement>(null);
  const { relogio, status } = pedido;
  const intervalo = relogio.ultimoIntervalo;
  const aberto = intervalo?.encerradoEm === null;
  const estadoTempo = intervalo
    ? intervalo.encerradoEm
      ? `Pausada desde ${dataHoraEmBrasilia(intervalo.encerradoEm)}.`
      : `Em contagem desde ${dataHoraEmBrasilia(intervalo.iniciadoEm)}.`
    : status === 'SOLICITADA'
      ? 'A contagem começa quando você iniciar a análise.'
      : 'A análise ainda não começou.';
  const comando: ComandoTempo | undefined = acoes.includes('iniciar')
    ? { tipo: 'iniciar' }
    : intervalo && acoes.includes('pausar')
      ? { tipo: 'pausar', intervalo }
      : intervalo && acoes.includes('retomar')
        ? { tipo: 'retomar', intervalo }
        : undefined;

  useLayoutEffect(() => {
    if (
      !bloqueada &&
      retorno?.focoNoBotao &&
      document.activeElement === document.body
    )
      botao.current?.focus();
  }, [bloqueada, retorno]);

  return (
    <section className="cartao analise-tempo">
      <h2>Tempo de análise</h2>
      <RelogioAnalise
        key={aberto ? intervalo.intervaloId : 'parado'}
        tempoAtivoMs={relogio.tempoAtivoMs}
        recebidoEm={recebidoEm}
        contando={aberto}
      />
      <p className="texto-suave" role="status">
        {estadoTempo}
      </p>
      {comando && (
        <Botao
          ref={botao}
          variant={comando.tipo === 'pausar' ? 'secondary' : 'primary'}
          busy={enviando === comando.tipo}
          busyLabel={rotulosEnvio[comando.tipo]}
          disabled={bloqueada}
          onClick={() => executar(comando)}
        >
          {rotulos[comando.tipo]}
        </Botao>
      )}
      <AvisoDaAnalise retorno={retorno} />
    </section>
  );
}

const rotulos = {
  iniciar: 'Iniciar análise',
  pausar: 'Pausar',
  retomar: 'Retomar análise',
};

const rotulosEnvio = {
  iniciar: 'Iniciando…',
  pausar: 'Pausando…',
  retomar: 'Retomando…',
};

export function RelogioAnalise({
  tempoAtivoMs,
  recebidoEm,
  contando,
}: {
  tempoAtivoMs: number;
  recebidoEm: number;
  contando: boolean;
}) {
  const [agora, setAgora] = useState(Date.now);
  useEffect(() => {
    if (!contando) return;
    const id = window.setInterval(() => setAgora(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [contando]);

  return (
    <p className="analise-relogio" role="timer">
      {formatarTempo(
        contando
          ? tempoVisivelMs(tempoAtivoMs, recebidoEm, agora)
          : tempoAtivoMs,
      )}
    </p>
  );
}
