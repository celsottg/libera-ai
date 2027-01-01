import {
  Suspense,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { ApiRequestContext } from '../../shared/api/use-api';
import { Cabecalho, type HeaderLink } from '../../shared/sessao/Cabecalho';
import { SessaoContext } from '../../shared/sessao/sessao-context';
import { useSessao } from '../../shared/sessao/use-sessao';
import { Aviso } from '../../shared/ui/Aviso';
import { Carregando } from '../../shared/ui/Carregando';
import { Sistema } from '../pages/Sistema';
import {
  accessPath,
  canOpen,
  decideRoute,
  findRoute,
  initialPath,
  loginPath,
  pathFor,
  routes,
  routeTitle,
  type Perfil,
  type Usuario,
} from '../routes/model';

function menuLinks(
  perfil: Perfil,
  pathname: string,
  search: string,
): HeaderLink[] {
  const atual = findRoute(pathname);
  const noPedido = atual?.area === 'pedido';
  const links = routes.flatMap((route) =>
    'menu' in route &&
    canOpen(route, perfil) &&
    (perfil !== 'VISITANTE' || route.id === 'entrar')
      ? [
          {
            to:
              route.id === 'entrar' ? accessPath('entrar', search) : route.path,
            label: route.menu,
            secaoAtual:
              noPedido &&
              route.id === (perfil === 'ANALISTA' ? 'fila' : 'minhas'),
            ...(route.id === 'simular'
              ? { state: { novaSimulacao: true } }
              : {}),
          },
        ]
      : [],
  );
  return perfil === 'ANALISTA'
    ? [
        ...links,
        { to: '/api/docs', label: 'Documentação da API', external: true },
      ]
    : links;
}

function homeAddress(usuario: Usuario) {
  return usuario.configurarPergunta
    ? pathFor('primeiro')
    : initialPath(usuario.perfil);
}

export function Raiz({ testPanel }: { testPanel?: ReactNode }) {
  const {
    context,
    data,
    request,
    entrar,
    sair,
    leaving,
    actionsBlocked,
    relerContexto,
    irParaEntrar,
    waitingForLoginRoute,
    activeDestination,
    arrivalNotice,
    accessDenied,
    notice,
  } = useSessao({
    loginAddress: loginPath,
    loginDestination: pathFor('entrar'),
    homeAddress,
  });
  const location = useLocation();
  const main = useRef<HTMLElement>(null);
  const [failedRetries, setFailedRetries] = useState(0);
  const lastView = useRef({ path: location.pathname, title: '', conta: '' });
  const usuario = data?.usuario ?? null;
  const perfil = usuario?.perfil ?? 'VISITANTE';
  const conta = usuario ? `${usuario.perfil}:${usuario.id}` : perfil;
  const home = initialPath(perfil);
  const decision =
    data && !waitingForLoginRoute
      ? decideRoute(location.pathname, location.search, usuario)
      : null;

  let title: string | undefined;
  let content: ReactNode;
  if (!decision) {
    if (context.isPending || context.isFetching || waitingForLoginRoute) {
      content = <Carregando />;
    } else {
      title = 'Serviço indisponível';
      content = (
        <Sistema
          title={title}
          announceFailure={failedRetries > 0}
          onRetry={() => {
            void context.refetch().then(({ isError }) => {
              if (isError) setFailedRetries((count) => count + 1);
            });
          }}
        >
          Não foi possível abrir a aplicação. Tente de novo.
        </Sistema>
      );
    }
  } else if (decision.kind === 'not-found') {
    title = 'Página não encontrada';
    content = (
      <Sistema title={title} destination={home}>
        Confira o endereço ou volte à tela inicial.
      </Sistema>
    );
  } else if (accessDenied === 'pedido') {
    title = 'Sem acesso a este pedido';
    content = (
      <Sistema
        title={title}
        destination={home}
        action={perfil === 'ANALISTA' ? 'Voltar à fila' : 'Minhas solicitações'}
      >
        Você não tem permissão para abrir este pedido.
      </Sistema>
    );
  } else if (decision.kind === 'access-denied' || accessDenied) {
    title = 'Sem acesso';
    content = (
      <Sistema title={title} destination={home}>
        Seu perfil não tem acesso a esta página.
      </Sistema>
    );
  } else if (decision.kind === 'page' && data) {
    title = routeTitle(decision.route, perfil);
    content = (
      <Suspense key={conta} fallback={<Carregando />}>
        <SessaoContext.Provider
          value={{
            contexto: data,
            entrar,
            actionsBlocked,
            relerContexto,
            irParaEntrar,
          }}
        >
          <Outlet context={perfil} />
          {testPanel}
        </SessaoContext.Provider>
      </Suspense>
    );
  }

  useLayoutEffect(() => {
    if (!title) return;
    document.title = `${title} | Libera Aí`;
    const previous = lastView.current;
    lastView.current = { path: location.pathname, title, conta };
    if (
      previous.path !== location.pathname ||
      (previous.title &&
        (previous.title !== title || previous.conta !== conta)) ||
      (failedRetries > 0 && title === 'Serviço indisponível')
    ) {
      main.current?.focus();
    }
  }, [title, location.pathname, conta, failedRetries]);

  if (activeDestination) return <Navigate to={activeDestination} replace />;
  if (decision?.kind === 'redirect' && !accessDenied)
    return <Navigate to={decision.to} replace />;

  return (
    <ApiRequestContext.Provider value={request}>
      <a
        href="#conteudo"
        className="pular-conteudo botao botao-primary"
        onClick={(event) => {
          event.preventDefault();
          main.current?.focus();
        }}
      >
        Pular para o conteúdo
      </a>
      <Cabecalho
        home={usuario?.configurarPergunta ? undefined : home}
        usuario={usuario?.nome}
        onSair={usuario ? () => void sair() : undefined}
        saindo={leaving}
        compact={perfil === 'VISITANTE'}
        onCurrentPage={() => main.current?.focus()}
        links={
          data && !usuario?.configurarPergunta
            ? menuLinks(perfil, location.pathname, location.search)
            : []
        }
      />
      <main
        className={
          decision?.kind === 'page' &&
          ['entrar', 'cadastro', 'recuperar', 'primeiro'].includes(
            decision.route.id,
          )
            ? 'conteudo conteudo-acesso'
            : 'conteudo'
        }
        id="conteudo"
        tabIndex={-1}
        ref={main}
      >
        {arrivalNotice === 'expired' && !waitingForLoginRoute && (
          <Aviso variant="warning" title="Sua sessão expirou">
            Entre de novo para continuar.
          </Aviso>
        )}
        {arrivalNotice && arrivalNotice !== 'expired' && !usuario && (
          <Aviso variant="success" title={arrivalNotice}>
            {arrivalNotice === 'Conta criada'
              ? 'Entre com seu e-mail e senha.'
              : 'Entre com sua nova senha.'}
          </Aviso>
        )}
        {notice && (
          <Aviso variant={notice.variant}>
            <p>{notice.message}</p>
          </Aviso>
        )}
        {content}
      </main>
      <footer className="rodape">
        Projeto acadêmico · use apenas dados fictícios
      </footer>
    </ApiRequestContext.Provider>
  );
}
