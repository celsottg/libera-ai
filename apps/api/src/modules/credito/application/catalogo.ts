import {
  limitesCredito,
  modalidades,
  modalidadesVigentes,
  type Modalidade,
  type VersaoModalidade,
} from '../domain/catalogo';
import { escreverTaxaMensal } from '../domain/taxa';
import { FalhaCredito } from './falha';
import type { CatalogoCredito, RelogioCredito } from './portas';

export class CatalogoVigente {
  constructor(
    private readonly catalogo: CatalogoCredito,
    private readonly relogio: RelogioCredito,
  ) {}

  async listarModalidadesVigentes() {
    const vigentes = await this.ler();
    const itens = modalidades.flatMap((modalidade) => {
      const versao = vigentes.get(modalidade);
      if (!versao) return [];
      return [
        {
          modalidade,
          nome: versao.nome,
          versaoModalidade: versao.versao,
          taxaMensal: taxaDaVersao(versao),
          ...limitesCredito,
        },
      ];
    });
    return { itens, simulacaoDisponivel: itens.length > 0 };
  }

  async buscarModalidadeVigente(modalidade: Modalidade, instante?: number) {
    return (await this.ler(instante)).get(modalidade);
  }

  private async ler(instante = this.relogio.agora()) {
    const versoes = await this.lerVersoes();
    return modalidadesVigentes(versoes, instante);
  }

  private async lerVersoes() {
    try {
      return await this.catalogo.listarVersoes();
    } catch {
      throw new FalhaCredito('SERVICO_INDISPONIVEL');
    }
  }
}

export function taxaDaVersao(versao: VersaoModalidade): string {
  if (!versao.nome.trim())
    throw new Error('Nome ausente na versão da modalidade.');
  return escreverTaxaMensal(versao.taxaMensalBps);
}
