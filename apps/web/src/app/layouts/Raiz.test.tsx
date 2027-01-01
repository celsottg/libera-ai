import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it, vi } from 'vitest';
import { apiExample, contextoExample } from '../../../tests/msw/examples';
import { createMockServer, mockApi } from '../../../tests/msw/server';
import * as comandos from '../../features/identidade/api/comandos';
import { useApiRequest } from '../../shared/api/use-api';
import { createApp } from '../App';

const server = createMockServer();

function FormularioDeTeste() {
  const request = useApiRequest();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        void request((api, options) =>
          api.POST('/sessao', {
            ...options,
            body: { email: 'cliente@example.test', senha: 'Senha fictícia' },
          }),
        ).catch(() => undefined);
      }}
    >
      <label>
        Campo de teste
        <input />
      </label>
    </form>
  );
}

it('mantém o mesmo formulário, o valor e o foco durante e depois de AP1 anônimo após 409', async () => {
  let liberarLeitura!: () => void;
  const leitura = new Promise<void>((resolve) => {
    liberarLeitura = resolve;
  });
  let iniciada = false;
  let leituras = 0;
  server.use(
    http.get('*/api/v1/contexto', async () => {
      if (++leituras > 1) {
        iniciada = true;
        await leitura;
      }
      return HttpResponse.json(contextoExample('visitante'));
    }),
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json(apiExample('ID04', 409, 'SESSAO_ATIVA').body, {
        status: 409,
      }),
    ),
  );
  const user = userEvent.setup();
  render(
    createApp({ initialEntry: '/entrar', testPanel: <FormularioDeTeste /> })
      .element,
  );
  const campo = await screen.findByRole('textbox', { name: 'Campo de teste' });
  try {
    await user.type(campo, 'Valor fictício{Enter}');
    await waitFor(() => expect(iniciada).toBe(true));
    expect(campo).toBeInTheDocument();
    expect(campo).toHaveFocus();
  } finally {
    liberarLeitura();
  }
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Não foi possível concluir a operação.',
  );
  expect(screen.getByRole('textbox', { name: 'Campo de teste' })).toBe(campo);
  expect(campo).toHaveValue('Valor fictício');
  expect(campo).toHaveFocus();
});

it('devolve o foco ao conteúdo e anuncia uma segunda falha na abertura', async () => {
  let leituras = 0;
  server.use(
    http.get('*/api/v1/contexto', () => {
      leituras++;
      return HttpResponse.json(apiExample('AP1', 503).body, { status: 503 });
    }),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/entrar' }).element);
  const tentar = await screen.findByRole('button', { name: 'Tentar de novo' });
  await user.click(tentar);
  await waitFor(() => expect(leituras).toBe(2));
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus());
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Não foi possível abrir a aplicação.',
  );
});

it.each([true, false])(
  'bloqueia a ação após CSRF enquanto AP1 aguarda (AP1 disponível: %s)',
  async (disponivel) => {
    let liberar!: () => void;
    const leitura = new Promise<void>((resolve) => {
      liberar = resolve;
    });
    let leituras = 0;
    const tokens: Array<string | null> = [];
    server.use(
      http.get('*/api/v1/contexto', async () => {
        if (++leituras === 1)
          return HttpResponse.json({
            ...contextoExample('visitante'),
            csrfToken: 'antigo-ficticio',
          });
        await leitura;
        return disponivel
          ? HttpResponse.json({
              ...contextoExample('visitante'),
              csrfToken: 'novo-ficticio',
            })
          : HttpResponse.json(apiExample('AP1', 503).body, { status: 503 });
      }),
      http.post('*/api/v1/sessao', ({ request }) => {
        tokens.push(request.headers.get('X-CSRF-Token'));
        return tokens.length === 1
          ? HttpResponse.json(apiExample('ID04', 403, 'CSRF_INVALIDO').body, {
              status: 403,
            })
          : HttpResponse.json(
              apiExample('ID04', 401, 'CREDENCIAIS_INVALIDAS').body,
              { status: 401 },
            );
      }),
    );
    const user = userEvent.setup();
    render(createApp({ initialEntry: '/entrar' }).element);
    const botao = await screen.findByRole('button', { name: 'Entrar' });
    try {
      await user.type(screen.getByLabelText('E-mail'), 'cliente@example.test');
      await user.type(screen.getByLabelText('Senha'), 'Senha fictícia');
      await user.click(botao);
      await screen.findByText('Por segurança, refaça a ação.');
      await waitFor(() => expect(leituras).toBe(2));
      expect(botao).toBeDisabled();
      await user.click(botao);
      expect(tokens).toEqual(['antigo-ficticio']);
    } finally {
      liberar();
    }
    await waitFor(() => expect(botao).toBeEnabled());
    if (disponivel) {
      await user.click(botao);
      await waitFor(() =>
        expect(tokens).toEqual(['antigo-ficticio', 'novo-ficticio']),
      );
    }
  },
);

it('anuncia falha de Sair na tela atual e limpa o aviso na tentativa seguinte', async () => {
  let liberar!: () => void;
  let liberarNova!: () => void;
  const primeira = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  const segunda = new Promise<void>((resolve) => {
    liberarNova = resolve;
  });
  let envios = 0;
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('analista')),
    ),
    http.delete('*/api/v1/sessao', async () => {
      await (++envios === 1 ? primeira : segunda);
      return HttpResponse.json(
        apiExample('ID08', 503, 'SERVICO_INDISPONIVEL').body,
        { status: 503 },
      );
    }),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/fila' }).element);
  try {
    await user.click(await screen.findByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(envios).toBe(1));
    await user.click(screen.getByRole('link', { name: 'Indicadores' }));
    await screen.findByRole('heading', { name: 'Indicadores' });
    liberar();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível sair.',
    );
    await user.click(screen.getByRole('button', { name: 'Sair' }));
    await waitFor(() => expect(envios).toBe(2));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    liberarNova();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível sair.',
    );
  } finally {
    liberar();
    liberarNova();
  }
});

async function preencherLogin(user: ReturnType<typeof userEvent.setup>) {
  await user.type(
    await screen.findByLabelText('E-mail'),
    'cliente@example.test',
  );
  await user.type(screen.getByLabelText('Senha'), 'Senha fictícia');
  return screen.getByRole('button', { name: 'Entrar' });
}

it('conserva as perguntas no primeiro acesso e usa o CSRF de ID04 ao sair', async () => {
  const visitante = {
    ...contextoExample('visitante'),
    csrfToken: 'antes-do-login',
  };
  const analista = contextoExample('analistaPrimeiroAcesso').usuario;
  let leituras = 0;
  let csrfDeSaida: string | null = null;
  server.use(
    http.get('*/api/v1/contexto', () => {
      leituras++;
      return HttpResponse.json(visitante);
    }),
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json({
        ...analista,
        csrfToken: 'depois-do-login',
        expiraEm: '2030-01-01T00:00:00Z',
      }),
    ),
    http.delete('*/api/v1/sessao', ({ request }) => {
      csrfDeSaida = request.headers.get('X-CSRF-Token');
      return new HttpResponse(null, { status: 204 });
    }),
  );
  const app = createApp({ initialEntry: '/entrar' });
  const user = userEvent.setup();
  render(app.element);
  await user.click(await preencherLogin(user));
  const pergunta = await screen.findByRole('combobox', { name: 'Pergunta' });
  expect(app.router.state.location.pathname).toBe('/primeiro-acesso');
  expect(
    within(pergunta)
      .getAllByRole('option')
      .slice(1)
      .map((item) => item.textContent),
  ).toEqual(visitante.perguntas.map(({ texto }) => texto));
  expect(leituras).toBe(1);
  await user.click(screen.getByRole('button', { name: 'Sair' }));
  await screen.findByRole('heading', { name: 'Entrar' });
  expect(csrfDeSaida).toBe('depois-do-login');
  expect(leituras).toBe(2);
});

it.each([{ csrfToken: undefined }, { perfil: 'DESCONHECIDO' }])(
  'trata ID04 200 inválido como incerto e relê AP1 antes de mostrar a falha (%j)',
  async (invalid) => {
    let leituras = 0;
    const visitante = contextoExample('visitante');
    server.use(
      http.get('*/api/v1/contexto', () => {
        leituras++;
        return HttpResponse.json(visitante);
      }),
      http.post('*/api/v1/sessao', () =>
        HttpResponse.json({
          ...contextoExample('cliente').usuario,
          csrfToken: 'token-ficticio',
          expiraEm: '2030-01-01T00:00:00Z',
          ...invalid,
        }),
      ),
    );
    const app = createApp({ initialEntry: '/entrar' });
    const user = userEvent.setup();
    render(app.element);
    await user.click(await preencherLogin(user));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível concluir a operação.',
    );
    expect(leituras).toBe(2);
    expect(app.router.state.location.pathname).toBe('/entrar');
    expect(app.queryClient.getQueryData(['contexto'])).toEqual(visitante);
  },
);

it('impede dois envios de cadastro disparados no mesmo evento', async () => {
  let liberar!: () => void;
  const pendente = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  let envios = 0;
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('visitante')),
    ),
    http.post('*/api/v1/clientes', async () => {
      envios++;
      await pendente;
      return HttpResponse.json(
        apiExample('ID01', 409, 'CADASTRO_INDISPONIVEL').body,
        { status: 409 },
      );
    }),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/cadastro' }).element);
  const nome = await screen.findByLabelText('Nome completo');
  await user.type(nome, 'Pessoa Exemplo');
  await user.type(screen.getByLabelText('E-mail'), 'cliente@example.test');
  await user.type(screen.getByLabelText('CPF'), '93541134780');
  await user.type(screen.getByLabelText('Senha'), 'uma senha fictícia');
  await user.selectOptions(
    screen.getByLabelText('Pergunta para recuperar a senha'),
    'FILME_FAVORITO',
  );
  await user.type(screen.getByLabelText('Resposta'), 'Filme de papel');
  const form = nome.closest('form')!;
  try {
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    await waitFor(() => expect(envios).toBeGreaterThan(0));
  } finally {
    liberar();
  }
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Não foi possível concluir o cadastro',
  );
  expect(envios).toBe(1);
});

it.each([
  { erros: [] },
  {
    erros: [
      {
        campo: 'campo-oculto',
        codigo: 'CAMPO_INVALIDO',
        mensagem: 'Mensagem fictícia.',
      },
    ],
  },
])('422 sem campo visível mostra um aviso geral (%j)', async ({ erros }) => {
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('visitante')),
    ),
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json(
        {
          codigo: 'CAMPO_INVALIDO',
          mensagem: 'Mensagem fictícia.',
          erros,
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/entrar' }).element);
  await user.click(await preencherLogin(user));
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Confira os dados e tente de novo.',
  );
  expect(screen.getByLabelText('E-mail')).not.toBeInvalid();
  expect(screen.getByLabelText('Senha')).not.toBeInvalid();
});

it('anuncia a espera sem ler cada segundo e usa a validação do formulário', async () => {
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('visitante')),
    ),
    http.post('*/api/v1/sessao', () =>
      HttpResponse.json(apiExample('ID04', 429, 'LIMITE_TENTATIVAS').body, {
        status: 429,
        headers: { 'Retry-After': '60' },
      }),
    ),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/entrar' }).element);
  const botao = await preencherLogin(user);
  expect(botao.closest('form')).toHaveAttribute('novalidate');
  await user.click(botao);
  const aviso = await screen.findByRole('alert');
  expect(aviso).toHaveTextContent(/Aguarde \d+ s antes de tentar de novo/);
  expect(within(aviso).getByText(/^\d+ s$/)).toHaveAttribute(
    'aria-hidden',
    'true',
  );
});

it.each(['cadastro', 'redefinição'] as const)(
  'mantém a rota atual quando o comando de %s entrega sucesso após a tela desmontar',
  async (tela) => {
    let liberar!: () => void;
    const retornoDoComando = new Promise<void>((resolve) => {
      liberar = resolve;
    });
    let sinal: AbortSignal | undefined;

    // O comando já pode estar entregando a resposta quando a tela cancela.
    const comando =
      tela === 'cadastro'
        ? vi
            .spyOn(comandos, 'cadastrar')
            .mockImplementation(async (_request, _body, signal) => {
              sinal = signal;
              await retornoDoComando;
              return { contaAtiva: true };
            })
        : vi
            .spyOn(comandos, 'redefinirSenha')
            .mockImplementation(async (_request, _body, signal) => {
              sinal = signal;
              await retornoDoComando;
            });

    server.use(
      http.get('*/api/v1/contexto', () =>
        HttpResponse.json(contextoExample('visitante')),
      ),
      mockApi('ID09', 200),
      mockApi('ID10', 200),
    );
    const app = createApp({
      initialEntry: tela === 'cadastro' ? '/cadastro' : '/recuperar-senha',
    });
    const user = userEvent.setup();
    render(app.element);
    try {
      if (tela === 'cadastro') {
        await user.type(
          await screen.findByLabelText('Nome completo'),
          'Pessoa Exemplo',
        );
        await user.type(
          screen.getByLabelText('E-mail'),
          'cliente@example.test',
        );
        await user.type(screen.getByLabelText('CPF'), '93541134780');
        await user.type(screen.getByLabelText('Senha'), 'uma senha fictícia');
        await user.selectOptions(
          screen.getByLabelText('Pergunta para recuperar a senha'),
          'FILME_FAVORITO',
        );
        await user.type(screen.getByLabelText('Resposta'), 'Filme de papel');
        await user.click(screen.getByRole('button', { name: 'Criar conta' }));
      } else {
        await user.type(
          await screen.findByLabelText('E-mail cadastrado'),
          'cliente@example.test',
        );
        await user.click(screen.getByRole('button', { name: 'Continuar' }));
        await user.type(
          await screen.findByLabelText(/primeiro animal de estimação/i),
          'Lua de papel',
        );
        await user.click(
          screen.getByRole('button', { name: 'Verificar resposta' }),
        );
        await user.type(
          await screen.findByLabelText('Nova senha'),
          'uma senha fictícia',
        );
        await user.type(
          screen.getByLabelText('Confirme a nova senha'),
          'uma senha fictícia',
        );
        await user.click(
          screen.getByRole('button', { name: 'Salvar nova senha' }),
        );
      }
      await waitFor(() => expect(sinal).toBeDefined());
      await user.click(screen.getByRole('link', { name: 'Libera Aí' }));
      await screen.findByRole('heading', {
        name: /Simule, solicite e acompanhe/,
      });
      expect(sinal?.aborted).toBe(true);
      await act(async () => {
        liberar();
        await retornoDoComando;
      });
      expect(app.router.state.location.pathname).toBe('/');
      expect(
        screen.queryByText(/Conta criada|Senha redefinida/),
      ).not.toBeInTheDocument();
    } finally {
      liberar();
      comando.mockRestore();
    }
  },
);

it('Primeiro acesso incerto volta ao formulário preenchido quando a nova leitura confirma pendência', async () => {
  let enviou = false;
  let ap1Disponivel = false;
  let escritas = 0;
  server.use(
    http.get('*/api/v1/contexto', () =>
      !enviou || ap1Disponivel
        ? HttpResponse.json(contextoExample('analistaPrimeiroAcesso'))
        : HttpResponse.json(apiExample('AP1', 503).body, { status: 503 }),
    ),
    http.put('*/api/v1/conta/pergunta', () => {
      enviou = true;
      escritas++;
      return HttpResponse.error();
    }),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/primeiro-acesso' }).element);
  await user.selectOptions(
    await screen.findByLabelText('Pergunta'),
    'FILME_FAVORITO',
  );
  await user.type(screen.getByLabelText('Resposta'), 'Filme de papel');
  await user.click(screen.getByRole('button', { name: 'Salvar e continuar' }));
  expect(
    await screen.findByText(
      'Não foi possível confirmar se sua pergunta foi configurada.',
    ),
  ).toBeInTheDocument();
  expect(screen.queryByLabelText('Resposta')).not.toBeInTheDocument();
  ap1Disponivel = true;
  await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
  expect(await screen.findByLabelText('Resposta')).toHaveValue(
    'Filme de papel',
  );
  expect(
    screen.getByText('A pergunta ainda está pendente. Tente salvar de novo.'),
  ).toBeInTheDocument();
  expect(escritas).toBe(1);
});

it('troca o aviso de credenciais pela validação local da senha no próximo envio', async () => {
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('visitante')),
    ),
    mockApi('ID04', 401, 'CREDENCIAIS_INVALIDAS'),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/entrar' }).element);
  const entrar = await preencherLogin(user);
  await user.click(entrar);
  expect(
    await screen.findByText('E-mail ou senha inválidos'),
  ).toBeInTheDocument();
  await user.click(entrar);
  expect(await screen.findByText('Informe a senha.')).toBeInTheDocument();
  expect(
    screen.queryByText('E-mail ou senha inválidos'),
  ).not.toBeInTheDocument();
});

it('substitui o aviso de recuperação anterior pela nova falha de ID09', async () => {
  let identificacoes = 0;
  server.use(
    http.get('*/api/v1/contexto', () =>
      HttpResponse.json(contextoExample('visitante')),
    ),
    http.post('*/api/v1/recuperacao/tentativas', () =>
      ++identificacoes === 1
        ? HttpResponse.json(apiExample('ID09', 200).body)
        : HttpResponse.json(apiExample('ID09', 500, 'ERRO_INTERNO').body, {
            status: 500,
          }),
    ),
    http.post(
      '*/api/v1/recuperacao/validacoes',
      () => new HttpResponse('Falha do proxy', { status: 502 }),
    ),
  );
  const user = userEvent.setup();
  render(createApp({ initialEntry: '/recuperar-senha' }).element);
  await user.type(
    await screen.findByLabelText('E-mail cadastrado'),
    'cliente@example.test',
  );
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  await user.type(
    await screen.findByLabelText(/primeiro animal de estimação/i),
    'Lua de papel',
  );
  await user.click(screen.getByRole('button', { name: 'Verificar resposta' }));
  const anterior = 'Não foi possível confirmar. Comece de novo.';
  expect(await screen.findByText(anterior)).toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Continuar' }));
  expect(
    await screen.findByText('Não foi possível concluir a operação.'),
  ).toBeInTheDocument();
  expect(screen.queryByText(anterior)).not.toBeInTheDocument();
  expect(identificacoes).toBe(2);
});
