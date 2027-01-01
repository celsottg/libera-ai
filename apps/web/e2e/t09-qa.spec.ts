import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const api = JSON.parse(
  readFileSync(
    new URL('../../../docs/api/openapi.json', import.meta.url),
    'utf8',
  ),
);
const exemplo = (path: string, nome: string) =>
  api.paths[path].get.responses['200'].content['application/json'].examples[
    nome
  ].value;

test('fila acessível e painel devolve foco ao botão visível', async ({
  page,
}) => {
  const fila = exemplo('/solicitacoes', 'padrao');
  const contexto = structuredClone(
    exemplo('/contexto', 'analistaPrimeiroAcesso'),
  );
  contexto.usuario.configurarPergunta = false;
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contexto }),
  );
  await page.route(/\/api\/v1\/solicitacoes(?:\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        ...fila,
        itens: [{ ...fila.itens[0], status: 'SOLICITADA', responsavel: null }],
        total: 1,
      },
    }),
  );
  await page.route('**/api/v1/analistas/ativos', (route) =>
    route.fulfill({ json: exemplo('/analistas/ativos', 'equipe') }),
  );
  await page.goto('/fila');
  const origem = page
    .getByRole('button', { name: /^Atribuir(?: a um colega)?$/ })
    .filter({ visible: true });
  await expect(origem).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await origem.click();
  const dialogo = page.getByRole('dialog');
  await expect(dialogo).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialogo).toBeHidden();
  await expect(origem).toBeFocused();
});

test('ao mudar largura com o painel aberto, Esc foca o botão visível', async ({
  page,
}) => {
  const fila = exemplo('/solicitacoes', 'padrao');
  const contexto = structuredClone(
    exemplo('/contexto', 'analistaPrimeiroAcesso'),
  );
  contexto.usuario.configurarPergunta = false;
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contexto }),
  );
  await page.route(/\/api\/v1\/solicitacoes(?:\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        ...fila,
        itens: [{ ...fila.itens[0], status: 'SOLICITADA', responsavel: null }],
        total: 1,
      },
    }),
  );
  await page.route('**/api/v1/analistas/ativos', (route) =>
    route.fulfill({ json: exemplo('/analistas/ativos', 'equipe') }),
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/fila');
  await page
    .getByRole('button', { name: /^Atribuir(?: a um colega)?$/ })
    .filter({ visible: true })
    .click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.keyboard.press('Escape');
  await expect(
    page
      .getByRole('button', { name: /^Atribuir(?: a um colega)?$/ })
      .filter({ visible: true }),
  ).toBeFocused();
});

test('painel não fecha durante gravação e respeita movimento reduzido', async ({
  page,
}) => {
  const fila = exemplo('/solicitacoes', 'padrao');
  const contexto = structuredClone(
    exemplo('/contexto', 'analistaPrimeiroAcesso'),
  );
  contexto.usuario.configurarPergunta = false;
  let liberar!: () => void;
  const atraso = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contexto }),
  );
  await page.route(/\/api\/v1\/solicitacoes(?:\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        ...fila,
        itens: [{ ...fila.itens[0], status: 'SOLICITADA', responsavel: null }],
        total: 1,
      },
    }),
  );
  await page.route('**/api/v1/analistas/ativos', (route) =>
    route.fulfill({ json: exemplo('/analistas/ativos', 'equipe') }),
  );
  await page.route('**/api/v1/solicitacoes/1042/atribuicoes', async (route) => {
    await atraso;
    await route.fulfill({
      status: 500,
      json: { codigo: 'ERRO_INTERNO', mensagem: 'Falha fictícia.' },
    });
  });
  await page.goto('/fila');
  await page
    .getByRole('button', { name: /^Atribuir(?: a um colega)?$/ })
    .filter({ visible: true })
    .click();
  const painel = page.getByRole('dialog');
  const selecao = painel.getByRole('combobox');
  await selecao.selectOption('10');
  const gravar = painel.getByRole('button', { name: 'Atribuir', exact: true });
  await gravar.click();
  await expect(selecao).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(painel).toBeVisible();
  const duracao = await painel.evaluate(
    (el) => getComputedStyle(el).transitionDuration,
  );
  expect(duracao.split(',').every((parte) => parseFloat(parte) === 0)).toBe(
    true,
  );
  liberar();
  await expect(painel.getByRole('alert')).toBeVisible();
  await expect(selecao).toHaveValue('10');
});

test('conflito de atribuição foca o aviso depois de fechar o painel', async ({
  page,
}) => {
  const fila = exemplo('/solicitacoes', 'padrao');
  const contexto = structuredClone(
    exemplo('/contexto', 'analistaPrimeiroAcesso'),
  );
  contexto.usuario.configurarPergunta = false;
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contexto }),
  );
  await page.route(/\/api\/v1\/solicitacoes(?:\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        ...fila,
        itens: [{ ...fila.itens[0], status: 'SOLICITADA', responsavel: null }],
        total: 1,
      },
    }),
  );
  await page.route('**/api/v1/analistas/ativos', (route) =>
    route.fulfill({ json: exemplo('/analistas/ativos', 'equipe') }),
  );
  await page.route('**/api/v1/solicitacoes/1042/atribuicoes', (route) =>
    route.fulfill({
      status: 409,
      json: {
        codigo: 'RESPONSAVEL_DEFINIDO',
        mensagem: 'Este pedido já foi atribuído.',
      },
    }),
  );
  await page.goto('/fila');
  await page
    .getByRole('button', { name: /^Atribuir(?: a um colega)?$/ })
    .filter({ visible: true })
    .click();
  const painel = page.getByRole('dialog');
  await painel.getByRole('combobox').selectOption('10');
  await painel.getByRole('button', { name: 'Atribuir', exact: true }).click();
  await expect(painel).toBeHidden();
  const aviso = page
    .getByRole('alert')
    .filter({ hasText: 'Este pedido já foi atribuído.' });
  await expect(aviso).toBeVisible();
  await expect(aviso).toBeFocused();
});
