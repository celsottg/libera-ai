import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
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

async function preparar(page: Page) {
  const contexto = structuredClone(
    exemplo('/contexto', 'analistaPrimeiroAcesso'),
  );
  contexto.usuario.configurarPergunta = false;
  const detalhe = {
    ...structuredClone(exemplo('/solicitacoes/{id}', 'responsavel')),
    conferencia: null,
    rendaComprovadaMascarada: null,
  };
  await page.route('**/api/v1/contexto', (route) =>
    route.fulfill({ json: contexto }),
  );
  await page.route('**/api/v1/solicitacoes/1042', (route) =>
    route.fulfill({ json: detalhe }),
  );
  await page.goto('/solicitacoes/1042');
  return detalhe;
}

test('W5 digitação e foco sobrevivem a pausa em andamento', async ({
  page,
}) => {
  let liberar!: () => void;
  let recebida!: () => void;
  const espera = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  const iniciou = new Promise<void>((resolve) => {
    recebida = resolve;
  });
  await page.route(
    '**/api/v1/solicitacoes/1042/analise/pausas',
    async (route) => {
      recebida();
      await espera;
      await route.fulfill({
        json: {
          intervalo: {
            intervaloId: '46',
            iniciadoEm: '2026-12-17T12:42:00.000Z',
            encerradoEm: '2026-12-17T12:50:00.000Z',
          },
          tempoAtivoMs: 1200000,
        },
      });
    },
  );
  await preparar(page);
  const justificativa = page.getByLabel('Justificativa');
  await justificativa.fill('abc');
  await page.getByRole('button', { name: 'Pausar', exact: true }).click();
  await iniciou;
  await justificativa.focus();
  await justificativa.pressSequentially('def');
  liberar();
  await expect(
    page.getByRole('button', { name: 'Pausar', exact: true }),
  ).toBeEnabled();
  await expect(justificativa).toHaveValue('abcdef');
  await expect(justificativa).toBeFocused();
});

test('W5 pausar pelo teclado devolve foco a Retomar', async ({ page }) => {
  const detalhe = await preparar(page);
  await page.route('**/api/v1/solicitacoes/1042/analise/pausas', (route) => {
    detalhe.relogio.ultimoIntervalo.encerradoEm = '2026-12-17T12:50:00.000Z';
    return route.fulfill({
      json: {
        intervalo: detalhe.relogio.ultimoIntervalo,
        tempoAtivoMs: 1200000,
      },
    });
  });
  const pausar = page.getByRole('button', { name: 'Pausar', exact: true });
  await pausar.focus();
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Retomar análise' }),
  ).toBeFocused();
});

test('resposta S10 preserva texto e foco de quem digita justificativa', async ({
  page,
}) => {
  let liberar!: () => void;
  let recebida!: () => void;
  const espera = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  const iniciou = new Promise<void>((resolve) => {
    recebida = resolve;
  });
  const detalhe = await preparar(page);
  await page.route('**/api/v1/solicitacoes/1042/risco', async (route) => {
    recebida();
    await espera;
    detalhe.versao = 8;
    detalhe.risco = 'ALTO';
    await route.fulfill({ json: { id: '1042', versao: 8, risco: 'ALTO' } });
  });
  await page.getByLabel('Nível de risco').selectOption('ALTO');
  await page.getByRole('button', { name: 'Salvar risco' }).click();
  await iniciou;
  const justificativa = page.getByLabel('Justificativa');
  await justificativa.focus();
  await justificativa.pressSequentially('Texto fictício');
  liberar();
  await expect(page.getByText('Risco salvo.')).toBeVisible();
  await expect(justificativa).toHaveValue('Texto fictício');
  await expect(justificativa).toBeFocused();
});

test('W6 limite conta pontos de código de emojis antes de enviar', async ({
  page,
}) => {
  let envios = 0;
  let enviado: { justificativa?: string } | undefined;
  await page.route(
    '**/api/v1/solicitacoes/1042/conferencias-renda',
    async (route) => {
      envios++;
      enviado = route.request().postDataJSON();
      await route.fulfill({
        status: 500,
        json: { codigo: 'ERRO_INTERNO', mensagem: 'Falha fictícia.' },
      });
    },
  );
  await preparar(page);
  await page.getByLabel('Renda mensal líquida comprovada').fill('3900');
  const justificativa = page.getByLabel('Justificativa');
  await justificativa.fill('😀'.repeat(1001));
  await page.getByRole('button', { name: 'Registrar conferência' }).click();
  await expect(justificativa).toHaveAttribute('aria-invalid', 'true');
  expect(envios).toBe(0);
  await justificativa.fill('😀'.repeat(1000));
  await page.getByRole('button', { name: 'Registrar conferência' }).click();
  await expect.poll(() => envios).toBe(1);
  expect(enviado?.justificativa).toBe('😀'.repeat(1000));
});

test('análise é acessível e sem rolagem horizontal', async ({ page }) => {
  await preparar(page);
  await expect(
    page.getByLabel('Renda mensal líquida comprovada'),
  ).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test('largura das ações segue os protótipos em celular e computador', async ({
  page,
}) => {
  await preparar(page);
  async function medir(nome: string, tipo: 'button' | 'link' = 'button') {
    const elemento = page.getByRole(tipo, { name: nome, exact: true });
    await expect(elemento).toBeVisible();
    const medidas = await elemento.evaluate((el) => {
      const cartao = el.closest('section')!;
      const estilo = getComputedStyle(cartao);
      const larguraUtil =
        cartao.clientWidth -
        parseFloat(estilo.paddingLeft) -
        parseFloat(estilo.paddingRight);
      const b = el.getBoundingClientRect();
      const c = cartao.getBoundingClientRect();
      return {
        botao: b.width,
        larguraUtil,
        esquerda: Math.abs(
          b.left -
            (c.left + cartao.clientLeft + parseFloat(estilo.paddingLeft)),
        ),
        direita: Math.abs(
          b.right -
            (c.left +
              cartao.clientLeft +
              cartao.clientWidth -
              parseFloat(estilo.paddingRight)),
        ),
      };
    });
    if (page.viewportSize()!.width < 768)
      expect(Math.abs(medidas.botao - medidas.larguraUtil)).toBeLessThanOrEqual(
        2,
      );
    else {
      expect(medidas.botao).toBeLessThan(medidas.larguraUtil - 20);
      expect(
        tipo === 'link' ? medidas.esquerda : medidas.direita,
      ).toBeLessThanOrEqual(2);
    }
  }
  for (const nome of ['Pausar', 'Salvar risco', 'Registrar conferência'])
    await medir(nome);
  await medir('Ver documentos', 'link');
  let solicitada = {
    ...structuredClone(exemplo('/solicitacoes/{id}', 'responsavel')),
    status: 'SOLICITADA',
    risco: null,
    conferencia: null,
    rendaComprovadaMascarada: null,
    relogio: { ultimoIntervalo: null, tempoAtivoMs: 0 },
  };
  await page.route('**/api/v1/solicitacoes/1042', (route) =>
    route.fulfill({ json: solicitada }),
  );
  await page.reload();
  await medir('Iniciar análise');
  solicitada = {
    ...structuredClone(exemplo('/solicitacoes/{id}', 'responsavel')),
    conferencia: null,
    rendaComprovadaMascarada: null,
  };
  solicitada.relogio.ultimoIntervalo.encerradoEm = '2026-12-17T12:50:00.000Z';
  await page.reload();
  await medir('Retomar análise');
  solicitada.conferencia = {
    versaoDocumentoId: '82',
    conferidaEm: '2026-12-17T12:50:00.000Z',
    excedeLimite: false,
  };
  solicitada.rendaComprovadaMascarada = 'R$ ••••,••';
  await page.reload();
  await medir('Registrar nova conferência');
});

const capturas = [
  'solicitada',
  'em-contagem',
  'pausada',
  'risco-salvo',
  'formulario',
  'justificativa-obrigatoria',
  'renda-acima',
  'renda-dentro',
  'conferencia-vigente',
  'comprovante-alterado',
  'contagem-alterada',
  'sem-confirmacao',
  'acao-em-andamento',
] as const;

test.describe('capturas QA T10', () => {
  test.skip(!process.env.T10_QA_CAPTURAS, 'Capturas solicitadas separadamente');
  for (const cenario of capturas) {
    test(cenario, async ({ page }) => {
      const { join } = await import('node:path');
      const contexto = structuredClone(
        exemplo('/contexto', 'analistaPrimeiroAcesso'),
      );
      contexto.usuario.configurarPergunta = false;
      let detalhe = structuredClone(
        exemplo('/solicitacoes/{id}', 'responsavel'),
      );
      detalhe.conferencia = null;
      detalhe.rendaComprovadaMascarada = null;
      if (cenario === 'solicitada') {
        detalhe.status = 'SOLICITADA';
        detalhe.risco = null;
        detalhe.relogio = { ultimoIntervalo: null, tempoAtivoMs: 0 };
      }
      if (cenario === 'pausada')
        detalhe.relogio.ultimoIntervalo.encerradoEm =
          '2026-12-17T12:50:00.000Z';
      if (cenario === 'conferencia-vigente') {
        detalhe.conferencia = {
          versaoDocumentoId: '82',
          conferidaEm: '2026-12-17T12:50:00.000Z',
          excedeLimite: false,
        };
        detalhe.rendaComprovadaMascarada = 'R$ ••••,••';
      }
      await page.route('**/api/v1/contexto', (route) =>
        route.fulfill({ json: contexto }),
      );
      await page.route('**/api/v1/solicitacoes/1042', (route) =>
        route.fulfill({ json: detalhe }),
      );
      await page.route('**/api/v1/solicitacoes/1042/risco', (route) => {
        detalhe = { ...detalhe, versao: 8, risco: 'ALTO' };
        return route.fulfill({
          json: { id: '1042', versao: 8, risco: 'ALTO' },
        });
      });
      let liberarPausa!: () => void;
      const pausaPendente = new Promise<void>((resolve) => {
        liberarPausa = resolve;
      });
      await page.route(
        '**/api/v1/solicitacoes/1042/analise/pausas',
        async (route) => {
          if (cenario === 'acao-em-andamento') await pausaPendente;
          detalhe.relogio.ultimoIntervalo.encerradoEm =
            '2026-12-17T12:50:00.000Z';
          if (cenario === 'contagem-alterada')
            return route.fulfill({
              status: 409,
              json: {
                codigo: 'INTERVALO_ALTERADO',
                mensagem: 'Intervalo alterado.',
              },
            });
          return route.fulfill({
            json: {
              intervalo: detalhe.relogio.ultimoIntervalo,
              tempoAtivoMs: 1200000,
            },
          });
        },
      );
      await page.route(
        '**/api/v1/solicitacoes/1042/conferencias-renda',
        (route) => {
          if (cenario === 'justificativa-obrigatoria')
            return route.fulfill({
              status: 422,
              json: {
                codigo: 'JUSTIFICATIVA_OBRIGATORIA',
                mensagem: 'Informe a justificativa.',
              },
            });
          if (cenario === 'sem-confirmacao') return route.abort('failed');
          if (cenario === 'comprovante-alterado') {
            detalhe.versao = 8;
            const renda = detalhe.documentos.find(
              (doc: { categoria: string }) => doc.categoria === 'RENDA',
            );
            renda.versoes.push({
              ...renda.versoes[0],
              versaoDocumentoId: '83',
              numero: 2,
            });
            return route.fulfill({
              status: 409,
              json: {
                codigo: 'VERSAO_DESATUALIZADA',
                mensagem: 'Pedido alterado.',
              },
            });
          }
          const conferencia = {
            versaoDocumentoId: '82',
            conferidaEm: '2026-12-17T12:50:00.000Z',
            excedeLimite: cenario === 'renda-acima',
          };
          detalhe = {
            ...detalhe,
            versao: 8,
            conferencia,
            rendaComprovadaMascarada: 'R$ ••••,••',
          };
          return route.fulfill({
            json: {
              id: '1042',
              versao: 8,
              conferencia,
              minutaExcedeLimite: null,
            },
          });
        },
      );
      await page.goto('/solicitacoes/1042');
      await expect(
        page.getByRole('heading', { name: 'Solicitação #1042' }),
      ).toBeVisible();
      if (cenario === 'formulario') {
        await page.getByLabel('Renda mensal líquida comprovada').fill('3900');
        await page.getByLabel('Justificativa').focus();
      }
      if (cenario === 'risco-salvo') {
        await page.getByLabel('Nível de risco').selectOption('ALTO');
        await page.getByRole('button', { name: 'Salvar risco' }).click();
        await expect(page.getByText('Risco salvo.')).toBeVisible();
      }
      if (
        [
          'justificativa-obrigatoria',
          'renda-acima',
          'renda-dentro',
          'comprovante-alterado',
          'sem-confirmacao',
        ].includes(cenario)
      ) {
        await page
          .getByLabel('Renda mensal líquida comprovada')
          .fill(cenario === 'renda-dentro' ? '5000' : '3900');
        if (cenario !== 'justificativa-obrigatoria')
          await page.getByLabel('Justificativa').fill('Divergência fictícia.');
        await page
          .getByRole('button', { name: 'Registrar conferência' })
          .click();
        if (cenario === 'justificativa-obrigatoria')
          await expect(page.getByLabel('Justificativa')).toHaveAttribute(
            'aria-invalid',
            'true',
          );
        if (cenario === 'renda-acima')
          await expect(
            page.getByRole('link', { name: 'Ir para a Decisão' }),
          ).toBeVisible();
        if (cenario === 'renda-dentro')
          await expect(
            page.getByRole('button', { name: 'Registrar nova conferência' }),
          ).toBeVisible();
        if (cenario === 'comprovante-alterado')
          await expect(
            page.getByText(
              'O comprovante mudou. Confira a versão atual antes de registrar.',
            ),
          ).toBeVisible();
        if (cenario === 'sem-confirmacao')
          await expect(
            page.getByText(
              'Não foi possível confirmar a ação. Confira o pedido atualizado.',
            ),
          ).toBeVisible();
      }
      if (cenario === 'contagem-alterada') {
        await page.getByRole('button', { name: 'Pausar', exact: true }).click();
        await expect(
          page.getByText('A contagem mudou. Confira o tempo atual.'),
        ).toBeVisible();
      }
      if (cenario === 'acao-em-andamento') {
        await page.getByRole('button', { name: 'Pausar', exact: true }).click();
        await expect(
          page.getByRole('button', { name: 'Pausando…' }),
        ).toBeVisible();
      }
      await page.screenshot({
        path: join(
          process.env.T10_QA_CAPTURAS!,
          `${cenario}-${page.viewportSize()?.width}.png`,
        ),
        fullPage: true,
        animations: 'disabled',
      });
      if (cenario === 'acao-em-andamento') liberarPausa();
    });
  }
});
