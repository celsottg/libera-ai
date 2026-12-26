import createClient, { type ClientOptions } from 'openapi-fetch';
import type { paths } from './schema';

export type { components, operations, paths } from './schema';
export { paraFormData } from './form-data';

export function createApiClient(options: ClientOptions = {}) {
  return createClient<paths>({ baseUrl: '/api/v1', ...options });
}
