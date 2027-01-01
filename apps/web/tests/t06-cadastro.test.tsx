import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { http, HttpResponse } from 'msw';
import { apiExample } from './msw/examples';
import { createApp } from '../src/app/App';
import { createMockServer, mockApi, mockContexto } from './msw/server';

const server = createMockServer();

describe('T06 · Criar conta', () => {
  it('409 não identifica o dado repetido e preserva os campos', async () => {
    server.use(
      mockContexto('visitante'),
      mockApi('ID01', 409, 'CADASTRO_INDISPONIVEL'),
    );
    const user = userEvent.setup();
    render(createApp({ initialEntry: '/cadastro' }).element);
    const nome = await screen.findByLabelText('Nome completo');
    const email = screen.getByLabelText('E-mail');
    const cpf = screen.getByLabelText('CPF');
    const senha = screen.getByLabelText(/^Senha/);
    const pergunta = screen.getByLabelText('Pergunta para recuperar a senha');
    const resposta = screen.getByLabelText(/^Resposta/);
    await user.type(nome, 'Pessoa Exemplo');
    await user.type(email, 'cliente@example.test');
    await user.type(cpf, '52998224725');
    await user.type(senha, 'uma-senha-ficticia-longa');
    await user.selectOptions(pergunta, 'PRIMEIRO_ANIMAL');
    await user.type(resposta, 'Pipoca');
    await user.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(
      await screen.findByText(
        /não foi possível concluir o cadastro com os dados informados/i,
      ),
    ).toBeInTheDocument();
    expect(nome).toHaveValue('Pessoa Exemplo');
    expect(email).toHaveValue('cliente@example.test');
    expect(cpf).toHaveValue('529.982.247-25');
    expect(senha).toHaveValue('uma-senha-ficticia-longa');
    expect(pergunta).toHaveValue('PRIMEIRO_ANIMAL');
    expect(resposta).toHaveValue('Pipoca');
  });
});

it.each([502, 503, 504])(
  '%i no cadastro avisa resultado incerto e impede reenvio',
  async (status) => {
    let envios = 0;
    server.use(
      mockContexto('visitante'),
      http.post('*/api/v1/clientes', () => {
        envios++;
        return status === 503
          ? HttpResponse.json(
              apiExample('ID01', 503, 'CADASTRO_EM_CONFERENCIA').body,
              { status },
            )
          : new HttpResponse('<html>proxy</html>', { status });
      }),
    );
    const user = userEvent.setup();
    render(createApp({ initialEntry: '/cadastro' }).element);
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
    await user.click(screen.getByRole('button', { name: 'Criar conta' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível confirmar o cadastro. Tente entrar mais tarde com seu e-mail e senha.',
    );
    expect(
      screen.getAllByRole('link', { name: /entrar/i }).length,
    ).toBeGreaterThan(0);
    const reenviar = screen.queryByRole('button', { name: 'Criar conta' });
    expect(!reenviar || reenviar.hasAttribute('disabled')).toBe(true);
    expect(envios).toBe(1);
  },
);
