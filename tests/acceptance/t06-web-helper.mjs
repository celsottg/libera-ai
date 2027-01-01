import { createRequire } from 'node:module';
import assert from 'node:assert/strict';

const require = createRequire(
  new URL('../../apps/web/package.json', import.meta.url),
);
const { chromium, expect: baseExpect } = require('@playwright/test');
const expect = baseExpect.configure({ timeout: 15000 });

// Reutiliza a pilha do aceite; fecha o navegador antes de qualquer spawnSync.
export async function verificarJornadaWebT06(port, obterLogs) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
  });
  let passo = 'abrir navegador';
  const sensiveis = [
    'jornada-web@example.test',
    '93541134780',
    '935.411.347-80',
    'analista-qa@example.test',
    'Uma senha ficticia inicial 173!',
    'Uma senha ficticia nova 174!',
    'Planeta de papel',
    'Credencial ficticia 1852!',
    'Filme fictício',
  ];
  const leituras = [];
  try {
    const page = await browser.newPage({
      baseURL: `http://127.0.0.1:${port}`,
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(15000);
    page.on('response', (r) => {
      if (
        /\/api\/v1\/(contexto|sessao|recuperacao\/(tentativas|validacoes))$/.test(
          new URL(r.url()).pathname,
        ) &&
        r.ok()
      ) {
        leituras.push(
          r
            .json()
            .then((body) => {
              for (const key of ['csrfToken', 'tentativa', 'autorizacao'])
                if (typeof body?.[key] === 'string') sensiveis.push(body[key]);
            })
            .catch(() => {}),
        );
      }
    });
    const email = 'jornada-web@example.test';
    const senha = 'Uma senha ficticia inicial 173!';
    const novaSenha = 'Uma senha ficticia nova 174!';
    const resposta = 'Planeta de papel';
    passo = 'cadastro';
    await page.goto('/cadastro');
    await page.getByLabel('Nome completo').fill('Pessoa Jornada');
    await page.getByLabel('E-mail', { exact: true }).fill(email);
    await page.getByLabel('CPF').fill('93541134780');
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await page
      .getByLabel('Pergunta para recuperar a senha')
      .selectOption('PRIMEIRO_ANIMAL');
    await page.getByLabel('Resposta', { exact: true }).fill(resposta);
    await page.getByRole('button', { name: 'Criar conta' }).click();
    await expect(page).toHaveURL(/\/entrar/);
    await expect(page.getByText('Conta criada')).toBeVisible();
    passo = 'entrar e recarregar';
    await page.getByLabel('E-mail', { exact: true }).fill(email);
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/minhas-solicitacoes/);
    await expect(
      page.getByRole('banner').getByText('Pessoa Jornada'),
    ).toBeVisible();
    sensiveis.push(
      ...(await page.context().cookies())
        .map((cookie) => cookie.value)
        .filter((value) => value.length > 12),
    );
    await page.reload();
    await expect(page).toHaveURL(/\/minhas-solicitacoes/);
    await expect(
      page.getByRole('banner').getByText('Pessoa Jornada'),
    ).toBeVisible();
    passo = 'simular crédito e conferir termos';
    await page.goto('/simular');
    await page.getByLabel('Valor', { exact: true }).fill('30000');
    await page.getByLabel('Prazo em meses').fill('24');
    await page.getByLabel('Finalidade').fill('Reforma fictícia');
    await page.getByRole('button', { name: 'Simular', exact: true }).click();
    const resultado = page
      .getByRole('heading', { name: 'Resultado da simulação' })
      .locator('..');
    for (const valor of [
      '1,00% a.m.',
      '1.412,20',
      '1.412,31',
      '3.892,91',
      '33.892,91',
    ])
      await expect(
        resultado.getByText(valor, { exact: false }).first(),
      ).toBeVisible();
    await page.getByRole('button', { name: 'Solicitar este crédito' }).click();
    await expect(page).toHaveURL(/\/solicitacoes\/nova$/);
    await expect(page.getByText('Crédito simulado')).toBeVisible();
    await page.reload();
    await expect(page).toHaveURL(/\/simular$/);
    passo = 'sair e recuperar senha';
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/entrar$/);
    await page.getByRole('link', { name: 'Esqueci minha senha' }).click();
    await page.getByLabel('E-mail cadastrado').fill(email);
    await page.getByRole('button', { name: 'Continuar' }).click();
    await page
      .getByLabel('Qual era o nome do seu primeiro animal de estimação?')
      .fill(resposta);
    await page.getByRole('button', { name: 'Verificar resposta' }).click();
    await page.getByLabel('Nova senha', { exact: true }).fill(novaSenha);
    await page.getByLabel('Confirme a nova senha').fill(novaSenha);
    await page.getByRole('button', { name: 'Salvar nova senha' }).click();
    await expect(page).toHaveURL(/\/entrar/);
    await expect(page.getByText('Senha redefinida')).toBeVisible();
    passo = 'recusar senha antiga e entrar com nova';
    await page.getByLabel('E-mail', { exact: true }).fill(email);
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.getByText(/E-mail ou senha inválidos/i)).toBeVisible();
    await page.getByLabel('Senha', { exact: true }).fill(novaSenha);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/minhas-solicitacoes/);
    await page.getByRole('button', { name: 'Menu' }).click();
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/entrar$/);
    passo = 'primeiro acesso do analista';
    await page
      .getByLabel('E-mail', { exact: true })
      .fill('analista-qa@example.test');
    await page
      .getByLabel('Senha', { exact: true })
      .fill('Credencial ficticia 1852!');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/primeiro-acesso/);
    sensiveis.push(
      ...(await page.context().cookies())
        .map((cookie) => cookie.value)
        .filter((value) => value.length > 12),
    );
    await page
      .getByLabel('Pergunta', { exact: true })
      .selectOption('FILME_FAVORITO');
    await page.getByLabel('Resposta', { exact: true }).fill('Filme fictício');
    await page.getByRole('button', { name: 'Salvar e continuar' }).click();
    await expect(page).toHaveURL(/\/fila/);
    await Promise.allSettled(leituras);
  } catch {
    throw new Error(`Jornada web T06 falhou no passo: ${passo}.`);
  } finally {
    await browser.close();
  }
  const logs = obterLogs();
  for (const valor of sensiveis)
    assert.ok(
      !logs.includes(valor),
      'Logs não devem conter dados sensíveis da jornada web.',
    );
}
