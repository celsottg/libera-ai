import type { ApiIntent } from '../src/shared/api/request';
import { queryKeys } from '../src/shared/api/keys';

const valid: ApiIntent = {
  reler: [queryKeys.solicitacao('1042'), queryKeys.fila({})],
};
// @ts-expect-error A single query key is not a list of query keys.
const single: ApiIntent = { reler: queryKeys.fila({}) };
// @ts-expect-error Arbitrary text is not a query key.
const texts: ApiIntent = { reler: ['fila', 'pedido'] };
void [valid, single, texts];
