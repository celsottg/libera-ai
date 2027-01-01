import { zodResolver } from '@hookform/resolvers/zod';
import { useLayoutEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { ApiError, isUncertainWrite } from '../../../shared/api/error';
import { useApiRequest } from '../../../shared/api/use-api';
import { useContextoSessao } from '../../../shared/sessao/sessao-context';
import { Aviso } from '../../../shared/ui/Aviso';
import { Botao } from '../../../shared/ui/Botao';
import { CampoTexto } from '../../../shared/ui/CampoTexto';
import { Selecao } from '../../../shared/ui/Selecao';
import { configurarPergunta } from '../api/comandos';
import { FormularioAcesso } from '../components/FormularioAcesso';
import { useFormularioAcesso } from '../components/use-formulario-acesso';
import { perguntaSchema } from '../model/formularios';

type Resultado = 'salva' | 'configurada' | 'incerto';
const avisos: Record<Resultado, string> = {
  salva: 'Sua pergunta foi salva, mas não foi possível continuar.',
  configurada:
    'Sua pergunta já está configurada, mas não foi possível continuar.',
  incerto: 'Não foi possível confirmar se sua pergunta foi configurada.',
};

export function PrimeiroAcesso() {
  const request = useApiRequest();
  const { contexto, relerContexto, actionsBlocked } = useContextoSessao();
  const [resultadoPendente, setResultadoPendente] = useState<Resultado>();
  const [retrying, setRetrying] = useState(false);
  const retryInFlight = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const retryButton = useRef<HTMLButtonElement>(null);
  const restoreRetryFocus = useRef(false);
  useLayoutEffect(() => {
    if (retrying) return;
    if (restoreRetryFocus.current) {
      restoreRetryFocus.current = false;
      (retryButton.current ?? heading.current)?.focus();
    } else if (resultadoPendente) heading.current?.focus();
  }, [resultadoPendente, retrying]);
  const form = useForm({
    shouldFocusError: false,
    resolver: zodResolver(perguntaSchema),
    defaultValues: { pergunta: '', resposta: '' },
  });
  const errors = form.formState.errors;
  const envio = useFormularioAcesso({
    form,
    fields: ['pergunta', 'resposta'],
    async send(data, signal) {
      let result: Resultado = 'salva';
      try {
        await configurarPergunta(request, data, signal);
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
        if (error.status === 409 && error.codigo === 'PERGUNTA_CONFIGURADA')
          result = 'configurada';
        else if (isUncertainWrite(error)) result = 'incerto';
        else throw error;
      }
      signal.throwIfAborted();
      const fresh = await relerContexto().catch(() => undefined);
      signal.throwIfAborted();
      if (fresh && !fresh.usuario?.configurarPergunta) return;
      if (result === 'incerto' && fresh) {
        envio.setMessage(
          'A pergunta ainda está pendente. Tente salvar de novo.',
        );
        return;
      }
      if (result !== 'incerto') form.resetField('resposta');
      setResultadoPendente(result);
    },
  });

  async function tentarDeNovo() {
    if (retryInFlight.current) return;
    retryInFlight.current = true;
    restoreRetryFocus.current = true;
    setRetrying(true);
    try {
      const fresh = await relerContexto().catch(() => undefined);
      if (
        resultadoPendente === 'incerto' &&
        fresh?.usuario?.configurarPergunta
      ) {
        setResultadoPendente(undefined);
        envio.setMessage(
          'A pergunta ainda está pendente. Tente salvar de novo.',
        );
      }
    } finally {
      retryInFlight.current = false;
      setRetrying(false);
    }
  }

  return (
    <>
      <div className="grupo">
        <h1 ref={heading} tabIndex={-1}>
          Configure sua pergunta de recuperação
        </h1>
        <p>
          É necessário antes de usar a fila. A pergunta permite redefinir a
          senha sem envio de e-mail e só pode ser definida uma vez.
        </p>
      </div>
      {resultadoPendente ? (
        <div className="grupo">
          {!retrying && (
            <Aviso variant="error">{avisos[resultadoPendente]}</Aviso>
          )}
          <Botao
            ref={retryButton}
            className="acao-acesso"
            variant="text"
            busy={retrying}
            busyLabel="Consultando…"
            disabled={actionsBlocked}
            onClick={() => void tentarDeNovo()}
          >
            Tentar de novo
          </Botao>
        </div>
      ) : (
        <FormularioAcesso
          {...envio}
          label="Salvar e continuar"
          busyLabel="Salvando…"
        >
          <Selecao
            {...form.register('pergunta')}
            label="Pergunta"
            opcoes={contexto.perguntas.map(({ codigo, texto }) => ({
              value: codigo,
              label: texto,
            }))}
            erro={errors.pergunta?.message}
          />
          <CampoTexto
            {...form.register('resposta')}
            label="Resposta"
            autoComplete="off"
            ajuda="Use uma resposta fictícia, diferente da senha."
            erro={errors.resposta?.message}
          />
        </FormularioAcesso>
      )}
    </>
  );
}
