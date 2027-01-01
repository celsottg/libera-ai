import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const openapi = JSON.parse(
  readFileSync(
    new URL('../../../docs/api/openapi.json', import.meta.url),
    'utf8',
  ),
);
const examples =
  openapi.paths['/contexto'].get.responses['200'].content['application/json']
    .examples;
const contexts = {
  visitante: examples.visitante.value,
  cliente: examples.cliente.value,
  analista: {
    ...examples.analistaPrimeiroAcesso.value,
    usuario: {
      ...examples.analistaPrimeiroAcesso.value.usuario,
      configurarPergunta: false,
    },
  },
  pendente: examples.analistaPrimeiroAcesso.value,
};
const routes = [
  ['/', 'Simule, solicite e acompanhe seu crédito em um só lugar', 'V'],
  ['/entrar', 'Entrar', 'V'],
  ['/cadastro', 'Criar conta', 'V'],
  ['/recuperar-senha', 'Esqueci minha senha', 'V'],
  ['/minhas-solicitacoes', 'Minhas solicitações', 'C'],
  ['/simular', 'Simular crédito', 'C'],
  ['/solicitacoes/nova', 'Nova solicitação', 'C'],
  ['/solicitacoes/123', 'Resumo ou Análise', 'CA'],
  ['/solicitacoes/123/documentos', 'Documentos', 'CA'],
  ['/solicitacoes/123/conversa', 'Conversa', 'CA'],
  ['/solicitacoes/123/decisao', 'Decisão', 'A'],
  ['/solicitacoes/123/auditoria', 'Auditoria', 'A'],
  ['/fila', 'Fila da equipe', 'A'],
  ['/indicadores', 'Indicadores', 'A'],
  ['/primeiro-acesso', 'Configure sua pergunta de recuperação', 'A'],
] as const;

for (const [profile, context] of Object.entries(contexts)) {
  for (const [path, title, allowed] of routes) {
    test(`${profile} em ${path}`, async ({ page }) => {
      const detalhes =
        openapi.paths['/solicitacoes/{id}'].get.responses['200'].content[
          'application/json'
        ].examples;
      await page.route('**/api/v1/contexto', (route) =>
        route.fulfill({ json: context }),
      );
      await page.route('**/api/v1/solicitacoes/123', (route) =>
        route.fulfill({
          json: {
            ...detalhes[profile === 'analista' ? 'responsavel' : 'titular']
              .value,
            id: '123',
          },
        }),
      );
      await page.route('**/api/v1/minhas-solicitacoes*', (route) =>
        route.fulfill({
          json: { itens: [], pagina: 1, tamanho: 20, total: 0 },
        }),
      );
      await page.route(/\/api\/v1\/solicitacoes(?:\?.*)?$/, (route) =>
        route.fulfill({
          json: { itens: [], pagina: 1, tamanho: 20, total: 0 },
        }),
      );
      await page.goto(path);
      if (profile === 'pendente') {
        await expect(page).toHaveURL(/\/primeiro-acesso$/);
        await expect(
          page.getByRole('heading', {
            name: 'Configure sua pergunta de recuperação',
            level: 1,
          }),
        ).toBeVisible();
      } else if (profile === 'visitante' && allowed !== 'V') {
        await expect(page).toHaveURL(/\/entrar\?/);
        expect(new URL(page.url()).searchParams.get('retorno')).toBe(path);
      } else if (profile !== 'visitante' && allowed === 'V') {
        await expect(page).toHaveURL(
          profile === 'cliente' ? /\/minhas-solicitacoes$/ : /\/fila$/,
        );
      } else if (profile === 'analista' && path === '/primeiro-acesso') {
        await expect(page).toHaveURL(/\/fila$/);
      } else if (
        profile === 'cliente' &&
        [
          '/solicitacoes/123',
          '/solicitacoes/123/documentos',
          '/solicitacoes/123/decisao',
          '/solicitacoes/123/auditoria',
        ].includes(path)
      ) {
        await expect(page).toHaveURL(
          path.endsWith('/documentos')
            ? /\/solicitacoes\/123\/documentos$/
            : /\/solicitacoes\/123$/,
        );
        await expect(
          page.getByRole('heading', { name: 'Solicitação #123', level: 1 }),
        ).toBeVisible();
      } else if (
        profile !== 'visitante' &&
        !allowed.includes(profile === 'cliente' ? 'C' : 'A')
      ) {
        await expect(
          page.getByRole('heading', { name: 'Sem acesso', level: 1 }),
        ).toBeVisible();
      } else if (profile === 'cliente' && path === '/solicitacoes/nova') {
        await expect(page).toHaveURL(/\/simular$/);
        await expect(
          page.getByRole('heading', { name: 'Simular crédito', level: 1 }),
        ).toBeVisible();
      } else {
        const detalhe =
          path === '/solicitacoes/123' ||
          path === '/solicitacoes/123/documentos';
        await expect(
          page.getByRole('heading', {
            name: detalhe ? 'Solicitação #123' : title,
            level: 1,
          }),
        ).toBeVisible();
      }
    });
  }
}

test('Início é acessível, cabe na largura e não grava armazenamento', async ({
  page,
}) => {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contexts.visitante }),
  );
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Criar conta' })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(
    await page.evaluate(() => [localStorage.length, sessionStorage.length]),
  ).toEqual([0, 0]);
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test('link de pular e menu são operáveis pelo teclado', async ({
  page,
}, testInfo) => {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contexts.cliente }),
  );
  await page.goto('/minhas-solicitacoes');
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('link', { name: /pular para o conteúdo/i }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  if (testInfo.project.name === 'mobile') {
    const menu = page.getByRole('button', { name: /menu/i });
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByRole('link', { name: /simular/i })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
  }
});

for (const [profile, path] of [
  ['cliente', '/minhas-solicitacoes'],
  ['analista', '/fila'],
] as const) {
  test(`cabeçalho móvel preserva espaçamento e posição do menu para ${profile}`, async ({
    page,
  }, info) => {
    test.skip(info.project.name !== 'mobile');
    await page.route('**/api/v1/contexto', (route) =>
      route.fulfill({ json: contexts[profile] }),
    );
    await page.goto(path);

    const header = page.getByRole('banner');
    const brand = header.getByRole('link', { name: 'Libera Aí' });
    const name = header.getByText(contexts[profile].usuario.nome, {
      exact: true,
    });
    const menu = header.getByRole('button', { name: 'Menu' });
    await expect(menu).toHaveAttribute('aria-expanded', 'false');

    const brandBefore = (await brand.boundingBox())!;
    const menuBefore = (await menu.boundingBox())!;
    const nameBefore = (await name.boundingBox())!;
    expect
      .soft(390 - (menuBefore.x + menuBefore.width), 'margem direita do Menu')
      .toBeCloseTo(16, 1);
    expect
      .soft(
        menuBefore.x - (nameBefore.x + nameBefore.width),
        'espaço entre nome e Menu',
      )
      .toBeCloseTo(16, 1);
    expect.soft(menuBefore.height, 'altura da área de toque').toBe(44);

    await menu.click();
    await expect(menu).toHaveAttribute('aria-expanded', 'true');
    const brandAfter = (await brand.boundingBox())!;
    const menuAfter = (await menu.boundingBox())!;
    expect.soft(brandAfter.y, 'posição vertical da marca').toBe(brandBefore.y);
    expect.soft(menuAfter.y, 'posição vertical do Menu').toBe(menuBefore.y);
  });
}

for (const [profile, context] of Object.entries(contexts)) {
  test(`${profile} não grava em armazenamento durante navegação`, async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const writes: string[] = [];
      Object.defineProperty(window, '__storageWrites', { value: writes });
      for (const method of ['setItem', 'removeItem', 'clear'] as const) {
        const original = Storage.prototype[method];
        Object.defineProperty(Storage.prototype, method, {
          configurable: true,
          value: function (...args: string[]) {
            writes.push(method);
            return (original as (...values: string[]) => void).apply(
              this,
              args,
            );
          },
        });
      }
    });
    await page.route('**/api/v1/contexto', (route) =>
      route.fulfill({ json: context }),
    );
    for (const [path] of routes) {
      await page.goto(path);
      await page.getByRole('heading', { level: 1 }).waitFor();
      expect(
        await page.evaluate(
          () =>
            (window as unknown as { __storageWrites: string[] })
              .__storageWrites,
        ),
      ).toEqual([]);
    }
  });
}

test('pacote de área indisponível oferece recarregar a página', async ({
  page,
}) => {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contexts.visitante }),
  );
  await page.route('**/assets/Visitante-*.js', (route) => route.abort());
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Serviço indisponível' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /recarregar/i })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Libera Aí' })).toBeVisible();
  await page.unroute('**/assets/Visitante-*.js');
  await page.getByRole('button', { name: /recarregar/i }).click();
  await expect(
    page.getByRole('heading', { name: /Simule, solicite e acompanhe/ }),
  ).toBeVisible();
});

test('menu na página atual devolve foco ao conteúdo', async ({
  page,
}, info) => {
  test.skip(info.project.name !== 'mobile');
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contexts.cliente }),
  );
  await page.goto('/minhas-solicitacoes');
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('link', { name: 'Minhas solicitações' }).click();
  await expect(page.locator('main')).toBeFocused();
});

test('título, foco e documentação acompanham a navegação do analista', async ({
  page,
}, info) => {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contexts.analista }),
  );
  await page.goto('/fila');
  await expect(page).toHaveTitle('Fila da equipe | Libera Aí');
  if (info.project.name === 'mobile')
    await page.getByRole('button', { name: 'Menu' }).click();
  await expect(
    page.getByRole('link', { name: 'Documentação da API' }),
  ).toHaveAttribute('href', '/api/docs');
  await page.getByRole('link', { name: 'Indicadores' }).click();
  await expect(page).toHaveTitle('Indicadores | Libera Aí');
  await expect(page.locator('main')).toBeFocused();
});

test('visitante não tem menu e analista pendente não tem itens de navegação', async ({
  page,
}) => {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contexts.visitante }),
  );
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: /Simule, solicite e acompanhe/ }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Menu' })).toHaveCount(0);
  await page.unroute('**/api/v1/contexto');
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contexts.pendente }),
  );
  await page.goto('/primeiro-acesso');
  await expect(
    page.getByRole('heading', {
      name: 'Configure sua pergunta de recuperação',
    }),
  ).toBeVisible();
  await expect(page.locator('nav[aria-label="Principal"]')).toHaveCount(0);
});

test('retorno sem permissão leva à tela inicial do perfil', async ({
  page,
}) => {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contexts.cliente }),
  );
  await page.goto('/entrar?retorno=%2Ffila');
  await expect(page).toHaveURL(/\/minhas-solicitacoes$/);
  await expect(
    page.getByRole('heading', { name: 'Minhas solicitações' }),
  ).toBeVisible();
});
