import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { lerCentavos } from '../../../shared/lib/centavos';
import { dataHoraEmBrasilia } from '../../../shared/lib/datas';
import { focoLivre } from '../../../shared/lib/foco';
import { AreaTexto } from '../../../shared/ui/AreaTexto';
import { Botao } from '../../../shared/ui/Botao';
import { CampoValor } from '../../../shared/ui/CampoValor';
import { Selecao } from '../../../shared/ui/Selecao';
import type { ComandoAnalise } from '../api/analise';
import { comprovanteAtual, validarJustificativa } from '../model/analise';
import type { DetalheResponsavel } from '../model/respostas';
import { AvisoDaAnalise } from './AvisoDaAnalise';
import { comprovanteMudou, type RetornoAnalise } from './use-acoes-analise';

type Conferir = Extract<ComandoAnalise, { tipo: 'conferir' }>;
type Campos = NonNullable<RetornoAnalise['campos']>;
const avisoComprovante = {
  cartao: 'renda',
  mensagem: comprovanteMudou,
} as const;

export function ConferenciaPedido({
  pedido,
  conferencia,
  documentos,
  enviando,
  gravando,
  temEscrita,
  bloqueada,
  retorno,
  conferir,
}: {
  pedido: DetalheResponsavel;
  conferencia: DetalheResponsavel['conferencia'];
  documentos: string;
  enviando?: boolean;
  gravando: boolean;
  temEscrita: boolean;
  bloqueada: boolean;
  retorno?: RetornoAnalise;
  conferir: (comando: Conferir, aoConfirmar: () => void) => void;
}) {
  const comprovante = comprovanteAtual(pedido.documentos);
  const comprovanteId = comprovante?.versaoDocumentoId ?? '';
  const [nova, setNova] = useState(false);
  const [escolha, setEscolha] = useState(comprovanteId);
  const [renda, setRenda] = useState('');
  const [justificativa, setJustificativa] = useState('');
  const [errosLocais, setErrosLocais] = useState<Campos>({});
  const [corrigidos, setCorrigidos] = useState<ReadonlySet<keyof Campos>>(
    () => new Set(),
  );
  const [mudouDocumento, setMudouDocumento] = useState(false);
  const selecao = useRef<HTMLSelectElement>(null);
  const campoRenda = useRef<HTMLInputElement>(null);
  const campoJustificativa = useRef<HTMLTextAreaElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const chaveConferencia = conferencia
    ? `${conferencia.versaoDocumentoId}:${conferencia.conferidaEm}:${conferencia.excedeLimite}`
    : '';
  const anterior = useRef({ comprovanteId, chaveConferencia });

  useLayoutEffect(() => {
    if (temEscrita) setMudouDocumento(false);
  }, [temEscrita]);

  useLayoutEffect(() => {
    if (comprovanteId !== anterior.current.comprovanteId) {
      setEscolha(comprovanteId);
      setRenda('');
      setErrosLocais((atuais) => ({ justificativa: atuais.justificativa }));
      setMudouDocumento(true);
    }
    if (
      chaveConferencia &&
      chaveConferencia !== anterior.current.chaveConferencia
    ) {
      setNova(false);
      setRenda('');
      setJustificativa('');
      setErrosLocais({});
    }
    anterior.current = { comprovanteId, chaveConferencia };
  }, [chaveConferencia, comprovanteId]);

  useLayoutEffect(() => {
    setCorrigidos(new Set());
    if (retorno?.codigo === 'EVIDENCIA_INVALIDA') setEscolha('');
    if (retorno?.codigo === 'DOCUMENTO_SUPERADO') {
      setEscolha(comprovanteId);
      setRenda('');
      setErrosLocais((atuais) => ({ justificativa: atuais.justificativa }));
    }
  }, [retorno, comprovanteId]);

  useLayoutEffect(() => {
    if (gravando) return;
    if (retorno?.campos && focoLivre()) focarCampo(retorno.campos);
    if (
      !bloqueada &&
      retorno?.focoNoBotao &&
      document.activeElement === document.body
    )
      botao.current?.focus();
  }, [bloqueada, gravando, retorno]);

  useLayoutEffect(() => {
    if (nova) selecao.current?.focus();
  }, [nova]);

  function focarCampo(erros: Campos) {
    if (erros.versaoDocumentoId) selecao.current?.focus();
    else if (erros.rendaComprovadaCentavos) campoRenda.current?.focus();
    else if (erros.justificativa) campoJustificativa.current?.focus();
  }

  function mensagem(campo: keyof Campos) {
    return (
      errosLocais[campo] ??
      (corrigidos.has(campo) ? undefined : retorno?.campos?.[campo])
    );
  }

  function corrigir(campo: keyof Campos) {
    setErrosLocais((atuais) => ({ ...atuais, [campo]: undefined }));
    setCorrigidos((atuais) => new Set([...atuais, campo]));
  }

  function registrar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (bloqueada || !escolha || escolha !== comprovanteId) return;
    const centavos = lerCentavos(renda);
    const erros: Campos = {};
    if (centavos === undefined || centavos < 1 || centavos > 100_000_000)
      erros.rendaComprovadaCentavos =
        'Informe um valor de R$ 0,01 a R$ 1.000.000,00.';
    let texto: string | undefined;
    try {
      texto = validarJustificativa(justificativa);
    } catch (erro) {
      erros.justificativa = (erro as Error).message;
    }
    setErrosLocais(erros);
    if (Object.keys(erros).length || centavos === undefined) {
      focarCampo(erros);
      return;
    }

    conferir(
      {
        tipo: 'conferir',
        versaoDocumentoId: escolha,
        rendaComprovadaCentavos: centavos,
        ...(texto === undefined ? {} : { justificativa: texto }),
      },
      () => {
        setRenda('');
        setJustificativa('');
        setNova(false);
      },
    );
  }

  const versaoConferida = pedido.documentos
    .find(({ categoria }) => categoria === 'RENDA')
    ?.versoes.find(
      ({ versaoDocumentoId }) =>
        versaoDocumentoId === conferencia?.versaoDocumentoId,
    );
  const primeiroArquivo = comprovante?.arquivos[0];
  const outros = (comprovante?.arquivos.length ?? 0) - 1;
  const opcoes = comprovante
    ? [
        {
          value: comprovante.versaoDocumentoId,
          label: `Renda · versão ${comprovante.numero}${primeiroArquivo ? ' · ' + primeiroArquivo.nomeOriginal : ''}${outros > 0 ? ' e mais ' + outros : ''}`,
        },
      ]
    : [];

  return (
    <section className="cartao analise-conferencia">
      <h2>Conferência de renda</h2>
      {!conferencia && (
        <>
          <p>
            Abra o comprovante na aba Documentos antes de registrar a renda
            comprovada.
          </p>
          <Link className="botao botao-secondary" to={documentos}>
            Ver documentos
          </Link>
        </>
      )}
      {conferencia && !nova ? (
        <>
          <p>
            Conferida em {dataHoraEmBrasilia(conferencia.conferidaEm)} com Renda
            {versaoConferida ? ` · versão ${versaoConferida.numero}` : ''}.
          </p>
          <Botao
            variant="secondary"
            disabled={bloqueada}
            onClick={() => {
              setEscolha(comprovanteId);
              setNova(true);
            }}
          >
            Registrar nova conferência
          </Botao>
        </>
      ) : (
        <form
          className="analise-formulario"
          autoComplete="off"
          onSubmit={registrar}
        >
          <Selecao
            ref={selecao}
            label="Comprovante conferido"
            value={escolha}
            disabled={gravando || !comprovante}
            onChange={(evento) => {
              setEscolha(evento.currentTarget.value);
              corrigir('versaoDocumentoId');
            }}
            opcoes={opcoes}
            erro={mensagem('versaoDocumentoId')}
          />
          <CampoValor
            ref={campoRenda}
            label="Renda mensal líquida comprovada"
            value={renda}
            disabled={gravando}
            autoComplete="off"
            onValueChange={(valor) => {
              setRenda(valor);
              corrigir('rendaComprovadaCentavos');
            }}
            erro={mensagem('rendaComprovadaCentavos')}
          />
          <AreaTexto
            ref={campoJustificativa}
            label="Justificativa"
            ajuda="Obrigatória quando o valor difere da renda declarada."
            rows={2}
            disabled={gravando}
            autoComplete="off"
            value={justificativa}
            onChange={(evento) => {
              setJustificativa(evento.currentTarget.value);
              corrigir('justificativa');
            }}
            erro={mensagem('justificativa')}
          />
          <Botao
            ref={botao}
            type="submit"
            busy={enviando}
            busyLabel="Registrando…"
            disabled={bloqueada || !escolha || !comprovante}
          >
            Registrar conferência
          </Botao>
        </form>
      )}
      <AvisoDaAnalise retorno={mudouDocumento ? avisoComprovante : retorno} />
    </section>
  );
}
