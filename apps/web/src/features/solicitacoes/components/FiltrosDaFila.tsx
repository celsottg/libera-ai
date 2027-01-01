import { useState } from 'react';
import { formatarCentavos } from '../../../shared/lib/centavos';
import { Botao } from '../../../shared/ui/Botao';
import { CampoValor } from '../../../shared/ui/CampoValor';
import { Selecao } from '../../../shared/ui/Selecao';
import {
  erroFaixa,
  filtrosDaUrl,
  riscoPedido,
  validarFaixa,
  type FiltrosFila,
} from '../model/fila';
import { nomesModalidades, statusPedido } from '../model/pedido';

const todos = 'todos';
const opcoesModalidade = [
  { value: todos, label: 'Todas' },
  ...Object.entries(nomesModalidades).map(([value, label]) => ({
    value,
    label,
  })),
];
const opcoesStatus = [
  { value: todos, label: 'Todos' },
  ...Object.entries(statusPedido).map(([value, { rotulo }]) => ({
    value,
    label: rotulo,
  })),
];
const opcoesRisco = [
  { value: todos, label: 'Todos' },
  ...Object.entries(riscoPedido).map(([value, { rotulo }]) => ({
    value,
    label: rotulo.replace(/^Risco (.)/, (_prefixo, inicial: string) =>
      inicial.toUpperCase(),
    ),
  })),
];

export function FiltrosDaFila({
  id,
  filtros,
  aberto,
  faixaDaApi,
  limpar,
  aplicar,
}: {
  id: string;
  filtros: FiltrosFila;
  aberto: boolean;
  faixaDaApi: boolean;
  limpar?: () => void;
  aplicar: (filtros: FiltrosFila) => void;
}) {
  const [minimo, setMinimo] = useState(textoValor(filtros.valorMinCentavos));
  const [maximo, setMaximo] = useState(textoValor(filtros.valorMaxCentavos));
  const [erros, setErros] =
    useState<ReturnType<typeof validarFaixa>['erros']>();
  const erroMinimo =
    erros?.valorMinCentavos ?? (faixaDaApi ? erroFaixa : undefined);
  const erroMaximo =
    erros?.valorMaxCentavos ?? (faixaDaApi ? erroFaixa : undefined);

  return (
    <form
      className="cartao fila-filtros"
      aria-label="Filtros da fila"
      data-aberto={aberto || faixaDaApi}
      id={id}
      noValidate
      onSubmit={(evento) => {
        evento.preventDefault();
        const faixa = validarFaixa(minimo, maximo);
        setErros(faixa.erros);
        if (!faixa.valores) {
          evento.currentTarget
            .querySelector<HTMLInputElement>(
              faixa.erros.valorMinCentavos
                ? '[name="valorMinCentavos"]'
                : '[name="valorMaxCentavos"]',
            )
            ?.focus();
          return;
        }
        const selecoes = new URLSearchParams();
        const campos = new FormData(evento.currentTarget);
        for (const chave of ['modalidade', 'status', 'risco']) {
          const valor = campos.get(chave);
          if (typeof valor === 'string' && valor !== todos)
            selecoes.set(chave, valor);
        }
        aplicar({ ...filtrosDaUrl(selecoes.toString()), ...faixa.valores });
      }}
    >
      <Selecao
        label="Modalidade"
        name="modalidade"
        defaultValue={filtros.modalidade ?? todos}
        opcoes={opcoesModalidade}
      />
      <Selecao
        label="Status"
        name="status"
        defaultValue={filtros.status ?? todos}
        opcoes={opcoesStatus}
      />
      <Selecao
        label="Risco"
        name="risco"
        defaultValue={filtros.risco ?? todos}
        opcoes={opcoesRisco}
      />
      <CampoValor
        label="Valor mínimo"
        name="valorMinCentavos"
        placeholder="R$ 0,00"
        value={minimo}
        erro={erroMinimo}
        onValueChange={(valor) => {
          setMinimo(valor);
          setErros(undefined);
        }}
      />
      <CampoValor
        label="Valor máximo"
        name="valorMaxCentavos"
        placeholder="R$ 50.000,00"
        value={maximo}
        erro={erroMaximo}
        onValueChange={(valor) => {
          setMaximo(valor);
          setErros(undefined);
        }}
      />
      <Botao type="submit" variant="secondary">
        Filtrar
      </Botao>
      {limpar && (
        <Botao
          type="button"
          variant="text"
          className="fila-limpar"
          onClick={limpar}
        >
          Limpar filtros
        </Botao>
      )}
    </form>
  );
}

function textoValor(valor: number | undefined) {
  return valor === undefined ? '' : formatarCentavos(valor);
}
