import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { Link } from 'react-router';
import { useContextoSessao } from '../../../shared/sessao/sessao-context';
import { CampoTexto } from '../../../shared/ui/CampoTexto';
import { FormularioAcesso } from '../components/FormularioAcesso';
import { useFormularioAcesso } from '../components/use-formulario-acesso';
import { entrarSchema } from '../model/formularios';

type Props = { cadastro: string; recuperar: string };

export function Entrar({ cadastro, recuperar }: Props) {
  const { entrar } = useContextoSessao();
  const form = useForm({
    shouldFocusError: false,
    resolver: zodResolver(entrarSchema),
    defaultValues: { email: '', senha: '' },
  });
  const errors = form.formState.errors;
  const envio = useFormularioAcesso({
    form,
    fields: ['email', 'senha'],
    send: entrar,
    onFailure(error) {
      if (error.status !== 401 || error.codigo !== 'CREDENCIAIS_INVALIDAS')
        return false;
      form.resetField('senha');
      envio.setMessage('E-mail ou senha inválidos');
      envio.focusAfter('senha');
      return true;
    },
  });
  return (
    <>
      <h1>Entrar</h1>
      <FormularioAcesso
        {...envio}
        label="Entrar"
        busyLabel="Entrando…"
        afterButton={
          <Link className="link-acesso" to={recuperar}>
            Esqueci minha senha
          </Link>
        }
      >
        <CampoTexto
          {...form.register('email')}
          label="E-mail"
          type="email"
          autoComplete="username"
          erro={errors.email?.message}
        />
        <CampoTexto
          {...form.register('senha')}
          label="Senha"
          type="password"
          autoComplete="current-password"
          erro={errors.senha?.message}
        />
      </FormularioAcesso>
      <p className="texto-suave">
        Ainda não tem conta? <Link to={cadastro}>Criar conta</Link>
      </p>
    </>
  );
}
