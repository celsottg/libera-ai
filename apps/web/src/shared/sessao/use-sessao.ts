import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router';
import {
  createApiRequest,
  invalidResponse,
  type FailedRequest,
} from '../api/request';
import {
  ApiError,
  GENERIC_ERROR,
  isCancellation,
  isUncertainWrite,
} from '../api/error';
import { queryKeys, type ApiQueryKey } from '../api/keys';
import { descartarPedido } from '../api/query-client';
import {
  lerLogin,
  obterContexto,
  type Contexto,
  type LoginEntrada,
  type Usuario,
} from './contexto';

type Navigation = {
  loginAddress: (path: string) => string;
  loginDestination: string;
  homeAddress: (usuario: Usuario) => string;
};

type Notice = {
  key: string;
  account: string | null;
  message: string;
} & ({ variant: 'warning'; csrfVersion: number } | { variant: 'error' });

type AccessDenied = {
  key: string;
  account: string | null;
  tipo: 'pedido' | 'pagina';
};
type ActiveRead = { data: Contexto | undefined };
type Departure = { completion?: Promise<unknown> };
export type LoginNotice = 'Conta criada' | 'Senha redefinida';
type Arrival = { fromKey: string; to: string; notice: LoginNotice | 'expired' };

const contextFilter = { queryKey: queryKeys.contexto(), exact: true };

function discardAccountData(cache: QueryClient) {
  const filter = {
    predicate: (query: { queryKey: QueryKey }) =>
      query.queryKey[0] !== 'contexto',
  };
  void cache.cancelQueries(filter);
  cache.removeQueries(filter);
  cache.getMutationCache().clear();
}

function invalidateRelated(cache: QueryClient, keys: readonly ApiQueryKey[]) {
  for (const queryKey of keys) void cache.invalidateQueries({ queryKey });
}

function accountKey(usuario: Usuario | null | undefined) {
  return usuario ? `${usuario.perfil}:${usuario.id}` : null;
}

export function useSessao({
  loginAddress,
  loginDestination,
  homeAddress,
}: Navigation) {
  const cache = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const latestLocation = useRef(location);
  const accountVersion = useRef(0);
  const csrfNoticeVersion = useRef(0);
  const expirationRead = useRef<{
    account: string | null;
    signal?: AbortSignal;
  } | null>(null);
  const activeRead = useRef<ActiveRead | null>(null);
  const departure = useRef<Departure | null>(null);
  const loginInFlight = useRef(false);
  const [notice, setNotice] = useState<Notice>();
  const [accessDenied, setAccessDenied] = useState<AccessDenied>();
  const [activeDestination, setActiveDestination] = useState<{
    key: string;
    to: string;
  }>();
  const [resolvingActive, setResolvingActive] = useState<ActiveRead | null>(
    null,
  );
  const [expiring, setExpiring] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [resettingLogout, setResettingLogout] = useState(false);
  const [logoutFromKey, setLogoutFromKey] = useState<string>();
  const [entering, setEntering] = useState(false);
  const [csrfReadVersion, setCsrfReadVersion] = useState<number>();
  const [arrival, setArrival] = useState<Arrival>();
  const address = location.pathname + location.search;

  useLayoutEffect(() => {
    latestLocation.current = location;
    if (logoutFromKey && logoutFromKey !== location.key)
      setLogoutFromKey(undefined);
    if (arrival && arrival.fromKey !== location.key && arrival.to !== address)
      setArrival(undefined);
    if (accessDenied && accessDenied.key !== location.key)
      setAccessDenied(undefined);
  }, [accessDenied, address, arrival, location, logoutFromKey]);

  const context = useQuery({
    queryKey: contextFilter.queryKey,
    queryFn: async ({ signal }) => {
      const read = expirationRead.current;
      if (read && !read.signal) read.signal = signal;
      const fresh = await obterContexto(signal);
      signal.throwIfAborted();

      const current = accountKey(
        cache.getQueryData<Contexto>(contextFilter.queryKey)?.usuario,
      );
      const next = accountKey(fresh.usuario);
      // As tentativas da mesma consulta compartilham o sinal.
      if (
        read &&
        read === expirationRead.current &&
        read.signal === signal &&
        next !== null &&
        (read.account === null || next === read.account)
      ) {
        return { ...fresh, usuario: null };
      }
      if (current !== next) {
        accountVersion.current += 1;
        discardAccountData(cache);
      }
      return fresh;
    },
  });

  const refetch = context.refetch;
  const relerContexto = useCallback(async () => {
    // Inclusive quando a consulta anterior ainda não publicou os primeiros dados.
    void cache.cancelQueries(contextFilter);
    return (await refetch({ throwOnError: true })).data;
  }, [cache, refetch]);

  const clearSessionEffects = useCallback(() => {
    accountVersion.current += 1;
    expirationRead.current = null;
    activeRead.current = null;
    discardAccountData(cache);
    setResolvingActive(null);
    setActiveDestination(undefined);
    setExpiring(false);
    setArrival(undefined);
    setNotice(undefined);
    setCsrfReadVersion(undefined);
    setAccessDenied(undefined);
  }, [cache]);

  const finishLogout = useCallback(
    (current: Departure) => {
      if (!current.completion) {
        setLogoutFromKey(latestLocation.current.key);
        setResettingLogout(true);
        clearSessionEffects();
        // resetQueries remove o usuário mesmo se a nova leitura falhar.
        const refresh = cache.resetQueries(contextFilter);
        current.completion = Promise.all([
          refresh,
          navigate(loginDestination, { replace: true }),
        ]).finally(() => setResettingLogout(false));
      }
      return current.completion;
    },
    [cache, clearSessionEffects, loginDestination, navigate],
  );

  useLayoutEffect(() => {
    if (departure.current && context.data?.usuario === null)
      void finishLogout(departure.current);
  }, [context.data, finishLogout]);

  const handleError = useCallback(
    (failure: ApiError, sent: FailedRequest) => {
      const { key, pathname, search } = latestLocation.current;
      const current = cache.getQueryData<Contexto>(contextFilter.queryKey);
      const reaction =
        failure.status === 403 &&
        sent.pedidoProtegido &&
        failure.reaction !== 'csrf'
          ? 'access-denied'
          : failure.reaction;
      switch (reaction) {
        case 'session-expired': {
          if (departure.current) {
            void finishLogout(departure.current);
            return;
          }
          if (expirationRead.current) return;
          const read = { account: accountKey(current?.usuario) };
          expirationRead.current = read;
          accountVersion.current += 1;
          discardAccountData(cache);
          setNotice(undefined);
          setExpiring(true);
          const to = loginAddress(pathname + search);
          setArrival({ fromKey: key, to, notice: 'expired' });
          void Promise.all([
            navigate(to, { replace: true }),
            cache.resetQueries(contextFilter),
          ]).finally(() => {
            if (expirationRead.current === read) {
              expirationRead.current = null;
              setExpiring(false);
            }
          });
          return;
        }
        case 'csrf': {
          const version = ++csrfNoticeVersion.current;
          if (sent.mostrarAvisoCsrf !== false) {
            setNotice({
              key,
              account: accountKey(current?.usuario),
              variant: 'warning',
              csrfVersion: version,
              message: 'Por segurança, refaça a ação.',
            });
          }
          if (sent.sessionWrite !== 'logout') {
            setCsrfReadVersion(version);
            void relerContexto()
              .catch(() => undefined)
              .finally(() => {
                setCsrfReadVersion((pending) =>
                  pending === version ? undefined : pending,
                );
              });
          }
          return;
        }
        case 'session-active': {
          if (activeRead.current) return;
          const read = { data: current };
          activeRead.current = read;
          setResolvingActive(read);
          const warnUnresolved = () => {
            if (activeRead.current !== read) return;
            setNotice({
              key,
              account: accountKey(current?.usuario),
              variant: 'error',
              message: GENERIC_ERROR,
            });
          };
          void relerContexto()
            .then((fresh) => {
              if (activeRead.current !== read) return;
              if (fresh?.usuario)
                setActiveDestination({ key, to: homeAddress(fresh.usuario) });
              else warnUnresolved();
            })
            .catch(warnUnresolved)
            .finally(() => {
              if (activeRead.current === read) {
                activeRead.current = null;
                setResolvingActive(null);
              }
            });
          return;
        }
        case 'access-denied': {
          if (sent.requestId) descartarPedido(cache, sent.requestId);
          const noPedido =
            sent.pedidoProtegido &&
            sent.requestId !== undefined &&
            pathname.startsWith('/solicitacoes/') &&
            pathname.split('/')[2] === sent.requestId;
          if (noPedido || sent.pathname === pathname)
            setAccessDenied({
              key,
              account: accountKey(current?.usuario),
              tipo: noPedido ? 'pedido' : 'pagina',
            });
          return;
        }
        case 'unsupported-type':
        case 'invalid-request':
          console.warn('Falha de requisição à API.', {
            status: failure.status,
            codigo: failure.codigo,
          });
          return;
      }
      if (sent.reler && (failure.status === 404 || failure.status === 409))
        invalidateRelated(cache, sent.reler);
    },
    [cache, finishLogout, homeAddress, loginAddress, navigate, relerContexto],
  );

  const request = useMemo(
    () =>
      createApiRequest({
        getCsrfToken: () =>
          cache.getQueryData<Contexto>(contextFilter.queryKey)?.csrfToken,
        onError: handleError,
        onWriteStart: (startedWithNotice) => {
          setNotice((previous) =>
            previous?.variant === 'warning' &&
            previous.csrfVersion === startedWithNotice
              ? undefined
              : previous,
          );
        },
        onWrite: (keys) => invalidateRelated(cache, keys),
        getAccountVersion: () => accountVersion.current,
        getCsrfNoticeVersion: () => csrfNoticeVersion.current,
        getPathname: () => latestLocation.current.pathname,
      }),
    [cache, handleError],
  );

  async function entrar(body: LoginEntrada) {
    if (loginInFlight.current || departure.current) return;
    loginInFlight.current = true;
    setEntering(true);
    const version = accountVersion.current;
    try {
      const data = await request(
        async (api, options) => {
          const result = await api.POST('/sessao', { ...options, body });
          if (result.response.status !== 200)
            throw invalidResponse(result.response.status);
          return { ...result, data: lerLogin(result.data) };
        },
        { sessionWrite: 'login' },
      );

      if (version !== accountVersion.current) {
        clearSessionEffects();
        await cache.resetQueries(contextFilter);
        return;
      }
      void cache.cancelQueries(contextFilter);
      const previous = cache.getQueryData<Contexto>(contextFilter.queryKey);
      if (previous) {
        clearSessionEffects();
        cache.setQueryData(contextFilter.queryKey, { ...previous, ...data });
      } else {
        clearSessionEffects();
        await cache.resetQueries(contextFilter);
      }
    } catch (error) {
      if (error instanceof ApiError && isUncertainWrite(error)) {
        if (version !== accountVersion.current) {
          clearSessionEffects();
          await cache.resetQueries(contextFilter);
          return;
        }
        const fresh = await relerContexto().catch(() => undefined);
        if (fresh?.usuario) {
          clearSessionEffects();
          return;
        }
      }
      throw error;
    } finally {
      loginInFlight.current = false;
      setEntering(false);
    }
  }

  async function sair() {
    if (departure.current || loginInFlight.current) return;
    const closing: Departure = {};
    departure.current = closing;
    setLeaving(true);
    setNotice(undefined);
    try {
      await request(
        async (api, options) => {
          const result = await api.DELETE('/sessao', options);
          if (result.response.status !== 204)
            throw invalidResponse(result.response.status);
          return result;
        },
        { sessionWrite: 'logout' },
      );
      await finishLogout(closing);
    } catch (error) {
      if (closing.completion) return;
      const csrf = error instanceof ApiError && error.reaction === 'csrf';
      if (csrf || (error instanceof ApiError && isUncertainWrite(error))) {
        const fresh = await relerContexto().catch(() => undefined);
        if (fresh?.usuario === null) await finishLogout(closing);
      }
      if (!closing.completion && !csrf && !isCancellation(error)) {
        setNotice({
          key: latestLocation.current.key,
          account: accountKey(
            cache.getQueryData<Contexto>(contextFilter.queryKey)?.usuario,
          ),
          variant: 'error',
          message: 'Não foi possível sair. Tente de novo.',
        });
      }
    } finally {
      if (closing.completion) await closing.completion;
      departure.current = null;
      setLeaving(false);
    }
  }

  function irParaEntrar(to: string, loginNotice: LoginNotice) {
    if (loginNotice === 'Senha redefinida') {
      void cache.cancelQueries(contextFilter);
      clearSessionEffects();
    }
    setArrival({
      fromKey: latestLocation.current.key,
      to,
      notice: loginNotice,
    });
    void navigate(to, { replace: true });
  }

  const data = resettingLogout
    ? undefined
    : resolvingActive
      ? resolvingActive.data
      : context.data;
  const arrivalNotice = arrival?.to === address ? arrival.notice : undefined;
  return {
    context,
    data,
    request,
    relerContexto,
    entrar,
    sair,
    irParaEntrar,
    leaving,
    actionsBlocked:
      Boolean(resolvingActive) ||
      entering ||
      leaving ||
      csrfReadVersion !== undefined,
    // A guarda aguarda a navegação sem retorno quando a sessão termina.
    waitingForLoginRoute:
      expiring ||
      resettingLogout ||
      logoutFromKey === location.key ||
      (arrival?.notice === 'expired' && arrival.fromKey === location.key) ||
      (leaving && !data?.usuario && location.pathname !== loginDestination),
    activeDestination:
      activeDestination?.key === location.key
        ? activeDestination.to
        : undefined,
    arrivalNotice,
    accessDenied:
      accessDenied?.key === location.key &&
      accessDenied.account === accountKey(data?.usuario)
        ? accessDenied.tipo
        : undefined,
    notice:
      notice?.key === location.key &&
      notice.account === accountKey(data?.usuario)
        ? notice
        : undefined,
  };
}
