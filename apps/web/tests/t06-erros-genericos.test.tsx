import { render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { contextoExample } from './msw/examples';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { createMockServer, mockApi, mockContexto } from './msw/server';

const server = createMockServer();
type Op = 'ID01' | 'ID04' | 'ID05' | 'ID09' | 'ID10' | 'ID11';
async function iniciar(op: Op, user: ReturnType<typeof userEvent.setup>) {
  if (op === 'ID01') {
    await user.type(
      await screen.findByLabelText('Nome completo'),
      'Pessoa Exemplo',
    );
    await user.type(screen.getByLabelText('E-mail'), 'cliente@example.test');
    await user.type(screen.getByLabelText('CPF'), '52998224725');
    await user.type(
      screen.getByLabelText(/^Senha/),
      'uma-senha-ficticia-longa',
    );
    await user.selectOptions(
      screen.getByLabelText('Pergunta para recuperar a senha'),
      'PRIMEIRO_ANIMAL',
    );
    await user.type(screen.getByLabelText(/^Resposta/), 'Pipoca');
    return 'Criar conta';
  }
  if (op === 'ID04') {
    await user.type(
      await screen.findByLabelText('E-mail'),
      'cliente@example.test',
    );
    await user.type(screen.getByLabelText('Senha'), 'senha-ficticia');
    return 'Entrar';
  }
  if (op === 'ID05') {
    await user.selectOptions(
      await screen.findByLabelText('Pergunta'),
      'FILME_FAVORITO',
    );
    await user.type(screen.getByLabelText(/^Resposta/), 'Filme fictício');
    return 'Salvar e continuar';
  }
  await user.type(
    await screen.findByLabelText('E-mail cadastrado'),
    'cliente@example.test',
  );
  if (op === 'ID09') return 'Continuar';
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  await user.type(
    await screen.findByLabelText(
      'Qual era o nome do seu primeiro animal de estimação?',
    ),
    'Pipoca',
  );
  if (op === 'ID10') return 'Verificar resposta';
  await user.click(screen.getByRole('button', { name: 'Verificar resposta' }));
  await user.type(
    await screen.findByLabelText('Nova senha'),
    'uma-senha-ficticia-longa',
  );
  await user.type(
    screen.getByLabelText('Confirme a nova senha'),
    'uma-senha-ficticia-longa',
  );
  return 'Salvar nova senha';
}

describe('erros de formato nas operações de identidade', () => {
  const ops: Op[] = ['ID01', 'ID04', 'ID05', 'ID09', 'ID10', 'ID11'];
  for (const op of ops) {
    for (const [status, codigo] of [
      [400, 'REQUISICAO_INVALIDA'],
      [415, 'TIPO_NAO_ACEITO'],
    ] as const) {
      it(`${op} ${codigo}: avisa e mantém o passo e a possibilidade de correção`, async () => {
        server.use(
          mockContexto(op === 'ID05' ? 'analistaPrimeiroAcesso' : 'visitante'),
        );
        if (op === 'ID10' || op === 'ID11') server.use(mockApi('ID09', 200));
        if (op === 'ID11') server.use(mockApi('ID10', 200));
        server.use(mockApi(op, status, codigo));
        const path =
          op === 'ID01'
            ? '/cadastro'
            : op === 'ID04'
              ? '/entrar'
              : op === 'ID05'
                ? '/primeiro-acesso'
                : '/recuperar-senha';
        const app = createApp({ initialEntry: path });
        const user = userEvent.setup();
        render(app.element);
        const acao = await iniciar(op, user);
        await user.click(screen.getByRole('button', { name: acao }));
        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(app.router.state.location.pathname).toBe(path);
        expect(screen.getByRole('button', { name: acao })).toBeEnabled();
        if (op === 'ID11')
          expect(screen.getByLabelText('Nova senha')).toHaveValue(
            'uma-senha-ficticia-longa',
          );
      });
    }
  }
});

describe('falhas de rede e respostas ilegíveis', () => {
  const endpoints = {
    ID01: ['post', '/clientes', 201],
    ID04: ['post', '/sessao', 200],
    ID05: ['put', '/conta/pergunta', 200],
    ID09: ['post', '/recuperacao/tentativas', 200],
    ID10: ['post', '/recuperacao/validacoes', 200],
    ID11: ['post', '/recuperacao/redefinicoes', 200],
  } as const;
  for (const op of Object.keys(endpoints) as Op[]) {
    for (const failure of ['rede', 'ilegível'] as const) {
      it(`${op} ${failure}: aplica política de resultado incerto`, async () => {
        let enviada = false;
        let leiturasApos = 0;
        const [method, endpoint, status] = endpoints[op];
        server.use(
          http.get('*/api/v1/contexto', () => {
            if (enviada) leiturasApos++;
            return HttpResponse.json(
              contextoExample(
                op === 'ID05'
                  ? enviada
                    ? 'analista'
                    : 'analistaPrimeiroAcesso'
                  : 'visitante',
              ),
            );
          }),
        );
        if (op === 'ID10' || op === 'ID11') server.use(mockApi('ID09', 200));
        if (op === 'ID11') server.use(mockApi('ID10', 200));
        server.use(
          http[method](`*/api/v1${endpoint}`, () => {
            enviada = true;
            return failure === 'rede'
              ? HttpResponse.error()
              : new HttpResponse('<html>proxy</html>', {
                  status,
                  headers: { 'Content-Type': 'text/html' },
                });
          }),
        );
        const path =
          op === 'ID01'
            ? '/cadastro'
            : op === 'ID04'
              ? '/entrar'
              : op === 'ID05'
                ? '/primeiro-acesso'
                : '/recuperar-senha';
        const app = createApp({ initialEntry: path });
        const user = userEvent.setup();
        render(app.element);
        const acao = await iniciar(op, user);
        await user.click(screen.getByRole('button', { name: acao }));
        if (op === 'ID05') {
          await waitFor(() =>
            expect(app.router.state.location.pathname).toBe('/fila'),
          );
        } else if (op === 'ID10' || op === 'ID11') {
          expect(
            await screen.findByLabelText('E-mail cadastrado'),
          ).toBeInTheDocument();
          expect(screen.getByRole('alert')).toBeInTheDocument();
        } else {
          expect(await screen.findByRole('alert')).toBeInTheDocument();
          expect(app.router.state.location.pathname).toBe(path);
          if (op === 'ID01') {
            expect(
              screen.getAllByRole('link', { name: /entrar/i }).length,
            ).toBeGreaterThan(0);
            const enviar = screen.queryByRole('button', {
              name: 'Criar conta',
            });
            expect(!enviar || enviar.hasAttribute('disabled')).toBe(true);
          } else
            expect(screen.getByRole('button', { name: acao })).toBeEnabled();
        }
        expect(enviada).toBe(true);
        if (op === 'ID04' || op === 'ID05')
          expect(leiturasApos).toBeGreaterThan(0);
      });
    }
  }
});

describe('500 e 503 conhecidos permitem nova tentativa', () => {
  const ops: Op[] = ['ID01', 'ID04', 'ID05', 'ID09', 'ID10'];
  for (const op of ops)
    for (const [status, codigo] of [
      [500, 'ERRO_INTERNO'],
      [503, 'SERVICO_INDISPONIVEL'],
    ] as const) {
      it(`${op} ${codigo} mantém o formulário`, async () => {
        let leituras = 0;
        server.use(
          http.get('*/api/v1/contexto', () => {
            leituras++;
            return HttpResponse.json(
              contextoExample(
                op === 'ID05' ? 'analistaPrimeiroAcesso' : 'visitante',
              ),
            );
          }),
        );
        if (op === 'ID10') server.use(mockApi('ID09', 200));
        server.use(mockApi(op, status, codigo));
        const path =
          op === 'ID01'
            ? '/cadastro'
            : op === 'ID04'
              ? '/entrar'
              : op === 'ID05'
                ? '/primeiro-acesso'
                : '/recuperar-senha';
        const app = createApp({ initialEntry: path });
        const user = userEvent.setup();
        render(app.element);
        const acao = await iniciar(op, user);
        const antes = leituras;
        await user.click(screen.getByRole('button', { name: acao }));
        expect(await screen.findByRole('alert')).toBeInTheDocument();
        expect(app.router.state.location.pathname).toBe(path);
        expect(screen.getByRole('button', { name: acao })).toBeEnabled();
        expect(leituras).toBe(antes);
      });
    }
});

describe('422 CAMPO_INVALIDO marca o campo declarado', () => {
  const cases = [
    ['ID01', 'email', 'E-mail'],
    ['ID04', 'email', 'E-mail'],
    ['ID05', 'resposta', 'Resposta'],
    ['ID09', 'email', 'E-mail cadastrado'],
    ['ID11', 'novaSenha', 'Nova senha'],
  ] as const;
  for (const [op, campo, label] of cases) {
    it(`${op} marca e limpa ${campo} ao corrigir`, async () => {
      const endpoints = {
        ID01: ['post', '/clientes'],
        ID04: ['post', '/sessao'],
        ID05: ['put', '/conta/pergunta'],
        ID09: ['post', '/recuperacao/tentativas'],
        ID11: ['post', '/recuperacao/redefinicoes'],
      } as const;
      const [method, endpoint] = endpoints[op];
      server.use(
        mockContexto(op === 'ID05' ? 'analistaPrimeiroAcesso' : 'visitante'),
      );
      if (op === 'ID11') server.use(mockApi('ID09', 200), mockApi('ID10', 200));
      server.use(
        http[method](`*/api/v1${endpoint}`, () =>
          HttpResponse.json(
            {
              codigo: 'CAMPO_INVALIDO',
              mensagem: 'Revise os dados informados.',
              erros: [
                {
                  campo,
                  codigo: 'CAMPO_INVALIDO',
                  mensagem: 'Mensagem do servidor.',
                },
              ],
            },
            { status: 422 },
          ),
        ),
      );
      const path =
        op === 'ID01'
          ? '/cadastro'
          : op === 'ID04'
            ? '/entrar'
            : op === 'ID05'
              ? '/primeiro-acesso'
              : '/recuperar-senha';
      const user = userEvent.setup();
      render(createApp({ initialEntry: path }).element);
      const acao = await iniciar(op, user);
      const campoTela = screen.getByLabelText(label, { exact: true });
      await user.click(screen.getByRole('button', { name: acao }));
      await waitFor(() =>
        expect(campoTela).toHaveAttribute('aria-invalid', 'true'),
      );
      expect(
        screen.queryByText('Mensagem do servidor.'),
      ).not.toBeInTheDocument();
      await user.type(campoTela, 'a');
      await waitFor(() =>
        expect(campoTela).not.toHaveAttribute('aria-invalid', 'true'),
      );
    });
  }
});
