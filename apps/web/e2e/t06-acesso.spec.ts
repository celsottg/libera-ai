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
function resposta(method: 'post' | 'delete', status: string, codigo: string) {
  const ref = api.paths['/sessao'][method].responses[status].$ref
    .split('/')
    .at(-1);
  return api.components.responses[ref].content['application/json'].examples[
    codigo
  ].value;
}

const examples =
  api.paths['/contexto'].get.responses['200'].content['application/json']
    .examples;

async function capturar(page: Page, info: TestInfo, name: string) {
  const dir = process.env.T06_CAPTURE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({
    path: join(dir, `${name}-${info.project.name}.png`),
    fullPage: true,
  });
}

for (const [path, profile, label] of [
  ['/entrar', 'visitante', 'E-mail'],
  ['/cadastro', 'visitante', 'Nome completo'],
  ['/recuperar-senha', 'visitante', 'E-mail cadastrado'],
  ['/primeiro-acesso', 'analistaPrimeiroAcesso', 'Pergunta'],
] as const) {
  test(`${path}: campos visíveis, sem rolagem horizontal e acessível`, async ({
    page,
  }, info) => {
    await page.route('**/api/v1/contexto', (route) =>
      route.fulfill({ json: examples[profile].value }),
    );
    await page.goto(path);
    await expect(page.getByLabel(label, { exact: true })).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await capturar(page, info, `${path.slice(1)}-inicial`);
  });
}

test('401 repõe foco na senha depois de liberar o formulário', async ({
  page,
}) => {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: examples.visitante.value }),
  );
  await page.route('**/api/v1/sessao', (route) =>
    route.fulfill({
      status: 401,
      json: resposta('post', '401', 'CREDENCIAIS_INVALIDAS'),
    }),
  );
  await page.goto('/entrar');
  await page.getByLabel('E-mail', { exact: true }).fill('cliente@example.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-ficticia');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByText(/E-mail ou senha inválidos/i)).toBeVisible();
  await expect(page.getByLabel('Senha', { exact: true })).toBeFocused();
});

test('sessão ativa sem solução preserva foco após liberar formulário', async ({
  page,
}) => {
  let reads = 0;
  let liberar!: () => void;
  const espera = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  await page.route('**/api/v1/contexto', async (route) => {
    if (++reads > 1) await espera;
    await route.fulfill({ json: examples.visitante.value });
  });
  await page.route('**/api/v1/sessao', (route) =>
    route.fulfill({
      status: 409,
      json: resposta('post', '409', 'SESSAO_ATIVA'),
    }),
  );
  await page.goto('/entrar');
  await page.getByLabel('E-mail', { exact: true }).fill('cliente@example.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-ficticia');
  const botao = page.getByRole('button', { name: 'Entrar' });
  try {
    await botao.click();
    await expect.poll(() => reads).toBeGreaterThan(1);
    await expect(botao).toBeDisabled();
    liberar();
    await expect(botao).toBeEnabled();
    await expect(botao).toBeFocused();
  } finally {
    liberar();
  }
});

test('falha ao sair devolve foco ao botão depois de liberar', async ({
  page,
}, info) => {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: examples.cliente.value }),
  );
  await page.route('**/api/v1/sessao', (route) =>
    route.fulfill({
      status: 500,
      json: resposta('delete', '500', 'ERRO_INTERNO'),
    }),
  );
  await page.route('**/api/v1/minhas-solicitacoes*', (route) =>
    route.fulfill({ json: { itens: [], pagina: 1, tamanho: 20, total: 0 } }),
  );
  await page.goto('/minhas-solicitacoes');
  if (info.project.name === 'mobile')
    await page.getByRole('button', { name: 'Menu' }).click();
  const sair = page.getByRole('button', { name: 'Sair' });
  await sair.click();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Não foi possível sair' }),
  ).toBeVisible();
  await expect(sair).toBeEnabled();
  await expect(sair).toBeFocused();
});

for (const [path, profile, button] of [
  ['/entrar', 'visitante', 'Entrar'],
  ['/cadastro', 'visitante', 'Criar conta'],
  ['/recuperar-senha', 'visitante', 'Continuar'],
  ['/primeiro-acesso', 'analistaPrimeiroAcesso', 'Salvar e continuar'],
] as const) {
  test(`${path}: erros de validação acessíveis ao teclado`, async ({
    page,
  }, info) => {
    await page.route('**/api/v1/contexto', (route) =>
      route.fulfill({ json: examples[profile].value }),
    );
    await page.goto(path);
    await page.getByRole('button', { name: button, exact: true }).focus();
    await page.keyboard.press('Enter');
    const invalido = page.locator('[aria-invalid="true"]').first();
    await expect(invalido).toBeVisible();
    await expect(invalido).toBeFocused();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    await capturar(page, info, `${path.slice(1)}-erro`);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test('recuperação: cada passo cabe e passa no axe', async ({ page }, info) => {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: examples.visitante.value }),
  );
  await page.route('**/api/v1/recuperacao/tentativas', (route) =>
    route.fulfill({
      json: api.paths['/recuperacao/tentativas'].post.responses['200'].content[
        'application/json'
      ].examples.padrao.value,
    }),
  );
  await page.route('**/api/v1/recuperacao/validacoes', (route) =>
    route.fulfill({
      json: api.paths['/recuperacao/validacoes'].post.responses['200'].content[
        'application/json'
      ].examples.padrao.value,
    }),
  );
  await page.goto('/recuperar-senha');
  await page.getByLabel('E-mail cadastrado').fill('cliente@example.test');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(
    page.getByRole('heading', { name: 'Responda à pergunta' }),
  ).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await capturar(page, info, 'recuperar-passo-2');
  await page
    .getByLabel('Qual era o nome do seu primeiro animal de estimação?')
    .fill('Pipoca');
  await page.getByRole('button', { name: 'Verificar resposta' }).click();
  await expect(
    page.getByRole('heading', { name: 'Crie uma nova senha' }),
  ).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await capturar(page, info, 'recuperar-passo-3');
});

test('foco retorna ao botão após espera de 429 no Entrar', async ({ page }) => {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: examples.visitante.value }),
  );
  await page.route('**/api/v1/sessao', (route) =>
    route.fulfill({
      status: 429,
      headers: { 'Retry-After': '2' },
      json: resposta('post', '429', 'LIMITE_TENTATIVAS'),
    }),
  );
  await page.goto('/entrar');
  await page.getByLabel('E-mail', { exact: true }).fill('cliente@example.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-ficticia');
  const entrar = page.getByRole('button', { name: 'Entrar', exact: true });
  await entrar.click();
  await expect(page.getByText(/Aguarde.*antes de tentar/i)).toBeVisible();
  await expect(entrar).toBeDisabled();
  await expect(entrar).toBeEnabled({ timeout: 5000 });
  await expect(entrar).toBeFocused();
});

test('cadastro incerto devolve foco ao título quando o formulário desaparece', async ({
  page,
}) => {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: examples.visitante.value }),
  );
  await page.route('**/api/v1/clientes', (route) =>
    route.fulfill({ status: 502, body: '<html>proxy</html>' }),
  );
  await page.goto('/cadastro');
  await page.getByLabel('Nome completo').fill('Pessoa Exemplo');
  await page.getByLabel('E-mail', { exact: true }).fill('cliente@example.test');
  await page.getByLabel('CPF').fill('52998224725');
  await page
    .getByLabel('Senha', { exact: true })
    .fill('uma-senha-ficticia-longa');
  await page
    .getByLabel('Pergunta para recuperar a senha')
    .selectOption('PRIMEIRO_ANIMAL');
  await page.getByLabel('Resposta', { exact: true }).fill('Pipoca');
  await page.getByRole('button', { name: 'Criar conta' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Não foi possível confirmar o cadastro. Tente entrar mais tarde com seu e-mail e senha.',
  );
  await expect(
    page.getByRole('heading', { name: 'Criar conta' }),
  ).toBeFocused();
});

test('primeiro acesso mantém foco navegável após AP1 falhar e nova releitura falhar', async ({
  page,
}) => {
  let salva = false;
  let leituras = 0;
  await page.route('**/api/v1/contexto', (route) => {
    if (!salva)
      return route.fulfill({ json: examples.analistaPrimeiroAcesso.value });
    leituras++;
    return route.fulfill({ status: 503, body: '<html>proxy</html>' });
  });
  await page.route('**/api/v1/conta/pergunta', (route) => {
    salva = true;
    return route.fulfill({ status: 204 });
  });
  await page.goto('/primeiro-acesso');
  await page
    .getByLabel('Pergunta', { exact: true })
    .selectOption('FILME_FAVORITO');
  await page.getByLabel('Resposta', { exact: true }).fill('Filme fictício');
  await page.getByRole('button', { name: 'Salvar e continuar' }).click();
  await expect(
    page.getByText('Sua pergunta foi salva, mas não foi possível continuar.'),
  ).toBeVisible();
  await expect(
    page.getByRole('heading', {
      name: 'Configure sua pergunta de recuperação',
    }),
  ).toBeFocused();
  const antes = leituras;
  const tentar = page.getByRole('button', { name: 'Tentar de novo' });
  await tentar.click();
  await expect.poll(() => leituras).toBeGreaterThan(antes);
  await expect(
    page.getByText('Sua pergunta foi salva, mas não foi possível continuar.'),
  ).toBeVisible();
  await expect(tentar).toBeFocused();
});

test('429 não rouba foco do e-mail escolhido durante a espera', async ({
  page,
}) => {
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: examples.visitante.value }),
  );
  await page.route('**/api/v1/sessao', (route) =>
    route.fulfill({
      status: 429,
      headers: { 'Retry-After': '3' },
      json: resposta('post', '429', 'LIMITE_TENTATIVAS'),
    }),
  );
  await page.goto('/entrar');
  const email = page.getByLabel('E-mail', { exact: true });
  await email.fill('cliente@example.test');
  await page.getByLabel('Senha', { exact: true }).fill('senha-ficticia');
  const entrar = page.getByRole('button', { name: 'Entrar', exact: true });
  await entrar.click();
  await expect(page.getByText(/Aguarde.*antes de tentar/i)).toBeVisible();
  await expect(entrar).toBeDisabled();
  await email.focus();
  await expect(email).toBeFocused();
  await expect(entrar).toBeEnabled({ timeout: 6000 });
  await expect(email).toBeFocused();
});

test('duas abas compartilham sessão e a segunda resolve SESSAO_ATIVA', async ({
  page,
  context,
}) => {
  let autenticado = false;
  let envios = 0;
  await context.route('**/api/v1/contexto', (route) =>
    route.fulfill({
      json: autenticado ? examples.cliente.value : examples.visitante.value,
    }),
  );
  await context.route('**/api/v1/sessao', (route) => {
    envios++;
    if (autenticado)
      return route.fulfill({
        status: 409,
        json: resposta('post', '409', 'SESSAO_ATIVA'),
      });
    autenticado = true;
    return route.fulfill({
      json: api.paths['/sessao'].post.responses['200'].content[
        'application/json'
      ].examples.padrao.value,
    });
  });
  const outra = await context.newPage();
  await Promise.all([page.goto('/entrar'), outra.goto('/entrar')]);
  for (const aba of [page, outra]) {
    await aba
      .getByLabel('E-mail', { exact: true })
      .fill('cliente@example.test');
    await aba.getByLabel('Senha', { exact: true }).fill('senha-ficticia');
  }
  await page.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(page).toHaveURL(/\/minhas-solicitacoes/);
  await outra.getByRole('button', { name: 'Entrar', exact: true }).click();
  await expect(outra).toHaveURL(/\/minhas-solicitacoes/);
  expect(envios).toBe(2);
});

test('recuperação não expõe senha, resposta ou referências em URL, histórico, armazenamento, Cache Storage ou console', async ({
  page,
}) => {
  const saida: string[] = [];
  const registrosConsole: Promise<void>[] = [];
  const tentativa = 'referencia-tentativa-ficticia-unica';
  const autorizacao = 'referencia-autorizacao-ficticia-unica';
  const respostaFicticia = 'resposta-ficticia-unica-qa';
  const senha = 'Senha-ficticia-unica-para-teste!';
  page.on('console', (msg) => {
    saida.push(msg.text());
    registrosConsole.push(
      Promise.all(
        msg.args().map((arg) => arg.jsonValue().catch(() => null)),
      ).then((args) => {
        saida.push(JSON.stringify(args));
      }),
    );
  });
  page.on('pageerror', (error) => saida.push(error.message));
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: examples.visitante.value }),
  );
  await page.route('**/api/v1/recuperacao/tentativas', (route) =>
    route.fulfill({
      json: {
        ...api.paths['/recuperacao/tentativas'].post.responses['200'].content[
          'application/json'
        ].examples.padrao.value,
        tentativa,
      },
    }),
  );
  await page.route('**/api/v1/recuperacao/validacoes', (route) =>
    route.fulfill({
      json: {
        ...api.paths['/recuperacao/validacoes'].post.responses['200'].content[
          'application/json'
        ].examples.padrao.value,
        autorizacao,
      },
    }),
  );
  await page.route('**/api/v1/recuperacao/redefinicoes', (route) =>
    route.fulfill({ status: 204 }),
  );
  async function verificar() {
    await Promise.all(registrosConsole);
    const persistido = await page.evaluate(async () => {
      const registros: string[] = [];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const request of await cache.keys()) {
          registros.push(request.url);
          const response = await cache.match(request);
          if (response) registros.push(await response.text());
        }
      }
      return JSON.stringify({
        url: location.href,
        history: history.state,
        local: { ...localStorage },
        session: { ...sessionStorage },
        caches: registros,
      });
    });
    for (const segredo of [tentativa, autorizacao, respostaFicticia, senha]) {
      expect(persistido).not.toContain(segredo);
      expect(saida.join('\n')).not.toContain(segredo);
    }
  }
  await page.goto('/');
  await page.goto('/recuperar-senha');
  await page.getByLabel('E-mail cadastrado').fill('cliente@example.test');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(
    page.getByRole('heading', { name: 'Responda à pergunta' }),
  ).toBeVisible();
  await verificar();
  await page
    .getByLabel('Qual era o nome do seu primeiro animal de estimação?')
    .fill(respostaFicticia);
  await page.getByRole('button', { name: 'Verificar resposta' }).click();
  await expect(
    page.getByRole('heading', { name: 'Crie uma nova senha' }),
  ).toBeVisible();
  await verificar();
  await page.getByLabel('Nova senha', { exact: true }).fill(senha);
  await page.getByLabel('Confirme a nova senha').fill(senha);
  await page.getByRole('button', { name: 'Salvar nova senha' }).click();
  await expect(page).toHaveURL(/\/entrar/);
  await verificar();
  await page.goBack();
  await verificar();
});

test('erros da recuperação devolvem foco à resposta e à confirmação', async ({
  page,
}) => {
  let validacoes = 0;
  const erro = (path: string, code: string) => {
    const entry = api.paths[path].post.responses['422'];
    const response = entry.$ref
      ? api.components.responses[entry.$ref.split('/').at(-1)]
      : entry;
    return response.content['application/json'].examples[code].value;
  };
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: examples.visitante.value }),
  );
  await page.route('**/api/v1/recuperacao/tentativas', (route) =>
    route.fulfill({
      json: {
        ...api.paths['/recuperacao/tentativas'].post.responses['200'].content[
          'application/json'
        ].examples.padrao.value,
        expiraEm: new Date(Date.now() + 60000).toISOString(),
      },
    }),
  );
  await page.route('**/api/v1/recuperacao/validacoes', (route) =>
    ++validacoes === 1
      ? route.fulfill({
          status: 422,
          json: erro('/recuperacao/validacoes', 'TENTATIVA_INVALIDA'),
        })
      : route.fulfill({
          json: api.paths['/recuperacao/validacoes'].post.responses['200']
            .content['application/json'].examples.padrao.value,
        }),
  );
  await page.route('**/api/v1/recuperacao/redefinicoes', (route) =>
    route.fulfill({
      status: 422,
      json: erro('/recuperacao/redefinicoes', 'SENHAS_DIVERGENTES'),
    }),
  );
  await page.goto('/recuperar-senha');
  await page.getByLabel('E-mail cadastrado').fill('cliente@example.test');
  await page.getByRole('button', { name: 'Continuar' }).click();
  const answer = page.getByLabel(
    'Qual era o nome do seu primeiro animal de estimação?',
  );
  await answer.fill('Pipoca');
  await page.getByRole('button', { name: 'Verificar resposta' }).click();
  await expect(
    page.getByText('Não foi possível confirmar a resposta.'),
  ).toBeVisible();
  await expect(answer).toBeFocused();
  await answer.fill('Pipoca');
  await page.getByRole('button', { name: 'Verificar resposta' }).click();
  await page
    .getByLabel('Nova senha', { exact: true })
    .fill('uma-senha-ficticia-longa');
  const confirmacao = page.getByLabel('Confirme a nova senha');
  await confirmacao.fill('uma-senha-ficticia-longa');
  await page.getByRole('button', { name: 'Salvar nova senha' }).click();
  await expect(confirmacao).toHaveAttribute('aria-invalid', 'true');
  await expect(confirmacao).toBeFocused();
});
