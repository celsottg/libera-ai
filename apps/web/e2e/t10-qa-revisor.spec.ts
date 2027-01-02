// Provas do Revisor da T10 no navegador: para onde vai o foco depois de cada resposta.
import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const api = JSON.parse(
  readFileSync(
    new URL('../../../docs/api/openapi.json', import.meta.url),
    'utf8',
  ),
);
const exemplo = (path: string, nome: string) =>
  structuredClone(
    api.paths[path].get.responses['200'].content['application/json'].examples[
      nome
    ].value,
  );

async function preparar(page: Page) {
  const contexto = exemplo('/contexto', 'analistaPrimeiroAcesso');
  contexto.usuario.configurarPergunta = false;
  const detalhe = {
    ...exemplo('/solicitacoes/{id}', 'responsavel'),
    conferencia: null,
    rendaComprovadaMascarada: null,
  };
  await page.route('**/api/v1/contexto', (r) => r.fulfill({ json: contexto }));
  await page.route('**/api/v1/solicitacoes/1042', (r) =>
    r.fulfill({ json: detalhe }),
  );
  await page.goto('/solicitacoes/1042');
  return detalhe;
}
const csrf = {
  status: 403,
  json: { codigo: 'CSRF_INVALIDO', mensagem: 'Sessão atualizada.' },
};
const endereco = '**/api/v1/solicitacoes/1042/';

test('CSRF em Salvar risco, pelo teclado, devolve o foco ao botão', async ({
  page,
}) => {
  await page.route(endereco + 'risco', (r) => r.fulfill(csrf));
  await preparar(page);
  const botao = page.getByRole('button', { name: 'Salvar risco' });
  await botao.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Por segurança, refaça a ação.')).toBeVisible();
  await expect(botao).toBeFocused();
});

test('CSRF em S11, enviado com Enter no campo, devolve o foco ao botão e mantém o digitado', async ({
  page,
}) => {
  await page.route(endereco + 'conferencias-renda', (r) => r.fulfill(csrf));
  await preparar(page);
  const renda = page.getByLabel('Renda mensal líquida comprovada');
  await renda.fill('3900');
  await renda.press('Enter');
  await expect(page.getByText('Por segurança, refaça a ação.')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Registrar conferência' }),
  ).toBeFocused();
  await expect(renda).toHaveValue(/3\.900,00/);
});

test('422 em S11, enviado com Enter no campo, leva o foco à justificativa', async ({
  page,
}) => {
  await page.route(endereco + 'conferencias-renda', (r) =>
    r.fulfill({
      status: 422,
      json: { codigo: 'JUSTIFICATIVA_OBRIGATORIA', mensagem: 'Informe.' },
    }),
  );
  await preparar(page);
  const renda = page.getByLabel('Renda mensal líquida comprovada');
  await renda.fill('3900');
  await renda.press('Enter');
  await expect(page.getByLabel('Justificativa')).toBeFocused();
});

test('S11 confirmado com Enter no campo leva o foco ao aviso do topo', async ({
  page,
}) => {
  const conferencia = {
    versaoDocumentoId: '82',
    conferidaEm: '2026-12-17T12:50:00.000Z',
    excedeLimite: true,
  };
  await page.route(endereco + 'conferencias-renda', (r) => {
    Object.assign(detalhe, {
      versao: 8,
      conferencia,
      rendaComprovadaMascarada: 'R$ ••••,••',
    });
    return r.fulfill({
      json: { id: '1042', versao: 8, conferencia, minutaExcedeLimite: null },
    });
  });
  const detalhe = await preparar(page);
  const renda = page.getByLabel('Renda mensal líquida comprovada');
  await renda.fill('3900');
  await renda.press('Enter');
  await expect(
    page.getByRole('link', { name: 'Ir para a Decisão' }),
  ).toBeVisible();
  await expect(
    page.locator('[role=alert],[role=status]', { hasText: 'Renda conferida' }),
  ).toBeFocused();
});
