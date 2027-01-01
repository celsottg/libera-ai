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
const exemplo = (path: string, metodo: string, status: string, nome: string) =>
  api.paths[path][metodo].responses[status].content['application/json']
    .examples[nome].value;
const cliente = exemplo('/contexto', 'get', '200', 'cliente');
const catalogo = exemplo('/modalidades', 'get', '200', 'vigentes');
const simulacao = exemplo('/simulacoes', 'post', '200', 'padrao');
async function captura(page: Page, info: TestInfo, nome: string) {
  const dir = process.env.T08_CAPTURE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({
    path: join(dir, `${nome}-${info.project.name}.png`),
    fullPage: true,
  });
}
async function acessivel(page: Page) {
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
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
test('passos do pedido permitem teclado, têm foco no título e são acessíveis', async ({
  page,
}, info) => {
  await page.goto('/simular');
  await page.getByLabel('Valor', { exact: true }).fill('30000');
  await page.getByLabel('Prazo em meses').fill('24');
  await page.getByLabel('Finalidade').fill('Reforma fictícia');
  await page.getByRole('button', { name: 'Simular', exact: true }).click();
  await page.getByRole('button', { name: 'Solicitar este crédito' }).click();
  await expect(page.getByLabel('Renda mensal líquida')).toBeVisible();
  await captura(page, info, 'renda');
  await acessivel(page);
  await page.getByLabel('Renda mensal líquida').fill('4000');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(
    page.getByRole('heading', { name: 'Documentos', exact: true }),
  ).toBeFocused();
  await captura(page, info, 'documentos');
  await acessivel(page);
});

async function ateDocumentos(page: Page) {
  await page.goto('/simular');
  await page.getByLabel('Valor', { exact: true }).fill('30000');
  await page.getByLabel('Prazo em meses').fill('24');
  await page.getByLabel('Finalidade').fill('Reforma fictícia');
  await page.getByRole('button', { name: 'Simular', exact: true }).click();
  await page.getByRole('button', { name: 'Solicitar este crédito' }).click();
  await page.getByLabel('Renda mensal líquida').fill('4000');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByLabel('Tipo de documento').nth(0).selectOption('RG');
  await page.getByLabel('Tipo de documento').nth(1).selectOption('HOLERITE');
}
async function enviarArquivos(page: Page) {
  const arquivos = page.locator('input[type=file]');
  const pdf = Buffer.from('%PDF-1.7');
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
  await expect(
    page.getByRole('heading', { name: 'Confira antes de enviar' }),
  ).toBeVisible();
}
async function simularEnvio(page: Page) {
  let numero = 0;
  await page.route('**/api/v1/arquivos-temporarios', (route) =>
    route.fulfill({
      status: 201,
      json: {
        referencia: `ref-${++numero}`,
        expiraEm: '2030-01-01T12:30:00.000Z',
        tipoMime: 'application/pdf',
        tamanhoBytes: 8,
      },
    }),
  );
}
test('captura arquivo recusado, revisão e referência vencida', async ({
  page,
}, info) => {
  await simularEnvio(page);
  await page.route('**/api/v1/solicitacoes', (route) =>
    route.fulfill({
      status: 409,
      json: {
        codigo: 'REFERENCIA_EXPIRADA',
        mensagem: 'Reenvie os arquivos indicados.',
        erros: [
          {
            campo: 'identidade.referencias[0]',
            codigo: 'CAMPO_INVALIDO',
            mensagem: 'Arquivo vencido.',
          },
        ],
      },
    }),
  );
  await ateDocumentos(page);
  await page
    .locator('input[type=file]')
    .nth(0)
    .setInputFiles({
      name: 'acima-do-limite.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.alloc(5_000_001),
    });
  await expect(page.getByText(/Acima de 5 MB/i)).toBeVisible();
  await captura(page, info, 'arquivo-recusado');
  await enviarArquivos(page);
  await captura(page, info, 'revisao');
  await acessivel(page);
  await page.getByRole('button', { name: 'Enviar solicitação' }).click();
  await expect(page.getByText(/Arquivo vencido/i)).toBeVisible();
  await captura(page, info, 'arquivo-vencido');
});

test('captura condições alteradas e exige confirmação nova', async ({
  page,
}, info) => {
  await simularEnvio(page);
  let envios = 0;
  await page.route('**/api/v1/solicitacoes', (route) => {
    envios++;
    return route.fulfill({
      status: 409,
      json: {
        codigo: 'CATALOGO_ALTERADO',
        mensagem: 'As condições mudaram.',
        novaSimulacao: {
          ...simulacao,
          versaoModalidade: 2,
          taxaMensal: '0.02',
          parcelaRegularCentavos: 158613,
          ultimaParcelaCentavos: 158622,
          maiorParcelaCentavos: 158622,
          jurosCentavos: 806721,
          totalCentavos: 3806721,
        },
      },
    });
  });
  await ateDocumentos(page);
  await enviarArquivos(page);
  await page.getByRole('button', { name: 'Enviar solicitação' }).click();
  await expect(
    page.getByText('As condições mudaram', { exact: true }),
  ).toBeVisible();
  expect(envios).toBe(1);
  await expect(
    page.getByRole('button', { name: 'Confirmar e enviar' }),
  ).toBeFocused();
  await captura(page, info, 'condicoes-alteradas');
});

test('captura envio sem confirmação sem repetir automaticamente', async ({
  page,
}, info) => {
  await simularEnvio(page);
  let envios = 0;
  await page.route('**/api/v1/solicitacoes', (route) => {
    envios++;
    return route.abort('failed');
  });
  await ateDocumentos(page);
  await enviarArquivos(page);
  await page.getByRole('button', { name: 'Enviar solicitação' }).click();
  await expect(
    page.getByText('Não foi possível confirmar o envio'),
  ).toBeVisible();
  expect(envios).toBe(1);
  await expect(
    page.getByRole('button', { name: 'Tentar de novo' }),
  ).toBeFocused();
  for (const nome of ['Ver minhas solicitações', 'Alterar a simulação']) {
    const link = await page.getByRole('link', { name: nome }).boundingBox();
    expect(link!.height).toBeGreaterThanOrEqual(44);
  }
  await captura(page, info, 'envio-sem-confirmacao');
});

test('captura pedido, campo, documentos, listas e pedido inexistente', async ({
  page,
}, info) => {
  await simularEnvio(page);
  const exemploDetalhe = exemplo('/solicitacoes/{id}', 'get', '200', 'titular');
  const detalhe = {
    ...exemploDetalhe,
    status: 'SOLICITADA',
    versao: 1,
    rendaComprovadaMascarada: null,
    cronologia: exemploDetalhe.cronologia.slice(0, 1),
  };
  const lista = exemplo('/minhas-solicitacoes', 'get', '200', 'padrao');
  let listaVazia = false;
  let existe = true;
  await page.route('**/api/v1/solicitacoes/1042/revelacoes', (route) =>
    route.fulfill({
      json: { campo: 'RENDA_DECLARADA', valorCentavos: 400000 },
    }),
  );
  await page.route('**/api/v1/solicitacoes/1042', (route) =>
    existe
      ? route.fulfill({ json: detalhe })
      : route.fulfill({
          status: 404,
          json: {
            codigo: 'NAO_ENCONTRADO',
            mensagem: 'Recurso não encontrado.',
          },
        }),
  );
  await page.route('**/api/v1/minhas-solicitacoes*', (route) =>
    route.fulfill({
      json: listaVazia ? { ...lista, itens: [], total: 0 } : lista,
    }),
  );
  await page.route('**/api/v1/solicitacoes', (route) =>
    route.fulfill({
      status: 201,
      json: exemplo('/solicitacoes', 'post', '201', 'padrao'),
    }),
  );
  await ateDocumentos(page);
  await enviarArquivos(page);
  await page.getByRole('button', { name: 'Enviar solicitação' }).click();
  await expect(
    page.getByText(/Solicitação enviada\. Seu protocolo/),
  ).toBeVisible();
  await captura(page, info, 'pedido-enviado');
  await page.getByRole('button', { name: 'Mostrar Renda declarada' }).click();
  await expect(page.getByText('R$ 4.000,00')).toBeVisible();
  await captura(page, info, 'campo-revelado');
  await page.getByRole('link', { name: 'Documentos', exact: true }).click();
  await expect(page.getByText('documento-ficticio-66.pdf')).toBeVisible();
  await captura(page, info, 'pedido-documentos');
  await page.goto('/minhas-solicitacoes');
  await expect(
    page.locator('a[href="/solicitacoes/1042"]').filter({ visible: true }),
  ).toBeVisible();
  await captura(page, info, 'minhas-com-itens');
  listaVazia = true;
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Você ainda não tem solicitações' }),
  ).toBeVisible();
  await captura(page, info, 'minhas-vazia');
  existe = false;
  await page.goto('/solicitacoes/1042');
  await expect(page.getByText('Pedido não encontrado')).toBeVisible();
  await captura(page, info, 'pedido-nao-encontrado');
});

test('Resumo agrupa os cartões e coloca Andamento ao lado apenas em tela larga', async ({
  page,
}, info) => {
  await page.route('**/api/v1/solicitacoes/1042', (route) =>
    route.fulfill({
      json: exemplo('/solicitacoes/{id}', 'get', '200', 'vencidaAntesDaRotina'),
    }),
  );
  await page.goto('/solicitacoes/1042');
  const caixa = async (titulo: string) => {
    const cartao = page
      .getByRole('heading', { name: titulo, exact: true })
      .locator('..');
    await expect(cartao).toBeVisible();
    return (await cartao.boundingBox())!;
  };
  const pedido = await caixa('Seu pedido');
  const dados = await caixa('Seus dados');
  const proposta = await caixa('Proposta');
  const andamento = await caixa('Andamento');
  expect(dados.x).toBeCloseTo(pedido.x, 0);
  expect(proposta.x).toBeCloseTo(pedido.x, 0);
  if (info.project.name === 'desktop') {
    expect(andamento.x - pedido.x - pedido.width).toBeCloseTo(24, 0);
    expect(andamento.y).toBeCloseTo(pedido.y, 0);
    expect(pedido.width / andamento.width).toBeCloseTo(1.25, 2);
  } else {
    expect(andamento.x).toBeCloseTo(pedido.x, 0);
    expect(andamento.y).toBeGreaterThan(proposta.y + proposta.height);
  }
  await acessivel(page);
});

test('histórico do navegador não recupera etapas nem reenvia pedido confirmado', async ({
  page,
}) => {
  await simularEnvio(page);
  let envios = 0;
  await page.route('**/api/v1/solicitacoes', (route) => {
    envios++;
    return route.fulfill({
      status: 201,
      json: exemplo('/solicitacoes', 'post', '201', 'padrao'),
    });
  });
  await page.route('**/api/v1/solicitacoes/1042', (route) =>
    route.fulfill({
      json: exemplo('/solicitacoes/{id}', 'get', '200', 'titular'),
    }),
  );
  for (const etapa of ['Renda', 'Documentos', 'Revisão']) {
    await ateDocumentos(page);
    if (etapa === 'Renda')
      await page.getByRole('button', { name: 'Voltar' }).click();
    if (etapa === 'Revisão') await enviarArquivos(page);
    await expect(
      page.getByRole('heading', {
        name: etapa === 'Revisão' ? 'Confira antes de enviar' : etapa,
        exact: true,
      }),
    ).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/simular$/);
    await page.goForward();
    await expect(page).toHaveURL(/\/simular$/);
    await expect(page.getByLabel('Valor', { exact: true })).toBeEmpty();
    expect(envios).toBe(0);
  }
  await ateDocumentos(page);
  await enviarArquivos(page);
  const entradasAntes = await page.evaluate(() => history.length);
  await page.getByRole('button', { name: 'Enviar solicitação' }).click();
  await expect(page.getByText(/Solicitação enviada/)).toBeVisible();
  expect(await page.evaluate(() => history.length)).toBe(entradasAntes);
  await page.goBack();
  await expect(page).toHaveURL(/\/simular$/);
  await page.goForward();
  await expect(page).toHaveURL(/\/solicitacoes\/1042$/);
  await expect(
    page.getByRole('heading', { name: 'Solicitação #1042' }),
  ).toBeVisible();
  await expect(page.getByText(/Solicitação enviada/)).toHaveCount(0);
  expect(envios).toBe(1);
});

test('recupera foco após upload, nova tentativa, remoção e paginação', async ({
  page,
}) => {
  let envios = 0;
  await page.route('**/api/v1/arquivos-temporarios', (route) =>
    ++envios === 1
      ? route.fulfill({
          status: 503,
          json: {
            codigo: 'SERVICO_INDISPONIVEL',
            mensagem: 'Serviço indisponível.',
          },
        })
      : route.fulfill({
          status: 201,
          json: {
            referencia: 'ref-ficticia',
            expiraEm: '2030-01-01T12:30:00.000Z',
            tipoMime: 'application/pdf',
            tamanhoBytes: 8,
          },
        }),
  );
  await ateDocumentos(page);
  const grupo = page.getByRole('region', { name: 'Documento de identidade' });
  const adicionar = grupo.getByRole('button', { name: 'Adicionar arquivo' });
  await adicionar.focus();
  const escolher = page.waitForEvent('filechooser');
  await adicionar.press('Enter');
  await (
    await escolher
  ).setFiles({
    name: 'identidade-📄.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7'),
  });
  const tentar = grupo.getByRole('button', { name: 'Tentar de novo' });
  await expect(tentar).toBeVisible();
  await expect(adicionar).toBeFocused();
  await tentar.press('Enter');
  await expect(grupo.getByText(/· enviado$/)).toBeVisible();
  await expect(adicionar).toBeFocused();
  await grupo
    .getByRole('button', { name: 'Remover identidade-📄.pdf' })
    .press('Enter');
  await expect(adicionar).toBeFocused();

  const lista = exemplo('/minhas-solicitacoes', 'get', '200', 'padrao');
  await page.route(/\/api\/v1\/minhas-solicitacoes(?:\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        ...lista,
        tamanho: 1,
        total: 2,
        pagina: Number(
          new URL(route.request().url()).searchParams.get('pagina') ?? '1',
        ),
      },
    }),
  );
  await page.goto('/minhas-solicitacoes');
  await page.getByRole('link', { name: 'Próxima' }).press('Enter');
  await expect(page).toHaveURL(/pagina=2$/);
  await expect(page.getByText('Página 2 de 2')).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'Minhas solicitações' }),
  ).toBeFocused();
});
