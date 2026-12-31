import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ESLint } from 'eslint';

const eslint = new ESLint();
async function check(filePath, code, forbidden) {
  assert.equal(
    await eslint.isPathIgnored(filePath),
    false,
    `Arquivo ignorado: ${filePath}`,
  );
  const results = await eslint.lintText(code, { filePath, warnIgnored: true });
  assert.equal(results.length, 1, `Arquivo sem resultado: ${filePath}`);
  const [result] = results;
  const details = JSON.stringify(result.messages);
  assert.equal(result.fatalErrorCount, 0, details);
  assert.equal(
    result.messages.some((message) => message.ruleId === null),
    false,
    details,
  );
  const errors = result.messages.filter((message) => message.severity === 2);
  if (forbidden) {
    assert.ok(
      errors.some((message) => message.ruleId === 'architecture/boundaries'),
      details,
    );
  } else {
    assert.equal(errors.length, 0, details);
  }
}
const cases = [
  [
    'tela não usa localStorage com asserção de tipo',
    'apps/web/src/app/example.ts',
    "export const valor = (window as Window).localStorage.getItem('sessao');",
    true,
  ],
  [
    'tela não usa localStorage com asserção não nula',
    'apps/web/src/app/example.ts',
    "export const valor = window!.localStorage.getItem('sessao');",
    true,
  ],
  [
    'tela não usa fetch com asserção de tipo',
    'apps/web/src/app/example.ts',
    "export const valor = (window as Window).fetch('/api/v1/contexto');",
    true,
  ],
  [
    'tela não usa fetch com asserção não nula',
    'apps/web/src/app/example.ts',
    "export const valor = window!.fetch('/api/v1/contexto');",
    true,
  ],

  [
    'tela não usa localStorage global',
    'apps/web/src/features/credito/pages/example.ts',
    "export const load = () => localStorage.getItem('sessao');",
    true,
  ],
  [
    'cliente não usa sessionStorage por alias de window',
    'apps/web/src/shared/api/example.ts',
    "const w = window; export const load = () => w['sessionStorage'].getItem('sessao');",
    true,
  ],
  [
    'tela não desestrutura localStorage do navegador',
    'apps/web/src/app/example.ts',
    "const { localStorage: store } = globalThis; export const load = () => store.getItem('sessao');",
    true,
  ],
  [
    'campo chamado localStorage em objeto local',
    'apps/web/src/app/example.ts',
    'export const read = (value: { localStorage: string }) => value.localStorage;',
    false,
  ],
  [
    'feature importa app por caminho relativo',
    'apps/web/src/features/credito/pages/example.ts',
    "import { x } from '../../../app/x'; void x;",
    true,
  ],
  [
    'feature importa app por alias',
    'apps/web/src/features/credito/pages/example.ts',
    "import { x } from '@/app/x'; void x;",
    true,
  ],
  [
    'model rejeita elemento JSX',
    'apps/web/src/features/credito/model/example.tsx',
    'export const view = <div>Exemplo</div>;',
    true,
  ],
  [
    'model rejeita fragmento JSX',
    'apps/web/src/features/credito/model/example.tsx',
    'export const view = <>Exemplo</>;',
    true,
  ],
  [
    'tela não usa alias de window para fetch',
    'apps/web/src/features/credito/pages/example.ts',
    "const w = window; export const x = w.fetch('/api/v1');",
    true,
  ],
  [
    'alias de um window local pode ter método fetch',
    'apps/web/src/features/credito/pages/example.ts',
    "const window = { fetch: (url: string) => url }; const w = window; export const x = w.fetch('/api/v1');",
    false,
  ],
  [
    'objeto local pode sombrear alias de window',
    'apps/web/src/features/credito/pages/example.ts',
    "export const w = window; export const load = (w: { fetch(url: string): string }) => w.fetch('/api/v1');",
    false,
  ],
  [
    'pages aceita JSX',
    'apps/web/src/features/credito/pages/example.tsx',
    'export const view = <div>Exemplo</div>;',
    false,
  ],
  [
    'app importa features',
    'apps/web/src/app/example.ts',
    "import { x } from '../features/credito/model/x'; void x;",
    false,
  ],
  [
    'feature cruza módulo',
    'apps/web/src/features/credito/model/example.ts',
    "import { x } from '../../solicitacoes/model/x';\nvoid x;",
    true,
  ],
  [
    'shared importa feature',
    'apps/web/src/shared/lib/example.ts',
    "import { x } from '../../features/credito/model/x';\nvoid x;",
    true,
  ],
  [
    'shared importa app',
    'apps/web/src/shared/lib/example.ts',
    "export { x } from '../../app/x';",
    true,
  ],
  [
    'model importa React',
    'apps/web/src/features/credito/model/example.ts',
    "import { useState } from 'react';\nvoid useState;",
    true,
  ],
  [
    'model importa roteador',
    'apps/web/src/features/credito/model/example.ts',
    "import { useNavigate } from 'react-router-dom';\nvoid useNavigate;",
    true,
  ],
  [
    'model importa react-router',
    'apps/web/src/features/credito/model/example.ts',
    "import { useNavigate } from 'react-router';\nvoid useNavigate;",
    true,
  ],
  [
    'model importa valor do cliente',
    'apps/web/src/features/credito/model/example.ts',
    "import { client } from '@libera-ai/api-client';\nvoid client;",
    true,
  ],
  [
    'model importa Query',
    'apps/web/src/features/credito/model/example.ts',
    "import { useQuery } from '@tanstack/react-query';\nvoid useQuery;",
    true,
  ],
  [
    'model importa cliente em execução',
    'apps/web/src/features/credito/model/example.ts',
    "import createClient from 'openapi-fetch';\nvoid createClient;",
    true,
  ],
  [
    'tela desestrutura window.fetch',
    'apps/web/src/features/credito/pages/example.ts',
    "const {fetch} = window; export const x = fetch('/api/v1');",
    true,
  ],
  [
    'tela desestrutura globalThis.fetch com alias',
    'apps/web/src/features/credito/pages/example.ts',
    "const {fetch: read} = globalThis; export const x = read('/api/v1');",
    true,
  ],
  [
    'objeto local com fetch é permitido',
    'apps/web/src/features/credito/pages/example.ts',
    "const local = {fetch: (url: string) => url}; const {fetch: read} = local; export const x = read('/api/v1');",
    false,
  ],
  [
    'tela usa fetch',
    'apps/web/src/features/credito/pages/example.ts',
    "export const load = () => fetch('/api');",
    true,
  ],
  [
    'tela cria cliente',
    'apps/web/src/features/credito/api/example.ts',
    "import createClient from 'openapi-fetch';\nvoid createClient;",
    true,
  ],
  [
    'shared/api cria cliente',
    'apps/web/src/shared/api/example.ts',
    "import createClient from 'openapi-fetch';\nvoid createClient;",
    false,
  ],
  [
    'model aceita tipo de contrato',
    'apps/web/src/features/credito/model/example.ts',
    "import type { paths } from '@libera-ai/api-client';\nexport type P = paths;",
    false,
  ],
];
for (const [name, file, code, forbidden] of cases)
  test(`Web: ${name}`, () => check(file, code, forbidden));
