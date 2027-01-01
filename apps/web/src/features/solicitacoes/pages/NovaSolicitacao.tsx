import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { Link, Navigate, useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import type { components } from '@libera-ai/api-client';
import {
  ApiError,
  isCancellation,
  isUncertainWrite,
} from '../../../shared/api/error';
import { queryKeys } from '../../../shared/api/keys';
import { useApiRequest } from '../../../shared/api/use-api';
import { formatarCentavos, lerCentavos } from '../../../shared/lib/centavos';
import { formatarPrazo } from '../../../shared/lib/prazo';
import {
  simulacaoCreditoSchema,
  termosSimuladosSchema,
  type TermosSimulados,
} from '../../../shared/lib/simulacao-credito';
import { Aviso } from '../../../shared/ui/Aviso';
import { Botao } from '../../../shared/ui/Botao';
import { CampoValor } from '../../../shared/ui/CampoValor';
import { FalhaApi } from '../../../shared/ui/FalhaApi';
import { Passos } from '../../../shared/ui/Passos';
import { ResumoPares } from '../../../shared/ui/ResumoPares';
import { registrarPedido } from '../api/solicitacoes';
import {
  DocumentosIniciais,
  validarDocumentos,
} from '../components/DocumentosIniciais';
import { RevisaoPedido } from '../components/RevisaoPedido';
import {
  arquivosEnviados,
  useArquivosIniciais,
} from '../components/use-arquivos-iniciais';
import { indicesParaReenvio, type GrupoInicial } from '../model/pedido';

const etapas = ['Renda', 'Documentos', 'Revisão'];
const rendaSchema = z.object({
  renda: z.string().refine((texto) => {
    const centavos = lerCentavos(texto);
    return centavos !== undefined && centavos >= 1 && centavos <= 100_000_000;
  }, 'Informe de R$ 0,01 a R$ 1.000.000,00.'),
});

type Enderecos = {
  title: string;
  simular: string;
  minhas: string;
  pedido: (id: string) => string;
};

export function NovaSolicitacao(props: Enderecos) {
  const location = useLocation();
  const navigate = useNavigate();
  const [termos] = useState(() =>
    termosSimuladosSchema.safeParse(location.state),
  );
  const historicoLimpo = useRef(false);

  useLayoutEffect(() => {
    if (termos.success && !historicoLimpo.current) {
      historicoLimpo.current = true;
      void navigate(location.pathname, {
        replace: true,
        state: null,
        preventScrollReset: true,
      });
    }
  }, [location.pathname, navigate, termos.success]);

  if (!termos.success) return <Navigate replace to={props.simular} />;
  return <FormularioPedido {...props} inicio={termos.data} />;
}

function FormularioPedido({
  title,
  simular,
  minhas,
  pedido,
  inicio,
}: Enderecos & { inicio: TermosSimulados }) {
  const navigate = useNavigate();
  const cache = useQueryClient();
  const request = useApiRequest();
  const [chaveEnvio] = useState(() => inicio.chaveEnvio ?? crypto.randomUUID());
  const [termos, setTermos] = useState(inicio);
  const [etapa, setEtapa] = useState(1);
  const [tipos, setTipos] = useState<Record<GrupoInicial, string>>({
    identidade: '',
    renda: '',
  });
  const [errosDocumentos, setErrosDocumentos] = useState<
    Record<string, string>
  >({});
  const [alertaDocumentos, setAlertaDocumentos] = useState<string>();
  const [reconfirmar, setReconfirmar] = useState(false);
  const [incerto, setIncerto] = useState(false);
  const [falha, setFalha] = useState<unknown>();
  const [registrando, setRegistrando] = useState(false);
  const registroAtual = useRef<AbortController>(null);
  const tituloEtapa = useRef<HTMLHeadingElement>(null);
  const etapaAnterior = useRef(etapa);
  const rendaForm = useForm<z.input<typeof rendaSchema>>({
    defaultValues: { renda: '' },
    resolver: zodResolver(rendaSchema),
    shouldUnregister: false,
  });
  const [tentativaDocumentos, setTentativaDocumentos] = useState(0);
  const botaoEnviar = useRef<HTMLButtonElement>(null);
  const recuperarFocoEnvio = useRef(false);
  const arquivos = useArquivosIniciais(chaveEnvio, (grupo) => {
    setErrosDocumentos((anteriores) => ({
      ...anteriores,
      [grupo + '.referencias']: '',
    }));
  });
  const { simulacao, finalidade } = termos;
  const editar = {
    chaveEnvio,
    finalidade,
    modalidade: simulacao.modalidade,
    valorCentavos: simulacao.valorCentavos,
    parcelas: simulacao.parcelas,
  };

  useEffect(() => () => registroAtual.current?.abort(), []);
  useLayoutEffect(() => {
    if (etapaAnterior.current !== etapa) {
      etapaAnterior.current = etapa;
      tituloEtapa.current?.focus();
    }
  }, [etapa]);

  useLayoutEffect(() => {
    if (registrando || !recuperarFocoEnvio.current) return;
    recuperarFocoEnvio.current = false;
    if (etapa === 3 && document.activeElement === document.body)
      botaoEnviar.current?.focus();
  }, [etapa, registrando]);

  function mudarEtapa(proxima: number) {
    setFalha(undefined);
    setIncerto(false);
    setEtapa(proxima);
  }

  function irParaDocumentos() {
    mudarEtapa(2);
  }

  function revisar() {
    const erros = validarDocumentos(arquivos, tipos);
    setErrosDocumentos(erros);
    if (Object.keys(erros).length) {
      setTentativaDocumentos((tentativa) => tentativa + 1);
      return;
    }
    if (arquivos.ocupado) return;
    setAlertaDocumentos(undefined);
    mudarEtapa(3);
  }

  async function enviar() {
    if (registroAtual.current) return;
    const rendaDeclaradaCentavos = lerCentavos(rendaForm.getValues('renda'));
    const identidade = arquivosEnviados(arquivos.linhas, 'identidade');
    const renda = arquivosEnviados(arquivos.linhas, 'renda');
    if (
      rendaDeclaradaCentavos === undefined ||
      !identidade.length ||
      !renda.length
    )
      return;
    const operacao = new AbortController();
    registroAtual.current = operacao;
    recuperarFocoEnvio.current = document.activeElement === botaoEnviar.current;
    setRegistrando(true);
    setFalha(undefined);
    try {
      const body: components['schemas']['RegistrarSolicitacaoEntrada'] = {
        ...editar,
        versaoModalidade: simulacao.versaoModalidade,
        rendaDeclaradaCentavos,
        identidade: {
          tipo: tipos.identidade as 'RG' | 'CNH',
          referencias: identidade.map((linha) => linha.referencia),
        },
        renda: {
          tipo: tipos.renda as 'HOLERITE' | 'EXTRATO_BANCARIO',
          referencias: renda.map((linha) => linha.referencia),
        },
      };
      const recibo = await registrarPedido(request, body, operacao.signal);
      operacao.signal.throwIfAborted();
      void cache.invalidateQueries({
        queryKey: queryKeys.minhasSolicitacoes({}),
      });
      void cache.invalidateQueries({
        queryKey: queryKeys.solicitacao(recibo.id),
      });
      void navigate(pedido(recibo.id), {
        replace: true,
        state: { protocoloEnviado: recibo.id },
      });
    } catch (erro) {
      if (!operacao.signal.aborted && !isCancellation(erro))
        tratarFalha(erro, {
          identidade: identidade.map((linha) => linha.id),
          renda: renda.map((linha) => linha.id),
        });
    } finally {
      registroAtual.current = null;
      if (!operacao.signal.aborted) setRegistrando(false);
    }
  }

  function tratarFalha(erro: unknown, ids: Record<GrupoInicial, number[]>) {
    if (!(erro instanceof ApiError) || isUncertainWrite(erro)) {
      setIncerto(true);
      return;
    }
    if (erro.status !== 503 && erro.status !== 500) setIncerto(false);
    if (erro.status === 409 && erro.codigo === 'CATALOGO_ALTERADO') {
      const nova = simulacaoCreditoSchema.strip().safeParse(erro.novaSimulacao);
      if (
        !nova.success ||
        nova.data.modalidade !== simulacao.modalidade ||
        nova.data.valorCentavos !== simulacao.valorCentavos ||
        nova.data.parcelas !== simulacao.parcelas ||
        nova.data.versaoModalidade === simulacao.versaoModalidade
      ) {
        setIncerto(true);
        return;
      }
      setTermos({ ...termos, simulacao: nova.data });
      setReconfirmar(true);
      return;
    }
    if (
      (erro.status === 409 && erro.codigo === 'REFERENCIA_EXPIRADA') ||
      (erro.status === 422 && erro.codigo === 'EVIDENCIA_INVALIDA')
    ) {
      arquivos.marcarParaReenvio(
        indicesParaReenvio(
          erro.erros.map((item) => item.campo),
          ids,
        ),
        erro.codigo === 'REFERENCIA_EXPIRADA'
          ? 'Arquivo vencido. Reenvie este arquivo.'
          : 'Reenvie este arquivo.',
      );
      setAlertaDocumentos('Reenvie os arquivos indicados antes de continuar.');
      setEtapa(2);
      return;
    }
    if (erro.status === 422 && erro.codigo === 'MODALIDADE_INDISPONIVEL') {
      void navigate(simular, {
        replace: true,
        state: { ...editar, modalidadeIndisponivel: true },
      });
      return;
    }
    if (erro.status === 409 && erro.codigo === 'CHAVE_REUTILIZADA') {
      void navigate(minhas, {
        replace: true,
        state: { chaveReutilizada: true },
      });
      return;
    }
    if (erro.status === 422 && erro.codigo === 'CAMPO_INVALIDO') {
      const renda = erro.erros.find(
        (item) => item.campo === 'rendaDeclaradaCentavos',
      );
      for (const item of erro.erros.filter((item) =>
        /^(identidade|renda)\./.test(item.campo),
      ))
        setErrosDocumentos((anteriores) => ({
          ...anteriores,
          [item.campo.replace(/\[\d+\]$/, '')]: item.mensagem,
        }));
      if (renda) {
        rendaForm.setError('renda', { message: renda.mensagem });
        setEtapa(1);
      } else if (
        erro.erros.some((item) => /^(identidade|renda)\./.test(item.campo))
      )
        setEtapa(2);
      else {
        setFalha(erro);
        setEtapa(1);
      }
      return;
    }
    setFalha(erro);
  }

  return (
    <div className="nova-solicitacao">
      <h1>{title}</h1>
      <Passos label="Etapas da solicitação" etapas={etapas} atual={etapa} />
      <h2 ref={tituloEtapa} tabIndex={-1}>
        {etapa === 3 ? 'Confira antes de enviar' : etapas[etapa - 1]}
      </h2>
      {etapa === 1 && (
        <>
          <section className="cartao">
            <h3>Crédito simulado</h3>
            <ResumoPares
              itens={[
                {
                  rotulo: termos.nomeModalidade,
                  valor: formatarCentavos(simulacao.valorCentavos),
                },
                {
                  rotulo: formatarPrazo(simulacao.parcelas),
                  valor: `${simulacao.parcelas - 1} × ${formatarCentavos(simulacao.parcelaRegularCentavos)}`,
                },
              ]}
            />
            <Link className="link-toque" to={simular} state={editar}>
              Alterar a simulação
            </Link>
          </section>
          <form
            className="cartao"
            noValidate
            onSubmit={(evento) =>
              void rendaForm.handleSubmit(irParaDocumentos)(evento)
            }
          >
            <Controller
              name="renda"
              control={rendaForm.control}
              render={({ field, fieldState }) => (
                <CampoValor
                  label="Renda mensal líquida"
                  ajuda="O analista vai conferir este valor com o seu comprovante."
                  ref={field.ref}
                  name={field.name}
                  value={field.value}
                  onValueChange={field.onChange}
                  onBlur={field.onBlur}
                  erro={fieldState.error?.message}
                />
              )}
            />
            <Botao type="submit">Continuar</Botao>
          </form>
        </>
      )}
      {etapa === 2 && (
        <>
          <DocumentosIniciais
            arquivos={arquivos}
            tentativa={tentativaDocumentos}
            tipos={tipos}
            erros={errosDocumentos}
            alerta={alertaDocumentos}
            mudarTipo={(grupo, valor) => {
              setTipos({ ...tipos, [grupo]: valor });
              setErrosDocumentos({ ...errosDocumentos, [grupo + '.tipo']: '' });
            }}
          />
          <div className="acoes-pedido">
            <Botao
              variant="secondary"
              disabled={arquivos.ocupado}
              onClick={() => mudarEtapa(1)}
            >
              Voltar
            </Botao>
            <Botao disabled={arquivos.ocupado} onClick={revisar}>
              Continuar
            </Botao>
          </div>
        </>
      )}
      {etapa === 3 && (
        <>
          <RevisaoPedido
            termos={termos}
            renda={lerCentavos(rendaForm.getValues('renda')) ?? 0}
            identidade={arquivosEnviados(arquivos.linhas, 'identidade').length}
            comprovantes={arquivosEnviados(arquivos.linhas, 'renda').length}
            reconfirmar={reconfirmar}
          />
          {incerto && (
            <Aviso variant="warning" title="Não foi possível confirmar o envio">
              <p>Tentar de novo com os mesmos dados não duplica o pedido.</p>
              <div className="links-envio-incerto">
                <Link className="link-toque" to={minhas}>
                  Ver minhas solicitações
                </Link>
                <Link className="link-toque" to={simular} state={editar}>
                  Alterar a simulação
                </Link>
              </div>
            </Aviso>
          )}
          <div className="acoes-pedido">
            <Botao
              variant="secondary"
              disabled={registrando}
              onClick={() => mudarEtapa(2)}
            >
              Voltar
            </Botao>
            <Botao
              ref={botaoEnviar}
              busy={registrando}
              onClick={() => void enviar()}
            >
              {incerto
                ? 'Tentar de novo'
                : reconfirmar
                  ? 'Confirmar e enviar'
                  : 'Enviar solicitação'}
            </Botao>
          </div>
        </>
      )}
      <FalhaApi erro={falha} />
    </div>
  );
}
