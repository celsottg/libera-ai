import { zodResolver } from '@hookform/resolvers/zod';
import { useLayoutEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { isUncertainWrite } from '../../../shared/api/error';
import { useApiRequest } from '../../../shared/api/use-api';
import { useContextoSessao } from '../../../shared/sessao/sessao-context';
import { Aviso } from '../../../shared/ui/Aviso';
import { Botao } from '../../../shared/ui/Botao';
import { CampoTexto } from '../../../shared/ui/CampoTexto';
import { Passos } from '../../../shared/ui/Passos';
import {
  iniciarRecuperacao,
  redefinirSenha,
  validarResposta,
  type Autorizacao,
  type Tentativa,
} from '../api/comandos';
import { FormularioAcesso } from '../components/FormularioAcesso';
import { useFormularioAcesso } from '../components/use-formulario-acesso';
import {
  emailRecuperacaoSchema,
  redefinirSchema,
  respostaRecuperacaoSchema,
} from '../model/formularios';

type Passo =
  | { numero: 1; aviso?: string }
  | { numero: 2; tentativa: Tentativa }
  | { numero: 3; tentativa: string; autorizacao: Autorizacao };

type Voltar = (aviso?: string) => void;
const prazoTerminou = 'O prazo terminou. Comece de novo.';
const novaRecuperacao = 'Inicie uma nova recuperação.';
const titulos = [
  'Esqueci minha senha',
  'Responda à pergunta',
  'Crie uma nova senha',
];

export function RecuperarSenha({ entrar }: { entrar: string }) {
  const [passo, setPasso] = useState<Passo>({ numero: 1 });
  const [email, setEmail] = useState('');
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(passo.numero);
  useLayoutEffect(() => {
    if (passo.numero !== previous.current) heading.current?.focus();
    previous.current = passo.numero;
  }, [passo.numero]);

  const voltar: Voltar = (aviso) => setPasso({ numero: 1, aviso });

  return (
    <>
      <Passos
        label="Etapas da recuperação"
        etapas={['E-mail', 'Pergunta', 'Nova senha']}
        atual={passo.numero}
      />
      <div className="grupo">
        <h1 ref={heading} tabIndex={-1}>
          {titulos[passo.numero - 1]}
        </h1>
        {passo.numero === 1 && (
          <p>Informe o e-mail da conta para ver sua pergunta de recuperação.</p>
        )}
        {passo.numero === 3 && (
          <p>
            Resposta correta. Escolha uma nova senha para entrar no Libera Aí.
          </p>
        )}
      </div>
      {passo.numero === 1 && (
        <>
          {passo.aviso && <Aviso variant="warning">{passo.aviso}</Aviso>}
          <Identificar
            email={email}
            onStart={() => {
              if (passo.aviso) voltar();
            }}
            avancar={(valor, tentativa) => {
              setEmail(valor);
              setPasso({ numero: 2, tentativa });
            }}
          />
          <p className="texto-suave">
            <Link to={entrar}>Voltar para Entrar</Link>
          </p>
        </>
      )}
      {passo.numero === 2 && (
        <Responder
          tentativa={passo.tentativa}
          voltar={voltar}
          avancar={(autorizacao) =>
            setPasso({
              numero: 3,
              tentativa: passo.tentativa.tentativa,
              autorizacao,
            })
          }
        />
      )}
      {passo.numero === 3 && (
        <Redefinir
          tentativa={passo.tentativa}
          autorizacao={passo.autorizacao.autorizacao}
          entrar={entrar}
          voltar={voltar}
        />
      )}
    </>
  );
}

function Identificar({
  email,
  avancar,
  onStart,
}: {
  email: string;
  avancar: (email: string, tentativa: Tentativa) => void;
  onStart: () => void;
}) {
  const request = useApiRequest();
  const form = useForm({
    shouldFocusError: false,
    resolver: zodResolver(emailRecuperacaoSchema),
    defaultValues: { email },
  });
  const envio = useFormularioAcesso({
    form,
    fields: ['email'],
    onStart,
    async send(dados, signal) {
      const tentativa = await iniciarRecuperacao(request, dados, signal);
      signal.throwIfAborted();
      avancar(dados.email, tentativa);
    },
  });
  return (
    <FormularioAcesso {...envio} label="Continuar" busyLabel="Consultando…">
      <CampoTexto
        {...form.register('email')}
        label="E-mail cadastrado"
        type="email"
        autoComplete="email"
        erro={form.formState.errors.email?.message}
      />
    </FormularioAcesso>
  );
}

function Responder({
  tentativa,
  voltar,
  avancar,
}: {
  tentativa: Tentativa;
  voltar: Voltar;
  avancar: (autorizacao: Autorizacao) => void;
}) {
  const request = useApiRequest();
  const { contexto } = useContextoSessao();
  const pergunta = contexto.perguntas.find(
    ({ codigo }) => codigo === tentativa.pergunta,
  );
  const form = useForm({
    shouldFocusError: false,
    resolver: zodResolver(respostaRecuperacaoSchema),
    defaultValues: { resposta: '' },
  });
  const prazoPassou = () => Date.parse(tentativa.expiraEm) <= Date.now();
  const envio = useFormularioAcesso({
    form,
    fields: ['resposta'],
    async send(dados, signal) {
      const resultado = await validarResposta(
        request,
        { tentativa: tentativa.tentativa, ...dados },
        signal,
      );
      signal.throwIfAborted();
      avancar(resultado);
    },
    onFailure(error) {
      if (error.status === 422 && error.codigo === 'TENTATIVA_INVALIDA') {
        if (prazoPassou()) voltar(prazoTerminou);
        else {
          form.resetField('resposta');
          envio.setMessage('Não foi possível confirmar a resposta.');
          envio.focusAfter('resposta');
        }
        return true;
      }
      if (isUncertainWrite(error)) {
        voltar('Não foi possível confirmar. Comece de novo.');
        return true;
      }
      return false;
    },
    onWaitEnd() {
      if (prazoPassou()) voltar(prazoTerminou);
    },
  });

  return (
    <FormularioAcesso
      {...envio}
      label="Verificar resposta"
      busyLabel="Verificando…"
      afterButton={
        <Botao className="acao-acesso" variant="text" onClick={() => voltar()}>
          Voltar ao e-mail
        </Botao>
      }
    >
      <CampoTexto
        {...form.register('resposta')}
        label={pergunta?.texto ?? 'Pergunta de recuperação'}
        autoComplete="off"
        placeholder="Sua resposta"
        erro={form.formState.errors.resposta?.message}
      />
    </FormularioAcesso>
  );
}

function Redefinir({
  tentativa,
  autorizacao,
  entrar,
  voltar,
}: {
  tentativa: string;
  autorizacao: string;
  entrar: string;
  voltar: Voltar;
}) {
  const request = useApiRequest();
  const { irParaEntrar } = useContextoSessao();
  const form = useForm({
    shouldFocusError: false,
    resolver: zodResolver(redefinirSchema),
    defaultValues: { novaSenha: '', confirmacaoSenha: '' },
  });
  const errors = form.formState.errors;
  const envio = useFormularioAcesso({
    form,
    fields: ['novaSenha', 'confirmacaoSenha'],
    async send(dados, signal) {
      await redefinirSenha(
        request,
        { tentativa, autorizacao, ...dados },
        signal,
      );
      signal.throwIfAborted();
      irParaEntrar(entrar, 'Senha redefinida');
    },
    onFailure(error) {
      if (error.status === 422 && error.codigo === 'SENHAS_DIVERGENTES') {
        form.setError('confirmacaoSenha', {
          type: 'api',
          message: 'As senhas devem ser iguais.',
        });
        envio.focusAfter('confirmacaoSenha');
        return true;
      }
      if (error.status === 422 && error.codigo === 'AUTORIZACAO_INVALIDA') {
        voltar(novaRecuperacao);
        return true;
      }
      if (
        error.status === 400 ||
        error.status === 403 ||
        error.status === 415 ||
        error.reaction === 'session-active' ||
        error.reaction === 'invalid-fields'
      )
        return false;
      voltar(`Não foi possível confirmar a alteração. ${novaRecuperacao}`);
      return true;
    },
  });

  return (
    <FormularioAcesso
      {...envio}
      label="Salvar nova senha"
      busyLabel="Salvando…"
      afterButton={
        <Botao className="acao-acesso" variant="text" onClick={() => voltar()}>
          Cancelar
        </Botao>
      }
    >
      <CampoTexto
        {...form.register('novaSenha', { deps: 'confirmacaoSenha' })}
        label="Nova senha"
        type="password"
        autoComplete="new-password"
        ajuda="Mínimo de 15 caracteres."
        erro={errors.novaSenha?.message}
      />
      <CampoTexto
        {...form.register('confirmacaoSenha')}
        label="Confirme a nova senha"
        type="password"
        autoComplete="new-password"
        erro={errors.confirmacaoSenha?.message}
      />
    </FormularioAcesso>
  );
}
