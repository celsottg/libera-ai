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
for (const layer of ['domain', 'application']) {
  for (const [name, code] of [
    [
      'NestJS',
      "import { Injectable } from '@nestjs/common';\nvoid Injectable;",
    ],
    [
      'import type',
      "import type { Injectable } from '@nestjs/common';\nexport type T = Injectable;",
    ],
    [
      'Prisma',
      "import { PrismaClient } from '@prisma/client';\nvoid PrismaClient;",
    ],
    ['alias externo', "import { x } from '@/infrastructure/x';\nvoid x;"],
    [
      'caminho relativo externo',
      "import { x } from '../infrastructure/x';\nvoid x;",
    ],
    ['reexportação', "export { x } from '../infrastructure/x';"],
  ])
    test(`API ${layer} rejeita ${name}`, () =>
      check(`apps/api/src/${layer}/example.ts`, code, true));
  test(`API ${layer} permite tipo local`, () =>
    check(
      `apps/api/src/${layer}/example.ts`,
      "import type { T } from './types';\nexport type U = T;",
      false,
    ));
}

for (const layer of ['domain', 'application']) {
  test(`API ${layer} aninhado rejeita SDK externo`, () =>
    check(
      `apps/api/src/modules/credito/${layer}/example.ts`,
      "import { createClient } from '@supabase/supabase-js';\nvoid createClient;",
      true,
    ));
  test(`API ${layer} aninhado rejeita adapter`, () =>
    check(
      `apps/api/src/modules/credito/${layer}/example.ts`,
      "export { x } from '../adapters/x';",
      true,
    ));
  test(`API ${layer} aninhado permite tipo local`, () =>
    check(
      `apps/api/src/modules/credito/${layer}/example.ts`,
      "import type { T } from './types';\nexport type U = T;",
      false,
    ));
}

for (const layer of ['domain', 'application']) {
  for (const [name, code] of [
    ['Date.now()', 'void Date.now();'],
    ['new Date()', 'void new Date();'],
    ['Date() sem argumentos', 'void Date();'],
    ['relógio por globalThis', 'void globalThis.Date["now"]();'],
    ['fetch direto', 'void fetch("/contexto");'],
    ['fetch por propriedade', 'void globalThis.fetch("/contexto");'],
  ]) {
    test(`API ${layer} rejeita ${name}`, () =>
      check(`apps/api/src/modules/credito/${layer}/example.ts`, code, true));
  }

  test(`API ${layer} permite construir data a partir de instante`, () =>
    check(
      `apps/api/src/modules/credito/${layer}/example.ts`,
      'const instante = 0; void new Date(instante);',
      false,
    ));
}

test('adaptador da API pode acessar relógio e transporte', () =>
  check(
    'apps/api/src/infra/example.ts',
    'void Date.now(); void new Date(); void fetch("/contexto");',
    false,
  ));
