import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page, type TestInfo } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const api = JSON.parse(
  readFileSync(
    new URL('../../../docs/api/openapi.json', import.meta.url),
    'utf8',
  ),
);
const cliente =
  api.paths['/contexto'].get.responses['200'].content['application/json']
    .examples.cliente.value;
const catalogo =
  api.paths['/modalidades'].get.responses['200'].content['application/json']
    .examples.vigentes.value;
const simulacao =
  api.paths['/simulacoes'].post.responses['200'].content['application/json']
    .examples.padrao.value;

async function capturar(page: Page, info: TestInfo, estado: string) {
  const dir = process.env.T07_CAPTURE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({
    path: join(dir, `${estado}-${info.project.name}.png`),
    fullPage: true,
  });
}

test.beforeEach(async ({ page }) => {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: cliente }),
  );
  await page.route('**/api/v1/modalidades', (route) =>
    route.fulfill({ json: catalogo }),
  );
  await page.route('**/api/v1/simulacoes', (route) =>
    route.fulfill({ json: simulacao }),
  );
});

test('formulário, erros e resultado são acessíveis e cabem na tela', async ({
  page,
}, info) => {
  await page.goto('/simular');
  const valor = page.getByLabel('Valor', { exact: true });
  await expect(valor).toBeVisible();
  await capturar(page, info, 'inicio');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole('button', { name: 'Simular', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(valor).toBeFocused();
  await capturar(page, info, 'erros');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await valor.fill('30000');
  await page.getByLabel('Prazo em meses').fill('24');
  await page.getByLabel('Finalidade').fill('Reforma fictícia');
  await page.getByRole('button', { name: 'Simular', exact: true }).click();
  await expect(page.getByText('33.892,91', { exact: false })).toBeVisible();
  await capturar(page, info, 'resultado');
  await expect(
    page.getByRole('button', { name: 'Simular', exact: true }),
  ).toBeFocused();
  if (info.project.name === 'mobile') {
    await expect(
      page.getByText('33.892,91', { exact: false }),
    ).toBeInViewport();
    await expect(
      page.getByRole('button', { name: 'Solicitar este crédito' }),
    ).toBeInViewport();
  }
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test('termos não sobrevivem à recarga da Nova solicitação', async ({
  page,
}, info) => {
  await page.goto('/simular');
  await page.getByLabel('Valor', { exact: true }).fill('30000');
  await page.getByLabel('Prazo em meses').fill('24');
  await page.getByLabel('Finalidade').fill('Reforma fictícia');
  await page.getByRole('button', { name: 'Simular', exact: true }).click();
  await page.getByRole('button', { name: 'Solicitar este crédito' }).click();
  await expect(page).toHaveURL(/\/solicitacoes\/nova$/);
  const cartao = page
    .getByRole('heading', { name: 'Crédito simulado' })
    .locator('..');
  await expect(cartao).toBeVisible();
  const largura = (await cartao.boundingBox())!.width;
  expect(largura).toBe(info.project.name === 'desktop' ? 400 : 358);
  await capturar(page, info, 'nova-solicitacao');
  expect(
    JSON.stringify(await page.evaluate(() => history.state)),
  ).not.toContain('Reforma fictícia');
  await page.reload();
  await expect(page).toHaveURL(/\/simular$/);
});

test('mostra condições alteradas e pede nova simulação', async ({
  page,
}, info) => {
  await page.goto('/simular');
  const valor = page.getByLabel('Valor', { exact: true });
  await valor.fill('30000');
  await page.getByLabel('Prazo em meses').fill('24');
  await page.getByLabel('Finalidade').fill('Reforma fictícia');
  await page.getByRole('button', { name: 'Simular', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Solicitar este crédito' }),
  ).toBeVisible();
  await valor.fill('31000');
  await expect(
    page.getByRole('button', { name: 'Solicitar este crédito' }),
  ).toHaveCount(0);
  await capturar(page, info, 'condicoes-alteradas');
});

test('modalidade indisponível relê as opções', async ({ page }, info) => {
  let leituras = 0;
  await page.unroute('**/api/v1/modalidades');
  await page.route('**/api/v1/modalidades', (route) =>
    route.fulfill({
      json:
        ++leituras === 1
          ? catalogo
          : { itens: catalogo.itens.slice(1), simulacaoDisponivel: true },
    }),
  );
  await page.unroute('**/api/v1/simulacoes');
  await page.route('**/api/v1/simulacoes', (route) =>
    route.fulfill({
      status: 422,
      json: {
        codigo: 'MODALIDADE_INDISPONIVEL',
        mensagem: 'Selecione uma modalidade disponível.',
      },
    }),
  );
  await page.goto('/simular');
  await page.getByLabel('Valor', { exact: true }).fill('30000');
  await page.getByLabel('Prazo em meses').fill('24');
  await page.getByLabel('Finalidade').fill('Reforma fictícia');
  await page.getByRole('button', { name: 'Simular', exact: true }).click();
  await expect(
    page.getByText('Selecione uma modalidade disponível.'),
  ).toBeVisible();
  expect(leituras).toBeGreaterThanOrEqual(2);
  await capturar(page, info, 'modalidade-indisponivel');
});

test('lista vazia mostra simulação indisponível', async ({ page }, info) => {
  await page.unroute('**/api/v1/modalidades');
  await page.route('**/api/v1/modalidades', (route) =>
    route.fulfill({ json: { itens: [], simulacaoDisponivel: false } }),
  );
  await page.goto('/simular');
  await expect(page.getByText('Simulação indisponível')).toBeVisible();
  await capturar(page, info, 'simulacao-indisponivel');
});

test('falha de catálogo oferece nova tentativa', async ({ page }, info) => {
  await page.unroute('**/api/v1/modalidades');
  await page.route('**/api/v1/modalidades', (route) =>
    route.fulfill({
      status: 503,
      json: {
        codigo: 'SERVICO_INDISPONIVEL',
        mensagem: 'Serviço indisponível.',
      },
    }),
  );
  await page.goto('/simular');
  await expect(
    page.getByRole('button', { name: 'Tentar de novo' }),
  ).toBeVisible();
  await capturar(page, info, 'falha-carregar');
});
