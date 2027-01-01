import { QueryClient } from '@tanstack/react-query';
import { ApiError } from './error';
import { queryKeys } from './keys';

export function descartarPedido(cache: QueryClient, id: string) {
  const queryKey = queryKeys.solicitacao(id);
  void cache.cancelQueries({ queryKey });
  cache.removeQueries({ queryKey });
}

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        networkMode: 'always',
        retry: (failures, error) =>
          failures < 1 && error instanceof ApiError && error.kind === 'network',
        retryDelay: 250,
        refetchOnWindowFocus: true,
        refetchInterval: false,
      },
      mutations: { networkMode: 'always', retry: false },
    },
  });
}
