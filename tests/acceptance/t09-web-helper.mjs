import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(
  new URL('../../apps/web/package.json', import.meta.url),
);
const { chromium, expect: baseExpect } = require('@playwright/test');
const expect = baseExpect.configure({ timeout: 15000 });

export async function verificarJornadaWebT09(port, senha, endereco) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
  });
  const baseURL = `http://127.0.0.1:${port}`;
  let passo = 'primeiro acesso';
  async function entrar(email) {
    const contexto = await browser.newContext({
      baseURL,
      viewport: { width: 1280, height: 900 },
    });
    const page = await contexto.newPage();
    page.setDefaultTimeout(15000);
    await page.goto('/entrar');
    await page.getByLabel('E-mail', { exact: true }).fill(email);
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/primeiro-acesso/);
    await page
      .getByLabel('Pergunta', { exact: true })
      .selectOption('FILME_FAVORITO');
    await page.getByLabel(/^Resposta/).fill('Filme fictício');
    await page.getByRole('button', { name: 'Salvar e continuar' }).click();
    await expect(page).toHaveURL(/\/fila/);
    return page;
  }
  try {
    const ana = await entrar('analista1@example.test');
    const bruno = await entrar('analista2@example.test');
    const id = endereco.split('/').at(-1);
    assert.match(id, /^\d+$/);
    passo = 'assumir e abrir';
    const linha = ana.getByRole('row').filter({ hasText: `#${id}` });
    await linha.getByRole('button', { name: 'Assumir' }).click();
    await expect(
      ana.getByText(`Você assumiu o pedido #${id}.`, { exact: false }),
    ).toBeVisible();
    await linha.getByRole('link', { name: 'Abrir' }).click();
    await expect(ana).toHaveURL(new RegExp(`${endereco}$`));
    passo = 'revelação e documento';
    await ana.getByRole('button', { name: 'Mostrar Renda declarada' }).click();
    await expect(ana.getByText('R$ 4.000,00')).toBeVisible();
    await ana.getByRole('link', { name: 'Documentos', exact: true }).click();
    const [aba] = await Promise.all([
      ana.waitForEvent('popup'),
      ana.getByRole('button', { name: 'Abrir' }).first().click(),
    ]);
    await aba.close();
    await ana.getByRole('link', { name: 'Análise', exact: true }).click();
    passo = 'análise e tempo ativo';
    await ana.getByRole('button', { name: 'Iniciar análise' }).click();
    await expect(
      ana.getByRole('button', { name: 'Pausar', exact: true }),
    ).toBeVisible();
    await ana.getByRole('button', { name: 'Pausar', exact: true }).click();
    await expect(
      ana.getByRole('button', { name: 'Retomar análise' }),
    ).toBeVisible();
    await ana.getByRole('button', { name: 'Retomar análise' }).click();
    await expect(
      ana.getByRole('button', { name: 'Pausar', exact: true }),
    ).toBeVisible();
    passo = 'fechar página não pausa';
    let pausasAoFechar = 0;
    const observarPausa = (requisicao) => {
      if (
        requisicao.method() === 'POST' &&
        requisicao.url().endsWith('/analise/pausas')
      )
        pausasAoFechar++;
    };
    ana.context().on('request', observarPausa);
    const outraAba = await ana.context().newPage();
    await outraAba.goto(endereco);
    await expect(
      outraAba.getByRole('button', { name: 'Pausar', exact: true }),
    ).toBeVisible();
    await Promise.all([
      outraAba.waitForEvent('close'),
      outraAba.close({ runBeforeUnload: true }),
    ]);
    await ana.reload();
    await expect(
      ana.getByRole('button', { name: 'Pausar', exact: true }),
    ).toBeVisible();
    assert.equal(pausasAoFechar, 0);
    ana.context().off('request', observarPausa);
    passo = 'risco e conferência de renda';
    await ana.getByLabel('Nível de risco').selectOption('MEDIO');
    await ana.getByRole('button', { name: 'Salvar risco' }).click();
    await expect(ana.getByText('Risco salvo.')).toBeVisible();
    await ana.getByLabel('Renda mensal líquida comprovada').fill('3900');
    await ana
      .getByLabel('Justificativa')
      .fill('Conferência fictícia divergente.');
    await ana.getByRole('button', { name: 'Registrar conferência' }).click();
    await expect(ana.getByText(/Ajuste a oferta na aba Decisão/)).toBeVisible();
    await expect(
      ana.getByRole('link', { name: 'Ir para a Decisão' }),
    ).toBeVisible();
    passo = 'transferência';
    await ana.getByRole('button', { name: 'Transferir' }).click();
    const dialogo = ana.getByRole('dialog');
    await dialogo
      .getByRole('combobox')
      .selectOption({ label: 'Analista Demonstração 2' });
    await dialogo
      .getByRole('button', { name: 'Transferir', exact: true })
      .click();
    await expect(ana).toHaveURL(/\/fila/);
    await expect(
      ana.getByText(`Pedido #${id} transferido para Analista Demonstração 2.`),
    ).toBeVisible();
    await ana.goto(endereco);
    await expect(ana.getByText('Sem acesso a este pedido')).toBeVisible();
    await bruno.goto(endereco);
    await expect(
      bruno.getByRole('heading', { name: `Solicitação #${id}` }),
    ).toBeVisible();
    passo = 'retomada pelo novo responsável';
    await expect(bruno.getByText(/Pausada desde/)).toBeVisible();
    await bruno.getByRole('button', { name: 'Retomar análise' }).click();
    await expect(
      bruno.getByRole('button', { name: 'Pausar', exact: true }),
    ).toBeVisible();
  } catch (erro) {
    throw new Error(`Jornada real T09 falhou no passo: ${passo}.`, {
      cause: erro,
    });
  } finally {
    await browser.close();
  }
}
