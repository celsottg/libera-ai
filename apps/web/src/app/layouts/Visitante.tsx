import { useLocation } from 'react-router';
import { Cadastro } from '../../features/identidade/pages/Cadastro';
import { Entrar } from '../../features/identidade/pages/Entrar';
import { RecuperarSenha } from '../../features/identidade/pages/RecuperarSenha';
import { Inicio } from '../pages/Inicio';
import { accessPath, type AppRoute } from '../routes/model';

export default function Visitante({ route }: { route: AppRoute }) {
  const { search } = useLocation();
  if (route.id === 'inicio') return <Inicio />;
  if (route.id === 'entrar')
    return (
      <Entrar
        cadastro={accessPath('cadastro', search)}
        recuperar={accessPath('recuperar', search)}
      />
    );
  if (route.id === 'cadastro')
    return <Cadastro entrar={accessPath('entrar', search)} />;
  return <RecuperarSenha entrar={accessPath('entrar', search)} />;
}
