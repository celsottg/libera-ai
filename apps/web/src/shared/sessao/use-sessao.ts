import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  useQuery,
  useQueryClient,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router';
import { createApiRequest, type FailedRequest } from '../api/request';
import { type ApiError, GENERIC_ERROR } from '../api/error';
import { queryKeys, type ApiQueryKey } from '../api/keys';
import { obterContexto, type Contexto, type Usuario } from './contexto';

type Navigation = {
  loginAddress: (path: string) => string;
  homeAddress: (usuario: Usuario) => string;
};

type Notice = {
  key: string;
  account: string | null;
  message: string;
} & ({ variant: 'warning'; csrfVersion: number } | { variant: 'error' });

type AccessDenied = { key: string; account: string | null };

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

export function useSessao({ loginAddress, homeAddress }: Navigation) {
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
  const refreshingActive = useRef(false);
  const [notice, setNotice] = useState<Notice>();
  const [accessDenied, setAccessDenied] = useState<AccessDenied>();
  const [activeDestination, setActiveDestination] = useState<{
    key: string;
    to: string;
  }>();
  const [resolvingActive, setResolvingActive] = useState(false);
  const [expiring, setExpiring] = useState(false);
  const [expiration, setExpiration] = useState<{
    fromKey: string;
    to: string;
  }>();
  const address = location.pathname + location.search;

  useLayoutEffect(() => {
    latestLocation.current = location;
    if (
      expiration &&
      expiration.fromKey !== location.key &&
      expiration.to !== address
    )
      setExpiration(undefined);
  }, [address, expiration, location]);

  const context = useQuery({
    queryKey: queryKeys.contexto(),
    queryFn: async ({ signal }) => {
      const read = expirationRead.current;
      if (read && !read.signal) read.signal = signal;
      const fresh = await obterContexto(signal);
      const current = accountKey(
        cache.getQueryData<Contexto>(queryKeys.contexto())?.usuario,
      );
      const next = accountKey(fresh.usuario);
      // As tentativas da mesma consulta compartilham o sinal. Uma releitura
      // posterior usa outro sinal e volta a confiar na resposta do AP1.
      if (
        read?.signal === signal &&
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

  const handleError = useCallback(
    (failure: ApiError, sent: FailedRequest) => {
      const { key, pathname, search } = latestLocation.current;
      const entry = queryKeys.contexto();
      const current = cache.getQueryData<Contexto>(entry);
      switch (failure.reaction) {
        case 'session-expired': {
          if (expirationRead.current) return;
          expirationRead.current = { account: accountKey(current?.usuario) };
          accountVersion.current += 1;
          discardAccountData(cache);
          setNotice(undefined);
          setExpiring(true);
          const to = loginAddress(pathname + search);
          setExpiration({ fromKey: key, to });
          void Promise.all([
            navigate(to, { replace: true }),
            cache.resetQueries({ queryKey: entry, exact: true }),
          ]).finally(() => {
            expirationRead.current = null;
            setExpiring(false);
          });
          return;
        }
        case 'csrf':
          setNotice({
            key,
            account: accountKey(current?.usuario),
            variant: 'warning',
            csrfVersion: ++csrfNoticeVersion.current,
            message: 'Por segurança, refaça a ação.',
          });
          void cache.refetchQueries(
            { queryKey: entry, exact: true },
            { cancelRefetch: false },
          );
          return;
        case 'session-active': {
          if (refreshingActive.current) return;
          refreshingActive.current = true;
          setResolvingActive(true);
          const warnUnresolved = () =>
            setNotice({
              key,
              account: accountKey(current?.usuario),
              variant: 'error',
              message: GENERIC_ERROR,
            });
          void cache
            .refetchQueries(
              { queryKey: entry, exact: true },
              { cancelRefetch: false, throwOnError: true },
            )
            .then(() => {
              const usuario = cache.getQueryData<Contexto>(entry)?.usuario;
              if (usuario)
                setActiveDestination({ key, to: homeAddress(usuario) });
              else warnUnresolved();
            })
            .catch(warnUnresolved)
            .finally(() => {
              refreshingActive.current = false;
              setResolvingActive(false);
            });
          return;
        }
        case 'access-denied':
          if (sent.requestId) {
            const queryKey = queryKeys.solicitacao(sent.requestId);
            void cache.cancelQueries({ queryKey });
            cache.removeQueries({ queryKey });
          }
          setAccessDenied({ key, account: accountKey(current?.usuario) });
          return;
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
    [cache, homeAddress, loginAddress, navigate],
  );

  const request = useMemo(
    () =>
      createApiRequest({
        getCsrfToken: () =>
          cache.getQueryData<Contexto>(queryKeys.contexto())?.csrfToken,
        onError: handleError,
        onWrite: (keys, startedWithNotice) => {
          setNotice((previous) =>
            previous?.variant === 'warning' &&
            previous.csrfVersion === startedWithNotice
              ? undefined
              : previous,
          );
          invalidateRelated(cache, keys);
        },
        getAccountVersion: () => accountVersion.current,
        getCsrfNoticeVersion: () => csrfNoticeVersion.current,
      }),
    [cache, handleError],
  );

  return {
    context,
    request,
    // O roteador atualiza sua localização antes de o React publicá-la aos guardas.
    // Aguarde a saída da localização original para que a guarda não navegue de novo.
    resolvingActive:
      resolvingActive || expiring || expiration?.fromKey === location.key,
    activeDestination:
      activeDestination?.key === location.key
        ? activeDestination.to
        : undefined,
    sessionExpired: expiration?.to === address,
    accessDenied:
      accessDenied?.key === location.key &&
      accessDenied.account === accountKey(context.data?.usuario),
    notice:
      notice?.key === location.key &&
      notice.account === accountKey(context.data?.usuario)
        ? notice
        : undefined,
  };
}
