import { Suspense, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { ApiRequestContext } from '../../shared/api/use-api';
import { Cabecalho, type HeaderLink } from '../../shared/sessao/Cabecalho';
import { useSessao } from '../../shared/sessao/use-sessao';
import { Aviso } from '../../shared/ui/Aviso';
import { Carregando } from '../../shared/ui/Carregando';
import { Sistema } from '../pages/Sistema';
import {
  canOpen,
  decideRoute,
  initialPath,
  loginPath,
  pathFor,
  routes,
  routeTitle,
  type Perfil,
  type Usuario,
} from '../routes/model';

function menuLinks(perfil: Perfil): HeaderLink[] {
  const links = routes.flatMap((route) =>
    'menu' in route &&
    canOpen(route, perfil) &&
    (perfil !== 'VISITANTE' || route.id === 'entrar')
      ? [{ to: route.path, label: route.menu }]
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
    request,
    resolvingActive,
    activeDestination,
    sessionExpired,
    accessDenied,
    notice,
  } = useSessao({ loginAddress: loginPath, homeAddress });
  const location = useLocation();
  const main = useRef<HTMLElement>(null);
  const lastView = useRef({ path: location.pathname, title: '', conta: '' });
  const usuario = context.data?.usuario ?? null;
  const perfil = usuario?.perfil ?? 'VISITANTE';
  const conta = usuario ? `${usuario.perfil}:${usuario.id}` : perfil;
  const home = initialPath(perfil);
  const decision =
    context.data && !resolvingActive
      ? decideRoute(location.pathname, location.search, usuario)
      : null;

  let title: string | undefined;
  let content: ReactNode;
  if (!decision) {
    if (context.isPending || context.isFetching || resolvingActive) {
      content = <Carregando />;
    } else {
      title = 'Serviço indisponível';
      content = (
        <Sistema title={title} onRetry={() => void context.refetch()}>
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
  } else if (decision.kind === 'access-denied' || accessDenied) {
    title = 'Sem acesso';
    content = (
      <Sistema title={title} destination={home}>
        Seu perfil não tem acesso a esta página.
      </Sistema>
    );
  } else if (decision.kind === 'page') {
    title = routeTitle(decision.route, perfil);
    content = (
      <Suspense key={conta} fallback={<Carregando />}>
        <Outlet context={perfil} />
        {testPanel}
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
      (previous.title && (previous.title !== title || previous.conta !== conta))
    ) {
      main.current?.focus();
    }
  }, [title, location.pathname, conta]);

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
        home={usuario?.configurarPergunta ? pathFor('primeiro') : home}
        usuario={usuario?.nome}
        compact={perfil === 'VISITANTE'}
        onCurrentPage={() => main.current?.focus()}
        links={
          context.data && !usuario?.configurarPergunta ? menuLinks(perfil) : []
        }
      />
      <main className="conteudo" id="conteudo" tabIndex={-1} ref={main}>
        {sessionExpired && !resolvingActive && (
          <Aviso variant="warning" title="Sua sessão expirou">
            Entre de novo para continuar.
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
