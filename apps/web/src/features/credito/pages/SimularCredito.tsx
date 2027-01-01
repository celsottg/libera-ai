import { zodResolver } from '@hookform/resolvers/zod';
import { useLayoutEffect, useRef, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useLocation, useNavigate } from 'react-router';
import { useApiRequest } from '../../../shared/api/use-api';
import { Formulario } from '../../../shared/form/Formulario';
import { useFormulario } from '../../../shared/form/use-formulario';
import { formatarCentavos, lerCentavos } from '../../../shared/lib/centavos';
import { lerPrazo } from '../../../shared/lib/prazo';
import {
  editarSimulacaoSchema,
  finalidadeSchema,
  type TermosSimulados,
} from '../../../shared/lib/simulacao-credito';
import { formatarTaxaMensal } from '../../../shared/lib/taxa-mensal';
import { Aviso } from '../../../shared/ui/Aviso';
import { CampoTexto } from '../../../shared/ui/CampoTexto';
import { CampoValor } from '../../../shared/ui/CampoValor';
import { Carregando } from '../../../shared/ui/Carregando';
import { EstadoVazio } from '../../../shared/ui/EstadoVazio';
import { FalhaApi } from '../../../shared/ui/FalhaApi';
import { Selecao } from '../../../shared/ui/Selecao';
import { simular, useCatalogoCredito } from '../api/credito';
import { ResultadoSimulacao } from '../components/ResultadoSimulacao';
import {
  mensagemModalidade,
  simulacaoFormSchema,
  type CamposSimulacao,
  type EntradaSimulacao,
  type ItemCatalogo,
} from '../model/simulacao';

type Resultado = Pick<TermosSimulados, 'simulacao' | 'nomeModalidade'> & {
  novaVersao: boolean;
};

const semModalidades: readonly ItemCatalogo[] = [];
const ordemDosCampos = [
  'modalidade',
  'valorCentavos',
  'parcelas',
  'finalidade',
] as const;

export function SimularCredito({
  title,
  novaSolicitacao,
}: {
  title: string;
  novaSolicitacao: string;
}) {
  const catalogo = useCatalogoCredito();
  const itens = catalogo.data?.itens ?? semModalidades;
  const request = useApiRequest();
  const navigate = useNavigate();
  const location = useLocation();
  const [edicao] = useState(
    () => editarSimulacaoSchema.safeParse(location.state).data,
  );
  const limpouEdicao = useRef(false);
  useLayoutEffect(() => {
    if (edicao && !limpouEdicao.current) {
      limpouEdicao.current = true;
      void navigate(location.pathname, {
        replace: true,
        state: null,
        preventScrollReset: true,
      });
    }
  }, [edicao, location.pathname, navigate]);
  const [resultado, setResultado] = useState<Resultado>();
  const [condicoesAlteradas, setCondicoesAlteradas] = useState(false);
  const form = useForm<CamposSimulacao, unknown, EntradaSimulacao>({
    shouldFocusError: false,
    resolver: (campos, contexto, opcoes) => {
      const item = itens.find(
        (modalidade) => modalidade.modalidade === campos.modalidade,
      );
      return zodResolver(simulacaoFormSchema(item))(campos, contexto, opcoes);
    },
    defaultValues: {
      modalidade: edicao?.modalidade ?? '',
      valorCentavos: edicao ? formatarCentavos(edicao.valorCentavos) : '',
      parcelas: edicao ? String(edicao.parcelas) : '',
      finalidade: edicao?.finalidade ?? '',
    },
  });
  const { errors, isSubmitted } = form.formState;
  const { setValue, setError, getValues } = form;
  const modalidade = useWatch({ name: 'modalidade', control: form.control });
  const selecionada = itens.find((item) => item.modalidade === modalidade);
  const selecionouPrimeira = useRef(!!edicao);
  const botaoSimular = useRef<HTMLButtonElement>(null);
  const cartaoResultado = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    if (!selecionouPrimeira.current && itens[0]) {
      selecionouPrimeira.current = true;
      setValue('modalidade', itens[0].modalidade);
    } else if (catalogo.data && modalidade && !selecionada) {
      setValue('modalidade', '');
      setError('modalidade', { message: mensagemModalidade });
      setResultado(undefined);
      setCondicoesAlteradas(false);
    }
  }, [catalogo.data, itens, modalidade, selecionada, setError, setValue]);

  const envio = useFormulario({
    form,
    fields: ordemDosCampos,
    responseFocus: () => botaoSimular.current,
    async send(entrada, signal) {
      if (!selecionada) return;
      const simulacao = await simular(request, entrada, signal);
      signal.throwIfAborted();
      const novaVersao =
        simulacao.versaoModalidade !== selecionada.versaoModalidade;
      setResultado({ simulacao, nomeModalidade: selecionada.nome, novaVersao });
      setCondicoesAlteradas(false);
      if (novaVersao) void catalogo.refetch();
    },
    onFailure(error) {
      if (error.status !== 422 || error.codigo !== 'MODALIDADE_INDISPONIVEL')
        return false;
      setResultado(undefined);
      setCondicoesAlteradas(false);
      setValue('modalidade', '');
      setError('modalidade', { message: mensagemModalidade });
      envio.focusAfter('modalidade');
      void catalogo.refetch();
      return true;
    },
  });

  useLayoutEffect(() => {
    if (resultado && window.innerWidth < 768)
      cartaoResultado.current?.scrollIntoView?.({ block: 'nearest' });
  }, [resultado]);

  function retirarResultado() {
    if (!resultado) return;
    setResultado(undefined);
    setCondicoesAlteradas(true);
  }

  function solicitar() {
    if (!resultado || envio.locked) return;
    const finalidade = finalidadeSchema.safeParse(getValues('finalidade'));
    if (!finalidade.success) {
      setError(
        'finalidade',
        { message: finalidade.error.issues[0]?.message },
        { shouldFocus: true },
      );
      return;
    }
    const state: TermosSimulados = {
      simulacao: resultado.simulacao,
      nomeModalidade: resultado.nomeModalidade,
      finalidade: finalidade.data,
      ...(edicao ? { chaveEnvio: edicao.chaveEnvio } : {}),
    };
    void navigate(novaSolicitacao, { state });
  }

  const prazo = form.register('parcelas');
  return (
    <>
      <h1>{title}</h1>
      {edicao?.modalidadeIndisponivel && (
        <Aviso variant="warning">
          A modalidade ficou indisponível. Selecione outra modalidade para
          simular.
        </Aviso>
      )}
      {!catalogo.data && catalogo.isFetching && <Carregando />}
      {catalogo.isError && (
        <FalhaApi
          erro={catalogo.error}
          onRetry={() => {
            void catalogo.refetch();
          }}
        />
      )}
      {catalogo.data && !itens.length && (
        <EstadoVazio title="Simulação indisponível">
          Nenhuma modalidade está disponível no momento.
        </EstadoVazio>
      )}
      <div className="simulacao">
        {itens.length > 0 && (
          <Formulario
            {...envio}
            label="Simular"
            busyLabel="Simulando…"
            submitVariant="secondary"
            submitRef={botaoSimular}
          >
            <Controller
              name="modalidade"
              control={form.control}
              render={({ field }) => (
                <Selecao
                  {...field}
                  label="Modalidade"
                  erro={errors.modalidade?.message}
                  opcoes={itens.map((item) => ({
                    value: item.modalidade,
                    label: `${item.nome} · ${formatarTaxaMensal(item.taxaMensal)}`,
                  }))}
                  onChange={(event) => {
                    if (event.currentTarget.value !== field.value)
                      retirarResultado();
                    field.onChange(event);
                    form.clearErrors('modalidade');
                    if (isSubmitted)
                      void form.trigger(['valorCentavos', 'parcelas']);
                  }}
                />
              )}
            />
            <div className="simulacao-campos">
              <Controller
                name="valorCentavos"
                control={form.control}
                render={({ field }) => (
                  <CampoValor
                    name={field.name}
                    ref={field.ref}
                    value={field.value}
                    onBlur={field.onBlur}
                    label="Valor"
                    erro={errors.valorCentavos?.message}
                    ajuda={
                      selecionada &&
                      `De ${formatarCentavos(selecionada.valorMinCentavos)} a ${formatarCentavos(selecionada.valorMaxCentavos)}`
                    }
                    onValueChange={(valor) => {
                      if (lerCentavos(valor) !== lerCentavos(field.value))
                        retirarResultado();
                      field.onChange(valor);
                    }}
                  />
                )}
              />
              <CampoTexto
                {...prazo}
                label="Prazo em meses"
                type="text"
                inputMode="numeric"
                ajuda={
                  selecionada &&
                  `De ${selecionada.parcelasMin} a ${selecionada.parcelasMax} meses`
                }
                erro={errors.parcelas?.message}
                onChange={(event) => {
                  if (
                    lerPrazo(event.currentTarget.value) !==
                    resultado?.simulacao.parcelas
                  )
                    retirarResultado();
                  void prazo.onChange(event);
                }}
              />
            </div>
            <CampoTexto
              {...form.register('finalidade')}
              label="Finalidade"
              ajuda="Até 200 caracteres"
              erro={errors.finalidade?.message}
            />
          </Formulario>
        )}
        <ResultadoSimulacao
          cartao={cartaoResultado}
          visivel={itens.length > 0}
          resultado={resultado?.simulacao}
          novaVersao={resultado?.novaVersao ?? false}
          condicoesAlteradas={condicoesAlteradas}
          bloqueado={envio.locked}
          onSolicitar={solicitar}
        />
      </div>
    </>
  );
}
