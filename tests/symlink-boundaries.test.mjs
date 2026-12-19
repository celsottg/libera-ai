import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ESLint } from 'eslint';

for (const [name, file, code] of [
  [
    'API domain importa Nest',
    'apps/api/src/modules/credito/domain/example.ts',
    "import { Injectable } from '@nestjs/common'; void Injectable;",
  ],
  [
    'web model importa React',
    'apps/web/src/features/credito/model/example.ts',
    "import { useState } from 'react'; void useState;",
  ],
]) {
  test(`checkout por symlink: ${name}`, async () => {
    const temp = await mkdtemp(join(tmpdir(), 'libera-lint-link-'));
    try {
      const link = join(temp, 'checkout');
      await symlink(await realpath(process.cwd()), link, 'dir');
      const eslint = new ESLint({ cwd: link });
      const filePath = join(link, file);
      assert.equal(await eslint.isPathIgnored(filePath), false);
      const results = await eslint.lintText(code, {
        filePath,
        warnIgnored: true,
      });
      assert.equal(results.length, 1);
      const [result] = results;
      const details = JSON.stringify(result.messages);
      assert.equal(result.fatalErrorCount, 0, details);
      assert.equal(
        result.messages.some((message) => message.ruleId === null),
        false,
        details,
      );
      assert.ok(
        result.messages.some(
          (message) =>
            message.severity === 2 &&
            message.ruleId === 'architecture/boundaries',
        ),
        details,
      );
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  });
}
