import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { apiExample, contextoExample } from './msw/examples';
import { createMockServer, mockApi, mockContexto } from './msw/server';

const server = createMockServer();
function gate() {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
}
async function passoPergunta(user: ReturnType<typeof userEvent.setup>) {
  await user.type(
    await screen.findByLabelText('E-mail cadastrado'),
    'cliente@example.test',
  );
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  await user.type(
    await screen.findByLabelText(
      'Qual era o nome do seu primeiro animal de estimação?',
    ),
    'Pipoca',
  );
}
async function passoSenha(user: ReturnType<typeof userEvent.setup>) {
  await passoPergunta(user);
  await user.click(screen.getByRole('button', { name: 'Verificar resposta' }));
  await user.type(
    await screen.findByLabelText('Nova senha'),
    'uma-senha-ficticia-longa',
  );
  await user.type(
    screen.getByLabelText('Confirme a nova senha'),
    'uma-senha-ficticia-longa',
  );
}

it.each(['ID10', 'ID11'] as const)(
  '%s bloqueia Voltar/Cancelar durante envio',
  async (op) => {
    const envio = gate();
    let recebido = false;
    server.use(mockContexto('visitante'), mockApi('ID09', 200));
    if (op === 'ID11') server.use(mockApi('ID10', 200));
    server.use(
      http.post(
        `*/api/v1/recuperacao/${op === 'ID10' ? 'validacoes' : 'redefinicoes'}`,
        async () => {
          recebido = true;
          await envio.promise;
          return op === 'ID10'
            ? HttpResponse.json(apiExample('ID10', 200).body)
            : new HttpResponse(null, { status: 204 });
        },
      ),
    );
    const user = userEvent.setup();
    render(createApp({ initialEntry: '/recuperar-senha' }).element);
    try {
      if (op === 'ID10') await passoPergunta(user);
      else await passoSenha(user);
      await user.click(
        screen.getByRole('button', {
          name: op === 'ID10' ? 'Verificar resposta' : 'Salvar nova senha',
        }),
      );
      await waitFor(() => expect(recebido).toBe(true));
      expect(
        screen.getByRole('button', {
          name: op === 'ID10' ? 'Voltar ao e-mail' : 'Cancelar',
        }),
      ).toBeDisabled();
    } finally {
      envio.release();
    }
  },
);

it('ID09 200 sem expiraEm não avança à pergunta', async () => {
  const body = { ...(apiExample('ID09', 200).body as Record<string, unknown>) };
  delete body.expiraEm;
  server.use(
    mockContexto('visitante'),
    http.post('*/api/v1/recuperacao/tentativas', () => HttpResponse.json(body)),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/recuperar-senha' }).element);
  await user.type(
    await screen.findByLabelText('E-mail cadastrado'),
    'cliente@example.test',
  );
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(screen.getByLabelText('E-mail cadastrado')).toBeInTheDocument();
  expect(
    screen.queryByRole('heading', { name: 'Responda à pergunta' }),
  ).not.toBeInTheDocument();
});

it('links de acesso preservam retorno válido nas idas e voltas', async () => {
  server.use(mockContexto('visitante'));
  const user = userEvent.setup();
  const app = createApp({ initialEntry: '/entrar?retorno=%2Fsimular' });
  render(app.element);
  await user.click(await screen.findByRole('link', { name: 'Criar conta' }));
  await screen.findByRole('heading', { name: 'Criar conta' });
  expect(
    new URLSearchParams(app.router.state.location.search).get('retorno'),
  ).toBe('/simular');
  const links = screen.getAllByRole('link', { name: 'Entrar' });
  for (const link of links)
    expect(link.getAttribute('href')).toContain('retorno=%2Fsimular');
  await user.click(links.at(-1)!);
  await user.click(
    await screen.findByRole('link', { name: 'Esqueci minha senha' }),
  );
  expect(
    new URLSearchParams(app.router.state.location.search).get('retorno'),
  ).toBe('/simular');
  for (const link of screen.getAllByRole('link', { name: 'Entrar' }))
    expect(link.getAttribute('href')).toContain('retorno=%2Fsimular');
  expect(
    screen.getByRole('link', { name: 'Voltar para Entrar' }),
  ).toHaveAttribute('href', '/entrar?retorno=%2Fsimular');
});

it('Cadastro reavalia resposta igual à senha mesmo com nome inválido', async () => {
  server.use(mockContexto('visitante'));
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/cadastro' }).element);
  await user.type(
    await screen.findByLabelText('Senha'),
    'uma-senha-ficticia-longa',
  );
  await user.type(
    screen.getByLabelText('Resposta'),
    'uma-senha-ficticia-longa',
  );
  await user.click(screen.getByRole('button', { name: 'Criar conta' }));
  expect(
    await screen.findByText('Use uma resposta diferente da senha.'),
  ).toBeInTheDocument();
  expect(screen.getByLabelText('Nome completo')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await user.type(screen.getByLabelText('Senha'), 'a');
  await waitFor(() =>
    expect(
      screen.queryByText('Use uma resposta diferente da senha.'),
    ).not.toBeInTheDocument(),
  );
});

it('ID11 reavalia confirmação ao alterar senha mesmo com senha curta', async () => {
  server.use(
    mockContexto('visitante'),
    mockApi('ID09', 200),
    mockApi('ID10', 200),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/recuperar-senha' }).element);
  await passoPergunta(user);
  await user.click(screen.getByRole('button', { name: 'Verificar resposta' }));
  const senha = await screen.findByLabelText('Nova senha');
  const confirmacao = screen.getByLabelText('Confirme a nova senha');
  await user.type(senha, 'curta');
  await user.type(confirmacao, 'outra');
  await user.click(screen.getByRole('button', { name: 'Salvar nova senha' }));
  expect(
    await screen.findByText('As senhas devem ser iguais.'),
  ).toBeInTheDocument();
  await user.clear(senha);
  await user.type(senha, 'outra');
  await waitFor(() =>
    expect(
      screen.queryByText('As senhas devem ser iguais.'),
    ).not.toBeInTheDocument(),
  );
});

it.each(['pendente', 'falha'] as const)(
  'ID05 incerto com AP1 %s decide ou relê sem repetir escrita',
  async (resultado) => {
    let escreveu = false;
    let sucesso = false;
    let envios = 0;
    server.use(
      http.get('*/api/v1/contexto', () =>
        !escreveu
          ? HttpResponse.json(contextoExample('analistaPrimeiroAcesso'))
          : sucesso
            ? HttpResponse.json(contextoExample('analista'))
            : resultado === 'falha'
              ? HttpResponse.error()
              : HttpResponse.json(contextoExample('analistaPrimeiroAcesso')),
      ),
      http.put('*/api/v1/conta/pergunta', () => {
        escreveu = true;
        envios++;
        return HttpResponse.error();
      }),
    );
    const user = userEvent.setup();
    const app = createApp({ initialEntry: '/primeiro-acesso' });
    render(app.element);
    await user.selectOptions(
      await screen.findByLabelText('Pergunta'),
      'FILME_FAVORITO',
    );
    await user.type(screen.getByLabelText('Resposta'), 'Filme fictício');
    await user.click(
      screen.getByRole('button', { name: 'Salvar e continuar' }),
    );
    if (resultado === 'pendente') {
      expect(
        await screen.findByText(/pergunta ainda está pendente/i),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Salvar e continuar' }),
      ).toBeEnabled();
    } else {
      expect(
        await screen.findByText(
          /Não foi possível confirmar se sua pergunta foi configurada/i,
        ),
      ).toBeInTheDocument();
      sucesso = true;
      await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
      await waitFor(() =>
        expect(app.router.state.location.pathname).toBe('/fila'),
      );
    }
    expect(envios).toBe(1);
  },
);

it('429 de ID10 com tentativa válida termina espera e Voltar retorna ao e-mail', async () => {
  const tentativa = {
    ...(apiExample('ID09', 200).body as Record<string, unknown>),
    expiraEm: new Date(Date.now() + 60000).toISOString(),
  };
  server.use(
    mockContexto('visitante'),
    http.post('*/api/v1/recuperacao/tentativas', () =>
      HttpResponse.json(tentativa),
    ),
    http.post('*/api/v1/recuperacao/validacoes', () =>
      HttpResponse.json(apiExample('ID10', 429, 'LIMITE_TENTATIVAS').body, {
        status: 429,
        headers: { 'Retry-After': '1' },
      }),
    ),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/recuperar-senha' }).element);
  await passoPergunta(user);
  await user.click(screen.getByRole('button', { name: 'Verificar resposta' }));
  const enviar = await screen.findByRole('button', {
    name: 'Verificar resposta',
  });
  await waitFor(() => expect(enviar).toBeDisabled());
  await waitFor(() => expect(enviar).toBeEnabled());
  expect(enviar).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Voltar ao e-mail' }));
  expect(await screen.findByLabelText('E-mail cadastrado')).toHaveValue(
    'cliente@example.test',
  );
  expect(
    screen.getByRole('heading', { name: 'Esqueci minha senha' }),
  ).toHaveFocus();
});

it.each(['ID01', 'ID11'] as const)(
  '%s concluído após sair da tela não navega nem deixa aviso',
  async (op) => {
    const envio = gate();
    const entregue = gate();
    let recebido = false;
    server.use(mockContexto('visitante'));
    if (op === 'ID11') server.use(mockApi('ID09', 200), mockApi('ID10', 200));
    server.use(
      http.post(
        `*/api/v1/${op === 'ID01' ? 'clientes' : 'recuperacao/redefinicoes'}`,
        async () => {
          recebido = true;
          await envio.promise;
          entregue.release();
          return op === 'ID01'
            ? HttpResponse.json(apiExample('ID01', 201).body, { status: 201 })
            : new HttpResponse(null, { status: 204 });
        },
      ),
    );
    const user = userEvent.setup();
    const app = createApp({
      initialEntry: op === 'ID01' ? '/cadastro' : '/recuperar-senha',
    });
    render(app.element);
    try {
      if (op === 'ID01') {
        await user.type(
          await screen.findByLabelText('Nome completo'),
          'Pessoa Exemplo',
        );
        await user.type(
          screen.getByLabelText('E-mail'),
          'cliente@example.test',
        );
        await user.type(screen.getByLabelText('CPF'), '52998224725');
        await user.type(
          screen.getByLabelText('Senha'),
          'uma-senha-ficticia-longa',
        );
        await user.selectOptions(
          screen.getByLabelText('Pergunta para recuperar a senha'),
          'PRIMEIRO_ANIMAL',
        );
        await user.type(screen.getByLabelText('Resposta'), 'Pipoca');
      } else await passoSenha(user);
      await user.click(
        screen.getByRole('button', {
          name: op === 'ID01' ? 'Criar conta' : 'Salvar nova senha',
        }),
      );
      await waitFor(() => expect(recebido).toBe(true));
      await act(async () => {
        await app.router.navigate('/entrar');
      });
      await screen.findByLabelText('E-mail');
      await act(async () => {
        envio.release();
        await entregue.promise;
      });
      expect(app.router.state.location.pathname).toBe('/entrar');
      expect(
        screen.queryByText(op === 'ID01' ? 'Conta criada' : 'Senha redefinida'),
      ).not.toBeInTheDocument();
    } finally {
      envio.release();
    }
  },
);

it.each(['https://externo.example.test', '//externo.example.test', '/entrar'])(
  'retorno inválido %s não é propagado nos links',
  async (retorno) => {
    server.use(mockContexto('visitante'));
    const user = userEvent.setup();
    const app = createApp({
      initialEntry: `/entrar?retorno=${encodeURIComponent(retorno)}`,
    });
    render(app.element);
    await user.click(await screen.findByRole('link', { name: 'Criar conta' }));
    await screen.findByRole('heading', { name: 'Criar conta' });
    expect(app.router.state.location.search).toBe('');
    for (const link of screen.getAllByRole('link', { name: 'Entrar' }))
      expect(link.getAttribute('href')).toBe('/entrar');
  },
);
