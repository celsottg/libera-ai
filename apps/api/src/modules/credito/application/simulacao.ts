import {
  limitesCredito,
  modalidades,
  type Modalidade,
  type VersaoModalidade,
} from '../domain/catalogo';
import { calcularPrice } from '../domain/price';
import { taxaDaVersao, type CatalogoVigente } from './catalogo';
import { FalhaCredito, type ErroCampoCredito } from './falha';

interface EntradaValidada {
  modalidade: Modalidade;
  valorCentavos: number;
  parcelas: number;
  finalidade: string;
}

type Corpo = Record<string, unknown>;

export class SimulacaoCredito {
  constructor(private readonly catalogo: CatalogoVigente) {}

  async simularCredito(entrada: Corpo) {
    const erros: ErroCampoCredito[] = [];
    const validada = validarEntrada(entrada, erros);
    if (!validada) throw new FalhaCredito('CAMPO_INVALIDO', erros);
    const versao = await this.modalidadeVigente(validada.modalidade);
    return calcularSimulacao(validada, versao);
  }

  async conferirCondicoesDoEnvio(entrada: Corpo, instante?: number) {
    const { termos, erros } = validarTermosDoEnvio(entrada);
    if (!termos) throw new FalhaCredito('CAMPO_INVALIDO', erros);
    const { versaoModalidade: versaoConfirmada, ...validada } = termos;
    const versao = await this.modalidadeVigente(validada.modalidade, instante);
    const simulacao = calcularSimulacao(validada, versao);
    if (simulacao.versaoModalidade !== versaoConfirmada)
      return { tipo: 'reconfirmar', novaSimulacao: simulacao } as const;
    return {
      tipo: 'confirmada',
      simulacao,
      modalidadeVersaoId: String(versao.id),
      finalidade: validada.finalidade,
    } as const;
  }

  private async modalidadeVigente(modalidade: Modalidade, instante?: number) {
    const versao = await this.catalogo.buscarModalidadeVigente(
      modalidade,
      instante,
    );
    if (!versao) throw new FalhaCredito('MODALIDADE_INDISPONIVEL');
    return versao;
  }
}

export function validarTermosDoEnvio(entrada: Corpo) {
  const erros: ErroCampoCredito[] = [];
  const dados = validarEntrada(entrada, erros);
  const versaoModalidade = inteiroNoIntervalo(
    entrada.versaoModalidade,
    'versaoModalidade',
    1,
    Number.MAX_SAFE_INTEGER,
    erros,
  );
  return {
    termos:
      dados && versaoModalidade !== undefined
        ? { ...dados, versaoModalidade }
        : undefined,
    erros,
  };
}

function validarEntrada(
  entrada: Corpo,
  erros: ErroCampoCredito[],
): EntradaValidada | undefined {
  const { valorMinCentavos, valorMaxCentavos, parcelasMin, parcelasMax } =
    limitesCredito;
  const modalidade = modalidades.find(
    (codigo) => codigo === entrada.modalidade,
  );
  if (!modalidade)
    erros.push(campoInvalido('modalidade', 'Selecione uma modalidade válida.'));
  const valorCentavos = inteiroNoIntervalo(
    entrada.valorCentavos,
    'valorCentavos',
    valorMinCentavos,
    valorMaxCentavos,
    erros,
  );
  const parcelas = inteiroNoIntervalo(
    entrada.parcelas,
    'parcelas',
    parcelasMin,
    parcelasMax,
    erros,
  );
  const finalidade =
    typeof entrada.finalidade === 'string'
      ? entrada.finalidade.replace(/\r\n?/g, '\n').normalize('NFC').trim()
      : '';
  if (
    !/[^\s\u0085]/u.test(finalidade) ||
    [...finalidade].length > 200 ||
    finalidade.includes('\0')
  )
    erros.push(
      campoInvalido(
        'finalidade',
        'Informe a finalidade em até 200 caracteres.',
      ),
    );
  if (
    erros.length ||
    !modalidade ||
    valorCentavos === undefined ||
    parcelas === undefined
  )
    return;
  return { modalidade, valorCentavos, parcelas, finalidade };
}

function inteiroNoIntervalo(
  valor: unknown,
  campo: 'valorCentavos' | 'parcelas' | 'versaoModalidade',
  minimo: number,
  maximo: number,
  erros: ErroCampoCredito[],
): number | undefined {
  if (
    typeof valor !== 'number' ||
    !Number.isInteger(valor) ||
    (campo === 'versaoModalidade' && (valor < minimo || valor > maximo))
  ) {
    erros.push(campoInvalido(campo, 'Verifique o valor informado.'));
    return;
  }
  if (valor < minimo || valor > maximo) {
    erros.push({
      campo,
      codigo: 'FORA_DA_FAIXA',
      mensagem:
        campo === 'parcelas'
          ? `Informe de ${minimo} a ${maximo} parcelas.`
          : 'Informe um valor dentro dos limites da modalidade.',
    });
    return;
  }
  return valor;
}

function campoInvalido(campo: string, mensagem: string): ErroCampoCredito {
  return { campo, codigo: 'CAMPO_INVALIDO', mensagem };
}

function calcularSimulacao(
  { modalidade, valorCentavos, parcelas }: EntradaValidada,
  versao: VersaoModalidade,
) {
  const taxaMensal = taxaDaVersao(versao);
  const {
    parcelasCentavos,
    maiorParcelaCentavos,
    jurosCentavos,
    totalCentavos,
  } = calcularPrice({
    valorCentavos,
    taxaMensalBps: versao.taxaMensalBps,
    meses: parcelas,
  });
  return {
    modalidade,
    versaoModalidade: versao.versao,
    valorCentavos,
    taxaMensal,
    parcelas,
    parcelaRegularCentavos: parcelasCentavos[0]!,
    ultimaParcelaCentavos: parcelasCentavos[parcelas - 1]!,
    maiorParcelaCentavos,
    jurosCentavos,
    totalCentavos,
  };
}
