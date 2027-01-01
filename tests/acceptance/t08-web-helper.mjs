import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(
  new URL('../../apps/web/package.json', import.meta.url),
);
const { chromium, expect: baseExpect } = require('@playwright/test');
const expect = baseExpect.configure({ timeout: 15000 });

export async function verificarJornadaWebT08(port) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    headless: true,
  });
  const origem = `http://127.0.0.1:${port}`;
  let passo = 'cadastro do titular';
  const senha = 'Senha ficticia de jornada 1842!';
  async function cadastrar(page, nome, email, cpf) {
    await page.goto('/cadastro');
    await page.getByLabel('Nome completo').fill(nome);
    await page.getByLabel('E-mail', { exact: true }).fill(email);
    await page.getByLabel('CPF').fill(cpf);
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await page
      .getByLabel('Pergunta para recuperar a senha')
      .selectOption('PRIMEIRO_ANIMAL');
    await page.getByLabel('Resposta', { exact: true }).fill('Planeta de papel');
    await page.getByRole('button', { name: 'Criar conta' }).click();
    await expect(page).toHaveURL(/\/entrar/);
    await page.getByLabel('E-mail', { exact: true }).fill(email);
    await page.getByLabel('Senha', { exact: true }).fill(senha);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/minhas-solicitacoes/);
  }
  try {
    const page = await browser.newPage({
      baseURL: origem,
      viewport: { width: 390, height: 844 },
    });
    page.setDefaultTimeout(15000);
    await cadastrar(
      page,
      'Pessoa Teste T08',
      'jornada-t08@example.test',
      '31415926590',
    );
    passo = 'limites de upload com Storage e proxy reais';
    const limites = await page.evaluate(async () => {
      const contexto = await (await fetch('/api/v1/contexto')).json();
      const chaveEnvio = crypto.randomUUID();
      const resultados = [];
      for (const tamanho of [5_000_000, 5_000_001, 6_000_001]) {
        const bytes = new Uint8Array(tamanho);
        bytes.set(new TextEncoder().encode('%PDF-1.7'));
        const corpo = new FormData();
        corpo.set('destino', 'INICIAL');
        corpo.set('chaveEnvio', chaveEnvio);
        corpo.set('categoria', 'IDENTIDADE');
        corpo.set(
          'arquivo',
          new File([bytes], 'limite.pdf', { type: 'application/pdf' }),
        );
        const r = await fetch('/api/v1/arquivos-temporarios', {
          method: 'POST',
          headers: { 'X-CSRF-Token': contexto.csrfToken },
          body: corpo,
        });
        const tipo = r.headers.get('content-type') || '';
        resultados.push({
          status: r.status,
          tipo,
          codigo: tipo.includes('application/json')
            ? (await r.json()).codigo
            : null,
        });
      }
      return resultados;
    });
    assert.equal(limites[0].status, 201);
    assert.equal(limites[1].status, 413);
    assert.equal(limites[1].codigo, 'ARQUIVO_GRANDE');
    assert.equal(limites[2].status, 413);
    assert.ok(!limites[2].tipo.includes('application/json'));
    passo = 'simulação e documentos';
    await page.goto('/simular');
    await page.getByLabel('Valor', { exact: true }).fill('30000');
    await page.getByLabel('Prazo em meses').fill('24');
    await page.getByLabel('Finalidade').fill('Reforma fictícia');
    await page.getByRole('button', { name: 'Simular', exact: true }).click();
    await page.getByRole('button', { name: 'Solicitar este crédito' }).click();
    await page.getByLabel('Renda mensal líquida').fill('4000');
    await page.getByRole('button', { name: 'Continuar' }).click();
    const tipos = page.getByLabel('Tipo de documento');
    await tipos.nth(0).selectOption('RG');
    await tipos.nth(1).selectOption('HOLERITE');
    const arquivos = page.locator('input[type=file]');
    const pdf = Buffer.from('%PDF-1.7\nconteúdo fictício');
    await arquivos.nth(0).setInputFiles({
      name: 'identidade.pdf',
      mimeType: 'application/pdf',
      buffer: pdf,
    });
    await expect(
      page
        .getByRole('region', { name: 'Documento de identidade' })
        .getByText(/enviado/i),
    ).toBeVisible();
    await arquivos.nth(1).setInputFiles({
      name: 'renda.pdf',
      mimeType: 'application/pdf',
      buffer: pdf,
    });
    await expect(
      page
        .getByRole('region', { name: 'Comprovante de renda' })
        .getByText(/enviado/i),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Continuar' }).click();
    passo = 'registro e protocolo';
    await page.getByRole('button', { name: 'Enviar solicitação' }).click();
    await expect(
      page.getByText(/Solicitação enviada\. Seu protocolo é #\d+/),
    ).toBeVisible();
    const endereco = new URL(page.url()).pathname;
    assert.match(endereco, /^\/solicitacoes\/\d+$/);
    passo = 'revelação e abertura';
    await page.getByRole('button', { name: 'Mostrar Renda declarada' }).click();
    await expect(page.getByText('R$ 4.000,00')).toBeVisible();
    await page.getByRole('button', { name: /Ocultar/i }).click();
    await expect(page.getByText('R$ 4.000,00')).toHaveCount(0);
    await page.getByRole('link', { name: 'Documentos', exact: true }).click();
    const [aba] = await Promise.all([
      page.waitForEvent('popup'),
      page.getByRole('button', { name: 'Abrir' }).first().click(),
    ]);
    await aba.close();
    passo = 'lista e isolamento';
    await page.goto('/minhas-solicitacoes');
    await expect(
      page.locator(`a[href="${endereco}"]`).filter({ visible: true }),
    ).toBeVisible();
    const outro = await browser.newPage({
      baseURL: origem,
      viewport: { width: 390, height: 844 },
    });
    await cadastrar(
      outro,
      'Outra Pessoa T08',
      'outra-t08@example.test',
      '27182818205',
    );
    await outro.goto(endereco);
    await expect(outro.getByText('Pedido não encontrado')).toBeVisible();
    return endereco;
  } catch (erro) {
    throw new Error(`Jornada real T08 falhou no passo: ${passo}.`, {
      cause: erro,
    });
  } finally {
    await browser.close();
  }
}
