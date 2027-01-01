import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, it } from 'vitest';
import { createApp } from '../src/app/App';
import { queryKeys } from '../src/shared/api/keys';
import { simulacaoFormSchema } from '../src/features/credito/model/simulacao';
import { createMockServer, mockContexto } from './msw/server';
import { apiExample } from './msw/examples';

const server = createMockServer();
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
const lista = (itens = [pessoal, consignado]) => ({
  itens,
  simulacaoDisponivel: itens.length > 0,
});
function montar() {
  server.use(
    mockContexto('cliente'),
    http.get('*/api/v1/modalidades', () => HttpResponse.json(lista())),
    http.post('*/api/v1/simulacoes', () => HttpResponse.json(resultado)),
  );
  const app = createApp({ initialEntry: '/simular' });
  render(app.element);
  return { app, user: userEvent.setup() };
}
async function preencher(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText('Valor'), '30000');
  await user.type(screen.getByLabelText('Prazo em meses'), '24');
  await user.type(screen.getByLabelText('Finalidade'), 'Reforma');
}
async function calcular(user: ReturnType<typeof userEvent.setup>) {
  await preencher(user);
  await user.click(screen.getByRole('button', { name: 'Simular' }));
  await screen.findByRole('button', { name: 'Solicitar este crédito' });
}

it.each(['modalidade', 'prazo'] as const)(
  'alterar %s invalida o resultado, inclusive voltando ao original',
  async (campo) => {
    const { user } = montar();
    await calcular(user);
    if (campo === 'modalidade') {
      const seletor = screen.getByLabelText('Modalidade');
      await user.selectOptions(seletor, 'CONSIGNADO');
      await user.selectOptions(seletor, 'PESSOAL');
    } else {
      const prazo = screen.getByLabelText('Prazo em meses');
      await user.clear(prazo);
      await user.type(prazo, '25');
      await user.clear(prazo);
      await user.type(prazo, '24');
    }
    expect(
      screen.queryByRole('button', { name: 'Solicitar este crédito' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('As condições mudaram. Simule novamente.'),
    ).toBeInTheDocument();
  },
);

it('Enter no valor e formatação no desfoque preservam resultado e devolvem foco ao botão', async () => {
  const { user } = montar();
  await user.type(await screen.findByLabelText('Prazo em meses'), '24');
  await user.type(screen.getByLabelText('Finalidade'), 'Reforma');
  const valor = screen.getByLabelText('Valor');
  await user.type(valor, '30000');
  await user.keyboard('{Enter}');
  await screen.findByRole('button', { name: 'Solicitar este crédito' });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Simular' })).toHaveFocus(),
  );
  expect(valor).toHaveValue('R$ 30.000,00');
  expect(
    screen.getByRole('button', { name: 'Solicitar este crédito' }),
  ).toBeInTheDocument();
});

it('finalidade inválida impede Solicitar e foca o campo', async () => {
  const { user, app } = montar();
  await calcular(user);
  const finalidade = screen.getByLabelText('Finalidade');
  await user.clear(finalidade);
  await user.click(
    screen.getByRole('button', { name: 'Solicitar este crédito' }),
  );
  expect(app.router.state.location.pathname).toBe('/simular');
  await waitFor(() => expect(finalidade).toHaveFocus());
  expect(finalidade).toHaveAttribute('aria-invalid', 'true');
});

it('resultado anterior não permite solicitar enquanto novo envio está pendente', async () => {
  const { user } = montar();
  let envios = 0;
  let liberar: (() => void) | undefined;
  const espera = new Promise<void>((resolve) => {
    liberar = resolve;
  });
  server.use(
    http.post('*/api/v1/simulacoes', async () => {
      if (++envios > 1) await espera;
      return HttpResponse.json(resultado);
    }),
  );
  await calcular(user);
  await user.click(screen.getByRole('button', { name: 'Simular' }));
  await waitFor(() => expect(envios).toBe(2));
  expect(
    screen.getByRole('button', { name: 'Solicitar este crédito' }),
  ).toBeDisabled();
  liberar?.();
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: 'Solicitar este crédito' }),
    ).toBeEnabled(),
  );
});

it.each(['formato', 'valor', 'modalidade'] as const)(
  'CR02 com %s incompatível não produz resultado',
  async (tipo) => {
    const { user } = montar();
    server.use(
      http.post('*/api/v1/simulacoes', () =>
        HttpResponse.json(
          tipo === 'valor'
            ? { ...resultado, valorCentavos: 3000001 }
            : tipo === 'modalidade'
              ? { ...resultado, modalidade: 'CONSIGNADO' }
              : { ...resultado, totalCentavos: '3389291' },
        ),
      ),
    );
    await preencher(user);
    await user.click(screen.getByRole('button', { name: 'Simular' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Solicitar este crédito' }),
    ).not.toBeInTheDocument();
  },
);

it('CR01 com taxa malformada não monta formulário', async () => {
  const { app } = montar();
  server.use(
    http.get('*/api/v1/modalidades', () =>
      HttpResponse.json(lista([{ ...pessoal, taxaMensal: '1%' }])),
    ),
  );
  expect(await screen.findByRole('alert')).toBeInTheDocument();
  expect(screen.queryByLabelText('Valor')).not.toBeInTheDocument();
  expect(app.router.state.location.pathname).toBe('/simular');
});

it.each(['removida', 'falha'] as const)(
  'releitura %s conserva formulário e reage à atualização',
  async (tipo) => {
    const { user } = montar();
    let leituras = 0;
    server.use(
      http.get('*/api/v1/modalidades', () => {
        if (++leituras === 1) return HttpResponse.json(lista());
        return tipo === 'falha'
          ? HttpResponse.json(
              { codigo: 'SERVICO_INDISPONIVEL', mensagem: 'Falha fictícia' },
              { status: 503 },
            )
          : HttpResponse.json(lista([consignado]));
      }),
      http.post('*/api/v1/simulacoes', () =>
        HttpResponse.json({ ...resultado, versaoModalidade: 2 }),
      ),
    );
    await preencher(user);
    await user.click(screen.getByRole('button', { name: 'Simular' }));
    await waitFor(() => expect(leituras).toBeGreaterThanOrEqual(2));
    if (tipo === 'removida') {
      await waitFor(() =>
        expect(screen.getByLabelText('Modalidade')).toHaveValue(''),
      );
      expect(
        screen.queryByRole('button', { name: 'Solicitar este crédito' }),
      ).not.toBeInTheDocument();
    } else expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByLabelText('Finalidade')).toHaveValue('Reforma');
  },
);

it('última parcela menor que a regular aparece com rótulo e valor corretos', async () => {
  const { user } = montar();
  const taxa2 = { ...pessoal, taxaMensal: '0.02' };
  server.use(
    http.get('*/api/v1/modalidades', () => HttpResponse.json(lista([taxa2]))),
    http.post('*/api/v1/simulacoes', () =>
      HttpResponse.json({
        ...resultado,
        valorCentavos: 1000000,
        taxaMensal: '0.02',
        parcelas: 12,
        parcelaRegularCentavos: 94560,
        ultimaParcelaCentavos: 94555,
        maiorParcelaCentavos: 94560,
        jurosCentavos: 134715,
        totalCentavos: 1134715,
      }),
    ),
  );
  await user.type(await screen.findByLabelText('Valor'), '10000');
  await user.type(screen.getByLabelText('Prazo em meses'), '12');
  await user.type(screen.getByLabelText('Finalidade'), 'Reforma');
  await user.click(screen.getByRole('button', { name: 'Simular' }));
  expect(await screen.findByText('11 parcelas de')).toBeInTheDocument();
  expect(screen.getByText(/945,60/)).toBeInTheDocument();
  expect(screen.getByText(/945,55/)).toBeInTheDocument();
});

it.each([
  ['valorCentavos', '4000,01'],
  ['parcelas', '9'],
] as const)('aplica limite de modalidade em %s', (campo, valor) => {
  const item = {
    ...pessoal,
    modalidade: 'PESSOAL' as const,
    valorMinCentavos: 200000,
    valorMaxCentavos: 400000,
    parcelasMin: 10,
    parcelasMax: 12,
  };
  const campos = {
    modalidade: 'PESSOAL',
    valorCentavos: '2000',
    parcelas: '10',
    finalidade: 'Reforma',
    [campo]: valor,
  };
  const saida = simulacaoFormSchema(item).safeParse(campos);
  expect(saida.success).toBe(false);
  expect(saida.error?.issues.map((erro) => erro.path)).toContainEqual([campo]);
});

it('trocar modalidade após 422 limpa o erro e revalida valor e prazo com os novos limites', async () => {
  const { user } = montar();
  const limitada = {
    ...consignado,
    valorMinCentavos: 4000000,
    valorMaxCentavos: 5000000,
    parcelasMin: 6,
    parcelasMax: 12,
  };
  server.use(
    http.get('*/api/v1/modalidades', () =>
      HttpResponse.json(lista([pessoal, limitada])),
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
  await preencher(user);
  await user.click(screen.getByRole('button', { name: 'Simular' }));
  const modalidade = screen.getByLabelText('Modalidade');
  await waitFor(() =>
    expect(modalidade).toHaveAttribute('aria-invalid', 'true'),
  );
  await user.selectOptions(modalidade, 'CONSIGNADO');
  await waitFor(() =>
    expect(modalidade).not.toHaveAttribute('aria-invalid', 'true'),
  );
  await waitFor(() =>
    expect(screen.getByLabelText('Valor')).toHaveAttribute(
      'aria-invalid',
      'true',
    ),
  );
  await waitFor(() =>
    expect(screen.getByLabelText('Prazo em meses')).toHaveAttribute(
      'aria-invalid',
      'true',
    ),
  );
});

it('trocar modalidade após releitura antes do primeiro envio limpa erro manual imediatamente', async () => {
  const { user, app } = montar();
  await screen.findByLabelText('Valor');
  await waitFor(() =>
    expect(screen.getByLabelText('Modalidade')).toHaveValue('PESSOAL'),
  );
  server.use(
    http.get('*/api/v1/modalidades', () =>
      HttpResponse.json(lista([consignado])),
    ),
  );
  await act(async () => {
    await app.queryClient.invalidateQueries({
      queryKey: queryKeys.modalidades(),
    });
  });
  const modalidade = screen.getByLabelText('Modalidade');
  await waitFor(() =>
    expect(modalidade).toHaveAttribute('aria-invalid', 'true'),
  );
  expect(modalidade).toHaveValue('');
  await user.selectOptions(modalidade, 'CONSIGNADO');
  await waitFor(() =>
    expect(modalidade).not.toHaveAttribute('aria-invalid', 'true'),
  );
});

it.each([
  [403, 'CSRF_INVALIDO'],
  [401, 'SESSAO_INVALIDA'],
  [403, 'ACESSO_NEGADO'],
] as const)(
  'CR02 %s %s aplica reação global sem aviso genérico ou reenvio',
  async (status, codigo) => {
    const { user, app } = montar();
    let envios = 0;
    const exemplo = apiExample('CR02', status, codigo);
    server.use(
      http.post('*/api/v1/simulacoes', () => {
        envios++;
        return HttpResponse.json(exemplo.body!, { status });
      }),
    );
    await preencher(user);
    await user.click(screen.getByRole('button', { name: 'Simular' }));
    if (codigo === 'CSRF_INVALIDO') {
      expect(
        await screen.findAllByText('Por segurança, refaça a ação.'),
      ).toHaveLength(1);
      expect(screen.getByLabelText('Modalidade')).toHaveValue('PESSOAL');
      expect(screen.getByLabelText('Valor')).toHaveValue('R$ 30.000,00');
      expect(screen.getByLabelText('Prazo em meses')).toHaveValue('24');
      expect(screen.getByLabelText('Finalidade')).toHaveValue('Reforma');
    } else if (codigo === 'SESSAO_INVALIDA') {
      await waitFor(() =>
        expect(app.router.state.location.pathname).toBe('/entrar'),
      );
      const search = new URLSearchParams(app.router.state.location.search);
      expect(search.get('retorno')).toBe('/simular');
      expect(app.router.state.location.search).not.toMatch(/30000|Reforma|24/);
    } else {
      expect(
        await screen.findAllByRole('heading', { name: 'Sem acesso' }),
      ).toHaveLength(1);
    }
    expect(
      screen.queryByText('Não foi possível concluir a operação.'),
    ).not.toBeInTheDocument();
    expect(envios).toBe(1);
  },
);
