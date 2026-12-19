import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import openapiTS, { astToString, COMMENT_HEADER } from 'openapi-typescript';

const input = new URL('../../../docs/api/openapi.json', import.meta.url);
const output = new URL('../src/schema.d.ts', import.meta.url);
const source = await readFile(input);
const spec = JSON.parse(source.toString('utf8'));
const methods = [
  'get',
  'put',
  'post',
  'delete',
  'options',
  'head',
  'patch',
  'trace',
];

for (const [path, item] of Object.entries(spec.paths)) {
  for (const method of methods) {
    if (item[method]?.['x-cliente-web'] === false) delete item[method];
  }
  if (!methods.some((method) => item[method])) delete spec.paths[path];
}

// Inclui mudanças que o filtro web ou o gerador de tipos descartam.
const digest = createHash('sha256').update(source).digest('hex');
const generated =
  COMMENT_HEADER +
  `// SHA-256 de docs/api/openapi.json: ${digest}\n\n` +
  astToString(await openapiTS(spec));

if (process.argv.includes('--check')) {
  const current = await readFile(output, 'utf8').catch((error) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (current !== generated) {
    console.error(
      'Cliente OpenAPI desatualizado. Execute pnpm api-client:generate.',
    );
    process.exitCode = 1;
  } else {
    console.log('Cliente OpenAPI atualizado.');
  }
} else {
  await writeFile(output, generated);
}
