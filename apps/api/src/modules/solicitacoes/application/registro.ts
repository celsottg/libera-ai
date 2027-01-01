import { uuid, type CategoriaInicial } from '../domain/arquivo';
import { campoInvalido, FalhaSolicitacoes, type ErroCampo } from './falha';
import type {
  ArquivoTemporario,
  CreditoDoPedido,
  DocumentoInicial,
  EnvioSalvo,
  Referencias,
  RegistroPedidos,
  StorageComprovantes,
} from './portas';

const documentosIniciais = [
  { chave: 'identidade', categoria: 'IDENTIDADE', tipos: ['RG', 'CNH'] },
  {
    chave: 'renda',
    categoria: 'RENDA',
    tipos: ['HOLERITE', 'EXTRATO_BANCARIO'],
  },
] as const;

type DocumentoEntrada = {
  chave: string;
  categoria: CategoriaInicial;
  tipo: string;
  referencias: string[];
};

export class RegistroSolicitacao {
  constructor(
    private readonly pedidos: RegistroPedidos,
    private readonly referencias: Pick<Referencias, 'abrir'>,
    private readonly storage: Pick<StorageComprovantes, 'tamanho'>,
    private readonly credito: CreditoDoPedido,
    private readonly resumir: (texto: string) => string,
    private readonly agora: () => number,
    private readonly proteger: <T>(
      arquivos: readonly ArquivoTemporario[],
      executar: () => Promise<T>,
    ) => Promise<T> = (_, executar) => executar(),
  ) {}

  async executar(titularId: string, entrada: Record<string, unknown>) {
    const instante = this.agora();
    const { termos, erros: errosCredito } = this.credito.validar(entrada);
    const erros = [...errosCredito];
    const { chaveEnvio, rendaDeclaradaCentavos } = entrada;
    if (!uuid(chaveEnvio)) erros.push(campoInvalido('chaveEnvio'));
    if (!rendaValida(rendaDeclaradaCentavos))
      erros.push(campoInvalido('rendaDeclaradaCentavos'));
    const documentosEntrada = lerDocumentos(entrada, erros);
    if (
      erros.length ||
      !termos ||
      !uuid(chaveEnvio) ||
      !rendaValida(rendaDeclaradaCentavos)
    )
      throw new FalhaSolicitacoes('CAMPO_INVALIDO', erros);

    const chave = chaveEnvio.toLowerCase();
    const evidencias = this.abrirDocumentos(
      documentosEntrada,
      titularId,
      chave,
    );
    const documentos: DocumentoInicial[] = evidencias.map(
      ({ categoria, tipo, arquivos }) => ({
        categoria,
        tipo,
        arquivos: arquivos.map(({ arquivo }) => arquivo),
        resumo: this.resumir(
          JSON.stringify([tipo, arquivos.map(({ arquivo }) => arquivo.sha256)]),
        ),
      }),
    );
    const resumo = this.resumir(
      JSON.stringify([
        termos.versaoModalidade,
        termos.modalidade,
        termos.valorCentavos,
        termos.parcelas,
        termos.finalidade,
        rendaDeclaradaCentavos,
        documentos.map((documento) => documento.resumo),
      ]),
    );
    const arquivos = evidencias.flatMap((documento) => documento.arquivos);
    const expiradas = arquivos.filter(
      ({ arquivo }) => arquivo.expiraEm <= instante,
    );
    return this.proteger(
      arquivos
        .filter(({ arquivo }) => arquivo.expiraEm > instante)
        .map(({ arquivo }) => arquivo),
      async () => {
        const anterior = await this.pedidos.buscarEnvio(titularId, chave);
        if (anterior) return this.resultado(anterior, resumo, false);
        if (expiradas.length)
          throw new FalhaSolicitacoes(
            'REFERENCIA_EXPIRADA',
            expiradas.map(({ campo }) => ({
              campo,
              codigo: 'REFERENCIA_EXPIRADA',
              mensagem: 'Reenvie este arquivo.',
            })),
          );
        const condicoes = await this.credito.conferir(termos, instante);
        if (condicoes.tipo === 'reconfirmar')
          throw new FalhaSolicitacoes(
            'CATALOGO_ALTERADO',
            undefined,
            condicoes.novaSimulacao,
          );
        const invalidas = await Promise.all(
          arquivos.map(async ({ campo, arquivo }) =>
            (await this.storage.tamanho(arquivo.objeto)) ===
            arquivo.tamanhoBytes
              ? []
              : [evidenciaInvalida(campo)],
          ),
        );
        if (invalidas.some((lista) => lista.length))
          throw new FalhaSolicitacoes('EVIDENCIA_INVALIDA', invalidas.flat());

        const { maiorParcelaCentavos, modalidadeVersaoId } = condicoes;
        const alertaInicial = this.credito.excedeLimite(
          maiorParcelaCentavos,
          rendaDeclaradaCentavos,
        );
        const { envio, criado } = await this.pedidos.gravar({
          titularId,
          chaveEnvio: chave,
          termos,
          modalidadeVersaoId,
          rendaDeclaradaCentavos,
          maiorParcelaCentavos,
          alertaInicial,
          documentos,
          resumo,
          instante,
        });
        return this.resultado(envio, resumo, criado);
      },
    );
  }

  private abrirDocumentos(
    documentos: DocumentoEntrada[],
    titularId: string,
    chaveEnvio: string,
  ) {
    const erros: ErroCampo[] = [];
    const objetos = new Set<string>();
    const resultado = documentos.map((documento) => ({
      ...documento,
      arquivos: documento.referencias.flatMap((referencia, i) => {
        const arquivo = this.referencias.abrir(referencia);
        const campo = `${documento.chave}.referencias[${i}]`;
        if (
          !arquivo ||
          arquivo.titularId !== titularId ||
          arquivo.destino.tipo !== 'INICIAL' ||
          arquivo.destino.chaveEnvio !== chaveEnvio ||
          arquivo.destino.categoria !== documento.categoria ||
          objetos.has(arquivo.objeto)
        ) {
          erros.push(evidenciaInvalida(campo));
          return [];
        }
        objetos.add(arquivo.objeto);
        return [{ campo, arquivo }];
      }),
    }));
    if (erros.length) throw new FalhaSolicitacoes('EVIDENCIA_INVALIDA', erros);
    return resultado;
  }

  private resultado(envio: EnvioSalvo, resumo: string, criado: boolean) {
    if (envio.resumo !== resumo)
      throw new FalhaSolicitacoes('CHAVE_REUTILIZADA');
    return {
      criado,
      recibo: {
        id: envio.id,
        status: 'SOLICITADA' as const,
        versao: 1 as const,
        enviadaEm: envio.enviadaEm.toISOString(),
      },
    };
  }
}

function rendaValida(renda: unknown): renda is number {
  return (
    typeof renda === 'number' &&
    Number.isInteger(renda) &&
    renda >= 1 &&
    renda <= 100_000_000
  );
}

function referenciasValidas(valor: unknown): valor is string[] {
  return (
    Array.isArray(valor) &&
    valor.length >= 1 &&
    valor.length <= 3 &&
    valor.every((ref) => typeof ref === 'string' && ref.length > 0) &&
    new Set(valor).size === valor.length
  );
}

function lerDocumentos(
  entrada: Record<string, unknown>,
  erros: ErroCampo[],
): DocumentoEntrada[] {
  return documentosIniciais.flatMap(({ chave, categoria, tipos }) => {
    const documento = entrada[chave];
    const { tipo, referencias } =
      documento && typeof documento === 'object' && !Array.isArray(documento)
        ? (documento as Record<string, unknown>)
        : {};
    const tipoValido = tipos.find((opcao) => opcao === tipo);
    if (!tipoValido) erros.push(campoInvalido(chave + '.tipo'));
    if (!referenciasValidas(referencias))
      erros.push(campoInvalido(chave + '.referencias'));
    if (!tipoValido || !referenciasValidas(referencias)) return [];
    return [{ chave, categoria, tipo: tipoValido, referencias }];
  });
}

function evidenciaInvalida(campo: string): ErroCampo {
  return { campo, codigo: 'CAMPO_INVALIDO', mensagem: 'Confira este arquivo.' };
}
