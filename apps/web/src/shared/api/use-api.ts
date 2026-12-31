import { createContext, useContext } from 'react';
import type { ApiRequest } from './request';

export const ApiRequestContext = createContext<ApiRequest | null>(null);

export function useApiRequest(): ApiRequest {
  const request = useContext(ApiRequestContext);
  if (!request)
    throw new Error('O cliente da API precisa do contexto da aplicação.');
  return request;
}
