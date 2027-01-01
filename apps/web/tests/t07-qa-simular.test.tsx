import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { createMockServer, mockContexto } from './msw/server';

const server = createMockServer();

describe('T07 QA · Simular crédito', () => {
  it('lista vazia apresenta simulação indisponível sem formulário', async () => {
    server.use(
      mockContexto('cliente'),
      http.get('*/api/v1/modalidades', () =>
        HttpResponse.json({ itens: [], simulacaoDisponivel: false }),
      ),
    );
    render(createApp({ initialEntry: '/simular' }).element);
    expect(
      await screen.findByText('Simulação indisponível'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Simular' }),
    ).not.toBeInTheDocument();
  });
  it('envia os termos e preserva resultado ao mudar finalidade, mas invalida ao mudar valor', async () => {
    const item = {
      modalidade: 'PESSOAL',
      nome: 'Crédito pessoal',
      versaoModalidade: 1,
      taxaMensal: '0.01',
      valorMinCentavos: 100000,
      valorMaxCentavos: 5000000,
      parcelasMin: 6,
      parcelasMax: 48,
    };
    const resultado = {
      modalidade: 'PESSOAL',
      versaoModalidade: 1,
      valorCentavos: 3000000,
      taxaMensal: '0.01',
      parcelas: 24,
      parcelaRegularCentavos: 141220,
      ultimaParcelaCentavos: 141231,
      maiorParcelaCentavos: 141231,
      jurosCentavos: 389291,
      totalCentavos: 3389291,
    };
    const envios: unknown[] = [];
    server.use(
      mockContexto('cliente'),
      http.get('*/api/v1/modalidades', () =>
        HttpResponse.json({ itens: [item], simulacaoDisponivel: true }),
      ),
      http.post('*/api/v1/simulacoes', async ({ request }) => {
        envios.push(await request.json());
        return HttpResponse.json(resultado);
      }),
    );
    const user = userEvent.setup();
    render(createApp({ initialEntry: '/simular' }).element);
    const valor = await screen.findByLabelText('Valor');
    await user.type(valor, '30000');
    await user.type(screen.getByLabelText('Prazo em meses'), '24');
    const finalidade = screen.getByLabelText('Finalidade');
    await user.type(finalidade, 'Reforma');
    await user.click(screen.getByRole('button', { name: 'Simular' }));
    expect(await screen.findByText(/33\.892,91/)).toBeInTheDocument();
    expect(envios).toEqual([
      expect.objectContaining({
        modalidade: 'PESSOAL',
        valorCentavos: 3000000,
        parcelas: 24,
        finalidade: 'Reforma',
      }),
    ]);
    await user.type(finalidade, ' maior');
    expect(
      screen.getByRole('button', { name: 'Solicitar este crédito' }),
    ).toBeInTheDocument();
    await user.clear(valor);
    await user.type(valor, '30000');
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Solicitar este crédito' }),
      ).not.toBeInTheDocument(),
    );
  });
  it('envio vazio marca campos e foca o primeiro inválido', async () => {
    const item = {
      modalidade: 'PESSOAL',
      nome: 'Crédito pessoal',
      versaoModalidade: 1,
      taxaMensal: '0.01',
      valorMinCentavos: 100000,
      valorMaxCentavos: 5000000,
      parcelasMin: 6,
      parcelasMax: 48,
    };
    server.use(
      mockContexto('cliente'),
      http.get('*/api/v1/modalidades', () =>
        HttpResponse.json({ itens: [item], simulacaoDisponivel: true }),
      ),
    );
    const user = userEvent.setup();
    render(createApp({ initialEntry: '/simular' }).element);
    const valor = await screen.findByLabelText('Valor');
    await user.click(screen.getByRole('button', { name: 'Simular' }));
    await waitFor(() => expect(valor).toHaveFocus());
    expect(valor).toHaveAttribute('aria-invalid', 'true');
  });
  it.each([false, true])(
    'modalidade indisponível relê catálogo e preserva entrada (vazio=%s)',
    async (vazio) => {
      const pessoal = {
        modalidade: 'PESSOAL',
        nome: 'Crédito pessoal',
        versaoModalidade: 1,
        taxaMensal: '0.01',
        valorMinCentavos: 100000,
        valorMaxCentavos: 5000000,
        parcelasMin: 6,
        parcelasMax: 48,
      };
      const consignado = {
        ...pessoal,
        modalidade: 'CONSIGNADO',
        nome: 'Consignado',
        taxaMensal: '0.008',
      };
      let leituras = 0;
      server.use(
        mockContexto('cliente'),
        http.get('*/api/v1/modalidades', () =>
          HttpResponse.json(
            ++leituras === 1
              ? { itens: [pessoal, consignado], simulacaoDisponivel: true }
              : {
                  itens: vazio ? [] : [consignado],
                  simulacaoDisponivel: !vazio,
                },
          ),
        ),
        http.post('*/api/v1/simulacoes', () =>
          HttpResponse.json(
            {
              codigo: 'MODALIDADE_INDISPONIVEL',
              mensagem: 'Selecione uma modalidade disponível.',
            },
            { status: 422 },
          ),
        ),
      );
      const user = userEvent.setup();
      render(createApp({ initialEntry: '/simular' }).element);
      const valor = await screen.findByLabelText(
        'Valor',
        {},
        { timeout: 1500 },
      );
      await user.type(valor, '30000');
      await user.type(screen.getByLabelText('Prazo em meses'), '24');
      await user.type(screen.getByLabelText('Finalidade'), 'Reforma');
      await user.click(screen.getByRole('button', { name: 'Simular' }));
      if (vazio)
        expect(
          await screen.findByText('Simulação indisponível'),
        ).toBeInTheDocument();
      else {
        expect(
          await screen.findByText('Selecione uma modalidade disponível.'),
        ).toBeInTheDocument();
        expect(screen.getByLabelText('Finalidade')).toHaveValue('Reforma');
        expect(screen.getByLabelText('Prazo em meses')).toHaveValue('24');
        expect(screen.getByLabelText('Modalidade')).toHaveValue('');
      }
      expect(leituras).toBeGreaterThanOrEqual(2);
      expect(
        screen.queryByRole('button', { name: 'Solicitar este crédito' }),
      ).not.toBeInTheDocument();
    },
  );
  it('resposta ilegível não cria resultado e permite repetir preservando os campos', async () => {
    const item = {
      modalidade: 'PESSOAL',
      nome: 'Crédito pessoal',
      versaoModalidade: 1,
      taxaMensal: '0.01',
      valorMinCentavos: 100000,
      valorMaxCentavos: 5000000,
      parcelasMin: 6,
      parcelasMax: 48,
    };
    server.use(
      mockContexto('cliente'),
      http.get('*/api/v1/modalidades', () =>
        HttpResponse.json({ itens: [item], simulacaoDisponivel: true }),
      ),
      http.post('*/api/v1/simulacoes', () =>
        HttpResponse.json({ totalCentavos: 'inválido' }),
      ),
    );
    const user = userEvent.setup();
    render(createApp({ initialEntry: '/simular' }).element);
    const valor = await screen.findByLabelText('Valor', {}, { timeout: 1500 });
    await user.type(valor, '30000');
    await user.type(screen.getByLabelText('Prazo em meses'), '24');
    await user.type(screen.getByLabelText('Finalidade'), 'Reforma');
    await user.click(screen.getByRole('button', { name: 'Simular' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText('Finalidade')).toHaveValue('Reforma');
    expect(screen.getByRole('button', { name: 'Simular' })).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'Solicitar este crédito' }),
    ).not.toBeInTheDocument();
  });
  it.each([400, 415, 500, 503])(
    'erro HTTP %i preserva campos e permite nova tentativa',
    async (status) => {
      const item = {
        modalidade: 'PESSOAL',
        nome: 'Crédito pessoal',
        versaoModalidade: 1,
        taxaMensal: '0.01',
        valorMinCentavos: 100000,
        valorMaxCentavos: 5000000,
        parcelasMin: 6,
        parcelasMax: 48,
      };
      const codigo = (
        {
          400: 'REQUISICAO_INVALIDA',
          415: 'TIPO_NAO_ACEITO',
          500: 'ERRO_INTERNO',
          503: 'SERVICO_INDISPONIVEL',
        } as Record<number, string>
      )[status];
      server.use(
        mockContexto('cliente'),
        http.get('*/api/v1/modalidades', () =>
          HttpResponse.json({ itens: [item], simulacaoDisponivel: true }),
        ),
        http.post('*/api/v1/simulacoes', () =>
          HttpResponse.json(
            { codigo, mensagem: 'Falha fictícia.' },
            { status },
          ),
        ),
      );
      const user = userEvent.setup();
      render(createApp({ initialEntry: '/simular' }).element);
      const valor = await screen.findByLabelText(
        'Valor',
        {},
        { timeout: 1500 },
      );
      await user.type(valor, '30000');
      await user.type(screen.getByLabelText('Prazo em meses'), '24');
      await user.type(screen.getByLabelText('Finalidade'), 'Reforma');
      await user.click(screen.getByRole('button', { name: 'Simular' }));
      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.getByLabelText('Finalidade')).toHaveValue('Reforma');
      expect(screen.getByRole('button', { name: 'Simular' })).toBeEnabled();
      expect(
        screen.queryByRole('button', { name: 'Solicitar este crédito' }),
      ).not.toBeInTheDocument();
    },
  );
  it('colar finalidade longa não a corta e mostra erro ao enviar', async () => {
    const item = {
      modalidade: 'PESSOAL',
      nome: 'Crédito pessoal',
      versaoModalidade: 1,
      taxaMensal: '0.01',
      valorMinCentavos: 100000,
      valorMaxCentavos: 5000000,
      parcelasMin: 6,
      parcelasMax: 48,
    };
    server.use(
      mockContexto('cliente'),
      http.get('*/api/v1/modalidades', () =>
        HttpResponse.json({ itens: [item], simulacaoDisponivel: true }),
      ),
    );
    const user = userEvent.setup();
    render(createApp({ initialEntry: '/simular' }).element);
    const valor = await screen.findByLabelText('Valor', {}, { timeout: 1500 });
    await user.type(valor, '30000');
    await user.type(screen.getByLabelText('Prazo em meses'), '24');
    const finalidade = screen.getByLabelText('Finalidade');
    await user.click(finalidade);
    await user.paste('a'.repeat(201));
    await user.click(screen.getByRole('button', { name: 'Simular' }));
    expect(finalidade).toHaveValue('a'.repeat(201));
    await waitFor(() =>
      expect(finalidade).toHaveAttribute('aria-invalid', 'true'),
    );
  });
  it('requisição pendente bloqueia campos e impede envios duplicados', async () => {
    const item = {
      modalidade: 'PESSOAL',
      nome: 'Crédito pessoal',
      versaoModalidade: 1,
      taxaMensal: '0.01',
      valorMinCentavos: 100000,
      valorMaxCentavos: 5000000,
      parcelasMin: 6,
      parcelasMax: 48,
    };
    const resultado = {
      modalidade: 'PESSOAL',
      versaoModalidade: 1,
      valorCentavos: 3000000,
      taxaMensal: '0.01',
      parcelas: 24,
      parcelaRegularCentavos: 141220,
      ultimaParcelaCentavos: 141231,
      maiorParcelaCentavos: 141231,
      jurosCentavos: 389291,
      totalCentavos: 3389291,
    };
    let release: (() => void) | undefined;
    const espera = new Promise<void>((resolve) => {
      release = resolve;
    });
    let pedidos = 0;
    server.use(
      mockContexto('cliente'),
      http.get('*/api/v1/modalidades', () =>
        HttpResponse.json({ itens: [item], simulacaoDisponivel: true }),
      ),
      http.post('*/api/v1/simulacoes', async () => {
        pedidos++;
        await espera;
        return HttpResponse.json(resultado);
      }),
    );
    const user = userEvent.setup();
    render(createApp({ initialEntry: '/simular' }).element);
    const valor = await screen.findByLabelText('Valor', {}, { timeout: 1500 });
    await user.type(valor, '30000');
    await user.type(screen.getByLabelText('Prazo em meses'), '24');
    await user.type(screen.getByLabelText('Finalidade'), 'Reforma');
    await user.click(screen.getByRole('button', { name: 'Simular' }));
    await waitFor(() => expect(pedidos).toBe(1));
    expect(valor).toBeDisabled();
    expect(screen.getByLabelText('Finalidade')).toBeDisabled();
    await user.keyboard('{Enter}');
    expect(pedidos).toBe(1);
    release?.();
    expect(await screen.findByText(/33\.892,91/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Simular' })).toHaveFocus(),
    );
  });
  it('região de resultado anuncia orientação desde a primeira renderização', async () => {
    const item = {
      modalidade: 'PESSOAL',
      nome: 'Crédito pessoal',
      versaoModalidade: 1,
      taxaMensal: '0.01',
      valorMinCentavos: 100000,
      valorMaxCentavos: 5000000,
      parcelasMin: 6,
      parcelasMax: 48,
    };
    server.use(
      mockContexto('cliente'),
      http.get('*/api/v1/modalidades', () =>
        HttpResponse.json({ itens: [item], simulacaoDisponivel: true }),
      ),
    );
    render(createApp({ initialEntry: '/simular' }).element);
    const orientacao = await screen.findByText(
      'As parcelas e o custo total aparecem aqui depois da simulação.',
      {},
      { timeout: 1500 },
    );
    expect(orientacao.closest('[aria-live="polite"]')).not.toBeNull();
  });
  it('resultado de versão nova prevalece, relê catálogo e envia finalidade atual normalizada', async () => {
    const item = {
      modalidade: 'PESSOAL',
      nome: 'Crédito pessoal',
      versaoModalidade: 1,
      taxaMensal: '0.01',
      valorMinCentavos: 100000,
      valorMaxCentavos: 5000000,
      parcelasMin: 6,
      parcelasMax: 48,
    };
    const resultado = {
      modalidade: 'PESSOAL',
      versaoModalidade: 2,
      valorCentavos: 3000000,
      taxaMensal: '0.01',
      parcelas: 24,
      parcelaRegularCentavos: 141220,
      ultimaParcelaCentavos: 141231,
      maiorParcelaCentavos: 141231,
      jurosCentavos: 389291,
      totalCentavos: 3389291,
    };
    let leituras = 0;
    server.use(
      mockContexto('cliente'),
      http.get('*/api/v1/modalidades', () =>
        HttpResponse.json({
          itens: [{ ...item, versaoModalidade: ++leituras === 1 ? 1 : 2 }],
          simulacaoDisponivel: true,
        }),
      ),
      http.post('*/api/v1/simulacoes', () => HttpResponse.json(resultado)),
    );
    const user = userEvent.setup();
    const app = createApp({ initialEntry: '/simular' });
    let termosNavegados: unknown;
    app.router.subscribe((state) => {
      if (
        state.location.pathname === '/solicitacoes/nova' &&
        state.location.state
      )
        termosNavegados = state.location.state;
    });
    render(app.element);
    await user.type(await screen.findByLabelText('Valor'), '30000');
    await user.type(screen.getByLabelText('Prazo em meses'), '24');
    const finalidade = screen.getByLabelText('Finalidade');
    await user.type(finalidade, 'Reforma');
    await user.click(screen.getByRole('button', { name: 'Simular' }));
    expect(await screen.findByText(/33\.892,91/)).toBeInTheDocument();
    await waitFor(() => expect(leituras).toBeGreaterThanOrEqual(2));
    await user.clear(finalidade);
    await user.type(finalidade, '  Cafe\u0301  ');
    await user.click(
      screen.getByRole('button', { name: 'Solicitar este crédito' }),
    );
    await waitFor(() =>
      expect(app.router.state.location.pathname).toBe('/solicitacoes/nova'),
    );
    expect(
      await screen.findByRole('heading', { name: 'Crédito simulado' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/23 × R\$ 1\.412,20/)).toBeInTheDocument();
    expect(termosNavegados).toEqual({
      nomeModalidade: 'Crédito pessoal',
      finalidade: 'Café',
      simulacao: resultado,
    });
  });
  it.each(['rede', 'campo'] as const)(
    'erro de %s preserva formulário e exige nova ação',
    async (tipo) => {
      const item = {
        modalidade: 'PESSOAL',
        nome: 'Crédito pessoal',
        versaoModalidade: 1,
        taxaMensal: '0.01',
        valorMinCentavos: 100000,
        valorMaxCentavos: 5000000,
        parcelasMin: 6,
        parcelasMax: 48,
      };
      let envios = 0;
      server.use(
        mockContexto('cliente'),
        http.get('*/api/v1/modalidades', () =>
          HttpResponse.json({ itens: [item], simulacaoDisponivel: true }),
        ),
        http.post('*/api/v1/simulacoes', () => {
          envios++;
          return tipo === 'rede'
            ? HttpResponse.error()
            : HttpResponse.json(
                {
                  codigo: 'CAMPO_INVALIDO',
                  mensagem: 'Revise os dados informados.',
                  erros: [
                    {
                      campo: 'parcelas',
                      codigo: 'FORA_DA_FAIXA',
                      mensagem: 'Revise o prazo.',
                    },
                  ],
                },
                { status: 422 },
              );
        }),
      );
      const user = userEvent.setup();
      render(createApp({ initialEntry: '/simular' }).element);
      const valor = await screen.findByLabelText('Valor');
      await user.type(valor, '30000');
      const prazo = screen.getByLabelText('Prazo em meses');
      await user.type(prazo, '24');
      await user.type(screen.getByLabelText('Finalidade'), 'Reforma');
      await user.click(screen.getByRole('button', { name: 'Simular' }));
      if (tipo === 'rede')
        expect(await screen.findByRole('alert')).toBeInTheDocument();
      else
        await waitFor(() =>
          expect(prazo).toHaveAttribute('aria-invalid', 'true'),
        );
      expect(screen.getByLabelText('Finalidade')).toHaveValue('Reforma');
      expect(screen.getByRole('button', { name: 'Simular' })).toBeEnabled();
      expect(envios).toBe(1);
    },
  );
});
