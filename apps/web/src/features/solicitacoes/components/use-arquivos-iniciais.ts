import { useEffect, useRef, useState } from 'react';
import { ApiError, isCancellation } from '../../../shared/api/error';
import { useApiRequest } from '../../../shared/api/use-api';
import { useEspera } from '../../../shared/form/use-espera';
import { enviarArquivo } from '../api/solicitacoes';
import {
  validarArquivo,
  type GrupoInicial,
  type TipoMime,
} from '../model/pedido';

type Situacao =
  | { estado: 'enviando' }
  | {
      estado: 'enviado';
      referencia: string;
      tipoMime: TipoMime;
      tamanhoBytes: number;
    }
  | { estado: 'falhou' | 'recusado' | 'reenviar'; motivo: string };

export type LinhaArquivo = {
  id: number;
  arquivo: File;
  grupo: GrupoInicial;
} & Situacao;

export function useArquivosIniciais(
  chaveEnvio: string,
  aoEnviar: (grupo: GrupoInicial) => void,
) {
  const [anuncio, setAnuncio] = useState('');
  const request = useApiRequest();
  const [linhas, setLinhas] = useState<LinhaArquivo[]>([]);
  const envioAtual = useRef<AbortController>(null);
  const novoId = useRef(0);
  const [ocupado, setOcupado] = useState(false);
  const { seconds, iniciar } = useEspera();

  useEffect(() => () => envioAtual.current?.abort(), []);

  async function enviar(
    grupo: GrupoInicial,
    arquivo: File,
    idExistente?: number,
  ) {
    if (envioAtual.current || seconds) return;
    const id = idExistente ?? ++novoId.current;
    const atualizar = (situacao: Situacao) => {
      const linha: LinhaArquivo = { id, grupo, arquivo, ...situacao };
      setLinhas((atuais) =>
        atuais.some((item) => item.id === id)
          ? atuais.map((item) => (item.id === id ? linha : item))
          : [...atuais, linha],
      );
    };
    const quantidade = linhas.filter(
      (linha) =>
        linha.id !== id &&
        linha.grupo === grupo &&
        linha.estado !== 'recusado' &&
        linha.estado !== 'falhou',
    ).length;
    const motivo = validarArquivo(arquivo, quantidade);
    if (motivo) {
      atualizar({ estado: 'recusado', motivo });
      return;
    }

    const operacao = new AbortController();
    envioAtual.current = operacao;
    setOcupado(true);
    atualizar({ estado: 'enviando' });
    setAnuncio('Enviando ' + arquivo.name);
    try {
      const resultado = await enviarArquivo(
        request,
        {
          destino: 'INICIAL',
          chaveEnvio,
          categoria: grupo === 'identidade' ? 'IDENTIDADE' : 'RENDA',
          arquivo,
        },
        operacao.signal,
      );
      operacao.signal.throwIfAborted();
      atualizar({ estado: 'enviado', ...resultado });
      setAnuncio('Envio concluído para ' + arquivo.name + '.');
      aoEnviar(grupo);
    } catch (erro) {
      if (operacao.signal.aborted || isCancellation(erro)) return;
      setAnuncio('');
      if (erro instanceof ApiError && erro.status === 413) {
        atualizar({ estado: 'recusado', motivo: 'Acima de 5 MB' });
      } else if (erro instanceof ApiError && erro.status === 415) {
        atualizar({
          estado: 'recusado',
          motivo: 'Formato não aceito. Use PDF, JPG ou PNG.',
        });
      } else if (erro instanceof ApiError && erro.status === 422) {
        atualizar({
          estado: 'recusado',
          motivo:
            erro.codigo === 'CONTEUDO_INVALIDO'
              ? 'O conteúdo não corresponde ao tipo.'
              : (erro.erros.find((campo) => campo.campo === 'arquivo')
                  ?.mensagem ?? erro.message),
        });
      } else {
        const limite =
          erro instanceof ApiError && erro.reaction === 'upload-limit';
        if (limite) iniciar(erro.retryAfter ?? 0);
        atualizar({
          estado: 'falhou',
          motivo: limite
            ? 'Muitos envios. Aguarde antes de tentar de novo.'
            : 'Não foi possível enviar o arquivo.',
        });
      }
    } finally {
      envioAtual.current = null;
      if (!operacao.signal.aborted) setOcupado(false);
    }
  }

  return {
    linhas,
    anuncio,
    ocupado,
    espera: seconds,
    enviar,
    remover(id: number) {
      setLinhas((atuais) => atuais.filter((linha) => linha.id !== id));
    },
    marcarParaReenvio(ids: readonly number[], motivo: string) {
      setLinhas((atuais) =>
        atuais.map((linha) =>
          linha.estado === 'enviado' && ids.includes(linha.id)
            ? {
                id: linha.id,
                grupo: linha.grupo,
                arquivo: linha.arquivo,
                estado: 'reenviar',
                motivo,
              }
            : linha,
        ),
      );
    },
  };
}

export function arquivosEnviados(
  linhas: readonly LinhaArquivo[],
  grupo: GrupoInicial,
) {
  return linhas.filter(
    (linha): linha is Extract<LinhaArquivo, { estado: 'enviado' }> =>
      linha.grupo === grupo && linha.estado === 'enviado',
  );
}
