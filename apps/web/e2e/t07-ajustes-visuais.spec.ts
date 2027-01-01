import { readFileSync } from 'node:fs';
import { expect, test, type Locator, type Page } from '@playwright/test';

const api = JSON.parse(
  readFileSync(
    new URL('../../../docs/api/openapi.json', import.meta.url),
    'utf8',
  ),
);
const contextos =
  api.paths['/contexto'].get.responses['200'].content['application/json']
    .examples;
const catalogo =
  api.paths['/modalidades'].get.responses['200'].content['application/json']
    .examples.vigentes.value;
const simulacao =
  api.paths['/simulacoes'].post.responses['200'].content['application/json']
    .examples.padrao.value;
const nomeLongo =
  'Pessoa Fictícia Com Nome Comprido para Conferir o Cabeçalho nas Duas Larguras';

async function dimensoes(elemento: Locator) {
  await expect(elemento).toBeVisible();
  const caixa = await elemento.boundingBox();
  expect(caixa).not.toBeNull();
  return caixa!;
}

async function simular(page: Page) {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contextos.cliente.value }),
  );
  await page.route('**/api/v1/modalidades', (route) =>
    route.fulfill({ json: catalogo }),
  );
  await page.route('**/api/v1/simulacoes', (route) =>
    route.fulfill({ json: simulacao }),
  );
  await page.goto('/simular');
  await page.getByLabel('Valor', { exact: true }).fill('30000');
  await page.getByLabel('Prazo em meses').fill('24');
  await page.getByLabel('Finalidade').fill('Reforma fictícia');
  await page.getByRole('button', { name: 'Simular', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Solicitar este crédito' }),
  ).toBeVisible();
}

for (const perfil of ['CLIENTE', 'ANALISTA']) {
  test(`${perfil}: ordem visual e de teclado no cabeçalho desktop, sem sobreposição`, async ({
    page,
  }, info) => {
    const largura = info.project.name === 'mobile' ? 768 : 1280;
    await page.setViewportSize({ width: largura, height: 844 });
    const cliente = perfil === 'CLIENTE';
    const contexto = cliente
      ? contextos.cliente.value
      : contextos.analistaPrimeiroAcesso.value;
    await page.route('**/api/v1/contexto', (route) =>
      route.fulfill({
        json: {
          ...contexto,
          usuario: {
            ...contexto.usuario,
            nome: nomeLongo,
            configurarPergunta: false,
          },
        },
      }),
    );
    await page.goto(cliente ? '/minhas-solicitacoes' : '/fila');

    const cabecalho = page.getByRole('banner');
    const marca = cabecalho.getByRole('link', { name: 'Libera Aí' });
    const nome = cabecalho.getByText(nomeLongo, { exact: true });
    const sair = cabecalho.getByRole('button', { name: 'Sair', exact: true });
    const nav = cabecalho.getByRole('navigation', { name: 'Principal' });
    const links = nav.getByRole('link');
    await expect(links).toHaveCount(cliente ? 2 : 3);
    await expect(cabecalho.locator('button.cabecalho-sair')).toHaveCount(1);
    await expect(cabecalho.getByRole('button', { name: 'Menu' })).toHaveCount(
      0,
    );

    let anterior = await dimensoes(marca);
    for (const item of [...(await links.all()), nome, sair]) {
      const caixa = await dimensoes(item);
      expect
        .soft(caixa.x, 'cada elemento deve vir depois do anterior')
        .toBeGreaterThanOrEqual(anterior.x + anterior.width);
      anterior = caixa;
    }
    expect.soft(largura - (anterior.x + anterior.width)).toBeCloseTo(40, 1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(largura);

    await marca.focus();
    for (const item of [...(await links.all()), sair]) {
      await page.keyboard.press('Tab');
      await expect(item).toBeFocused();
    }
  });
}

test('Sair tem uma instância, bloqueia durante o envio e devolve foco após falhar', async ({
  page,
}, info) => {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contextos.cliente.value }),
  );
  let liberar!: () => void;
  const espera = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  await page.route('**/api/v1/sessao', async (route) => {
    await espera;
    await route.fulfill({
      status: 500,
      json: {
        codigo: 'ERRO_INTERNO',
        mensagem: 'Não foi possível concluir a operação.',
      },
    });
  });

  await page.goto('/minhas-solicitacoes');
  const cabecalho = page.getByRole('banner');
  const sair = cabecalho.getByRole('button', { name: 'Sair', exact: true });
  const menu = cabecalho.getByRole('button', { name: 'Menu' });
  await expect(cabecalho.locator('button.cabecalho-sair')).toHaveCount(1);
  if (info.project.name === 'mobile') {
    await expect(sair).toBeHidden();
    await menu.click();
    await menu.focus();
    for (const link of await cabecalho
      .getByRole('navigation')
      .getByRole('link')
      .all()) {
      await page.keyboard.press('Tab');
      await expect(link).toBeFocused();
    }
    await page.keyboard.press('Tab');
    await expect(sair).toBeFocused();
  }
  await sair.click();
  const saindo = cabecalho.getByRole('button', { name: 'Saindo…' });
  await expect(saindo).toBeDisabled();
  await expect(saindo).toHaveAttribute('aria-busy', 'true');
  liberar();
  await expect(sair).toBeFocused();
  if (info.project.name === 'mobile') {
    await page.keyboard.press('Escape');
    await expect(menu).toHaveAttribute('aria-expanded', 'false');
    await expect(menu).toBeFocused();
    await expect(sair).toBeHidden();
  }
});

test('distâncias da simulação e da Nova solicitação seguem o protótipo', async ({
  page,
}, info) => {
  await simular(page);
  const resultado = page.locator('.resultado-simulacao');
  if (info.project.name === 'mobile') {
    const formulario = await dimensoes(page.locator('main form'));
    const caixa = await dimensoes(resultado);
    expect
      .soft(
        caixa.y - (formulario.y + formulario.height),
        'distância de formulário a resultado',
      )
      .toBeCloseTo(16, 1);
  }
  const linhas = await resultado.locator('dl > div').all();
  expect(linhas).toHaveLength(5);
  for (let indice = 1; indice < linhas.length; indice++) {
    const anterior = await dimensoes(linhas[indice - 1]!);
    const atual = await dimensoes(linhas[indice]!);
    expect
      .soft(atual.y - (anterior.y + anterior.height), 'espaço entre pares')
      .toBeCloseTo(10, 1);
  }
  await expect
    .soft(linhas.at(-1)!, 'espaço acima do total')
    .toHaveCSS('padding-top', '10px');

  await page.getByRole('button', { name: 'Solicitar este crédito' }).click();
  const titulo = await dimensoes(
    page.getByRole('heading', { name: 'Nova solicitação' }),
  );
  const cartao = await dimensoes(
    page.getByRole('heading', { name: 'Crédito simulado' }).locator('..'),
  );
  const formularioRenda = await dimensoes(page.locator('main form'));
  const intervalo = info.project.name === 'mobile' ? 16 : 24;
  expect
    .soft(cartao.y, 'cartão após o título')
    .toBeGreaterThan(titulo.y + titulo.height);
  expect
    .soft(
      formularioRenda.y - (cartao.y + cartao.height),
      'espaço entre cartão e renda',
    )
    .toBeCloseTo(intervalo, 1);
});
