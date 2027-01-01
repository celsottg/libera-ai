import { useLayoutEffect, useRef } from 'react';
import { Aviso } from '../../../shared/ui/Aviso';
import { Botao } from '../../../shared/ui/Botao';
import { EnvioArquivo } from '../../../shared/ui/EnvioArquivo';
import { Selecao } from '../../../shared/ui/Selecao';
import {
  formatarTamanho,
  nomeFormato,
  type GrupoInicial,
} from '../model/pedido';
import {
  arquivosEnviados,
  type useArquivosIniciais,
} from './use-arquivos-iniciais';

const grupos = {
  identidade: {
    titulo: 'Documento de identidade',
    texto: 'RG ou CNH, frente e verso.',
    tipos: [
      { value: 'RG', label: 'RG' },
      { value: 'CNH', label: 'CNH' },
    ],
  },
  renda: {
    titulo: 'Comprovante de renda',
    texto: 'Holerite ou extrato bancário.',
    tipos: [
      { value: 'HOLERITE', label: 'Holerite' },
      { value: 'EXTRATO_BANCARIO', label: 'Extrato bancário' },
    ],
  },
};

type Props = {
  arquivos: ReturnType<typeof useArquivosIniciais>;
  tipos: Record<GrupoInicial, string>;
  tentativa: number;
  erros: Record<string, string>;
  alerta: string | undefined;
  mudarTipo: (grupo: GrupoInicial, valor: string) => void;
};
const extensoes = '.pdf,.jpg,.jpeg,.png';

export function DocumentosIniciais({
  arquivos,
  tipos,
  tentativa,
  erros,
  alerta,
  mudarTipo,
}: Props) {
  const controles = useRef<Record<string, HTMLElement | null>>({});
  const retornoFoco = useRef<GrupoInicial | undefined>(undefined);
  const tentativaAnterior = useRef(tentativa);

  useLayoutEffect(() => {
    if (tentativaAnterior.current === tentativa) return;
    tentativaAnterior.current = tentativa;
    const primeiro = Object.keys(erros)[0];
    if (!primeiro) return;
    const controle = controles.current[primeiro];
    if (controle instanceof HTMLButtonElement && controle.disabled)
      controles.current[primeiro.replace(/\.[^.]+$/, '.titulo')]?.focus();
    else controle?.focus();
  }, [erros, tentativa]);

  useLayoutEffect(() => {
    const grupo = retornoFoco.current;
    if (!grupo || arquivos.ocupado) return;
    retornoFoco.current = undefined;
    const ativo = document.activeElement;
    if (ativo === document.body || ativo?.tagName === 'MAIN')
      controles.current[
        grupo + (arquivos.espera ? '.titulo' : '.referencias')
      ]?.focus();
  }, [arquivos.ocupado, arquivos.linhas, arquivos.espera]);

  function enviar(grupo: GrupoInicial, arquivo: File, id?: number) {
    retornoFoco.current = grupo;
    void arquivos.enviar(grupo, arquivo, id);
  }

  return (
    <>
      <p className="sr-only" role="status">
        {arquivos.anuncio}
      </p>
      <p className="texto-suave">
        PDF, JPG ou PNG, com até 5 MB cada. Até 3 arquivos por documento.
      </p>
      {alerta && <Aviso variant="warning">{alerta}</Aviso>}
      {arquivos.espera > 0 && (
        <p role="status">
          Aguarde {arquivos.espera} s antes de enviar outro arquivo.
        </p>
      )}
      {(['identidade', 'renda'] as const).map((grupo) => {
        const dados = grupos[grupo];
        return (
          <section
            key={grupo}
            className="cartao"
            aria-labelledby={grupo + '-titulo'}
          >
            <div>
              <h3
                id={grupo + '-titulo'}
                tabIndex={-1}
                ref={(elemento) => {
                  controles.current[grupo + '.titulo'] = elemento;
                }}
              >
                {dados.titulo}
              </h3>
              <p className="texto-suave">{dados.texto}</p>
            </div>
            <Selecao
              ref={(elemento) => {
                controles.current[grupo + '.tipo'] = elemento;
              }}
              label="Tipo de documento"
              opcaoInicial="Selecione"
              opcoes={dados.tipos}
              value={tipos[grupo]}
              disabled={arquivos.ocupado}
              erro={erros[grupo + '.tipo']}
              onChange={(evento) => mudarTipo(grupo, evento.target.value)}
            />
            {arquivos.linhas
              .filter((linha) => linha.grupo === grupo)
              .map((linha) => (
                <div key={linha.id} className="linha-arquivo">
                  <div>
                    <strong>{linha.arquivo.name}</strong>
                    {linha.estado === 'enviado' && (
                      <small>
                        {nomeFormato[linha.tipoMime]} ·{' '}
                        {formatarTamanho(linha.tamanhoBytes)} · enviado
                      </small>
                    )}
                    {linha.estado === 'enviando' && <small>Enviando…</small>}
                    {'motivo' in linha && (
                      <small className="texto-falha" role="alert">
                        {linha.motivo}
                      </small>
                    )}
                  </div>
                  <div className="acoes-arquivo">
                    {linha.estado === 'recusado' && (
                      <EnvioArquivo
                        rotulo="Trocar arquivo"
                        variante="text"
                        accept={extensoes}
                        desabilitado={arquivos.ocupado || arquivos.espera > 0}
                        selecionar={(arquivo) =>
                          enviar(grupo, arquivo, linha.id)
                        }
                      />
                    )}
                    {(linha.estado === 'falhou' ||
                      linha.estado === 'reenviar') && (
                      <Botao
                        variant="text"
                        disabled={arquivos.ocupado || arquivos.espera > 0}
                        onClick={() => enviar(grupo, linha.arquivo, linha.id)}
                      >
                        {linha.estado === 'reenviar'
                          ? 'Reenviar'
                          : 'Tentar de novo'}
                      </Botao>
                    )}
                    <Botao
                      variant="text"
                      aria-label={`Remover ${linha.arquivo.name}`}
                      disabled={arquivos.ocupado}
                      onClick={() => {
                        retornoFoco.current = grupo;
                        arquivos.remover(linha.id);
                      }}
                    >
                      Remover
                    </Botao>
                  </div>
                </div>
              ))}
            {erros[grupo + '.referencias'] && (
              <p className="texto-falha" role="alert">
                {erros[grupo + '.referencias']}
              </p>
            )}
            <EnvioArquivo
              botaoRef={(elemento) => {
                controles.current[grupo + '.referencias'] = elemento;
              }}
              rotulo="Adicionar arquivo"
              accept={extensoes}
              desabilitado={arquivos.ocupado || arquivos.espera > 0}
              selecionar={(arquivo) => enviar(grupo, arquivo)}
            />
          </section>
        );
      })}
    </>
  );
}

export function validarDocumentos(
  arquivos: ReturnType<typeof useArquivosIniciais>,
  tipos: Props['tipos'],
) {
  const erros: Record<string, string> = {};
  for (const grupo of ['identidade', 'renda'] as const) {
    if (!grupos[grupo].tipos.some((tipo) => tipo.value === tipos[grupo]))
      erros[grupo + '.tipo'] = 'Selecione o tipo de documento.';
    if (
      arquivos.linhas.some(
        (linha) =>
          linha.grupo === grupo &&
          (linha.estado === 'reenviar' || linha.estado === 'falhou'),
      )
    )
      erros[grupo + '.referencias'] =
        'Resolva os arquivos com erro para continuar.';
    else if (!arquivosEnviados(arquivos.linhas, grupo).length)
      erros[grupo + '.referencias'] = 'Envie pelo menos um arquivo.';
  }
  return erros;
}
