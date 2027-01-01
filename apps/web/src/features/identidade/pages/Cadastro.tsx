import { zodResolver } from '@hookform/resolvers/zod';
import { useLayoutEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { isUncertainWrite } from '../../../shared/api/error';
import { useApiRequest } from '../../../shared/api/use-api';
import { formatarCpf } from '../../../shared/lib/cpf';
import { useContextoSessao } from '../../../shared/sessao/sessao-context';
import { Aviso } from '../../../shared/ui/Aviso';
import { CampoTexto } from '../../../shared/ui/CampoTexto';
import { Selecao } from '../../../shared/ui/Selecao';
import { cadastrar } from '../api/comandos';
import { FormularioAcesso } from '../components/FormularioAcesso';
import { useFormularioAcesso } from '../components/use-formulario-acesso';
import { cadastroSchema } from '../model/formularios';

export function Cadastro({ entrar }: { entrar: string }) {
  const request = useApiRequest();
  const { contexto, irParaEntrar } = useContextoSessao();
  const [incerto, setIncerto] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (incerto) heading.current?.focus();
  }, [incerto]);
  const form = useForm({
    shouldFocusError: false,
    resolver: zodResolver(cadastroSchema),
    defaultValues: {
      nome: '',
      email: '',
      cpf: '',
      senha: '',
      pergunta: '',
      resposta: '',
    },
  });
  const errors = form.formState.errors;
  const envio = useFormularioAcesso({
    form,
    fields: ['nome', 'email', 'cpf', 'senha', 'pergunta', 'resposta'],
    async send(data, signal) {
      await cadastrar(request, data, signal);
      signal.throwIfAborted();
      irParaEntrar(entrar, 'Conta criada');
    },
    onFailure(error) {
      if (error.status === 409 && error.codigo === 'CADASTRO_INDISPONIVEL') {
        envio.setMessage(
          'Não foi possível concluir o cadastro com os dados informados.',
        );
        return true;
      }
      if (isUncertainWrite(error)) {
        form.resetField('senha');
        form.resetField('resposta');
        setIncerto(true);
        return true;
      }
      return false;
    },
  });
  const cpf = form.register('cpf');

  return (
    <>
      <div className="grupo">
        <h1 ref={heading} tabIndex={-1}>
          Criar conta
        </h1>
        <p className="texto-suave">
          Use apenas dados fictícios. Nenhum e-mail será enviado.
        </p>
      </div>
      {incerto ? (
        <Aviso variant="warning">
          Não foi possível confirmar o cadastro. Tente entrar mais tarde com seu
          e-mail e senha.
        </Aviso>
      ) : (
        <FormularioAcesso
          {...envio}
          label="Criar conta"
          busyLabel="Criando conta…"
        >
          <CampoTexto
            {...form.register('nome')}
            label="Nome completo"
            autoComplete="name"
            erro={errors.nome?.message}
          />
          <CampoTexto
            {...form.register('email')}
            label="E-mail"
            type="email"
            autoComplete="email"
            erro={errors.email?.message}
          />
          <CampoTexto
            {...cpf}
            label="CPF"
            inputMode="numeric"
            autoComplete="off"
            erro={errors.cpf?.message}
            onBlur={(event) => {
              const value = event.currentTarget.value;
              const formatted = formatarCpf(value.trim());
              if (formatted !== value)
                form.setValue('cpf', formatted, { shouldDirty: true });
              void cpf.onBlur(event);
            }}
          />
          <CampoTexto
            {...form.register('senha', { deps: 'resposta' })}
            label="Senha"
            type="password"
            autoComplete="new-password"
            ajuda="Mínimo de 15 caracteres."
            erro={errors.senha?.message}
          />
          <Selecao
            {...form.register('pergunta')}
            label="Pergunta para recuperar a senha"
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
            ajuda="Você vai precisar dela se esquecer a senha. Não use a própria senha."
            erro={errors.resposta?.message}
          />
        </FormularioAcesso>
      )}
      <p className="texto-suave">
        {!incerto && 'Já tem conta? '}
        <Link to={entrar}>Entrar</Link>
      </p>
    </>
  );
}
