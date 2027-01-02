import { useLayoutEffect, useRef, useState } from 'react';
import { ApiError, isCancellation } from '../../../shared/api/error';
import { useApiRequest } from '../../../shared/api/use-api';
import { formatarCentavos } from '../../../shared/lib/centavos';
import { formatarCpf } from '../../../shared/lib/cpf';
import { useContextoSessao } from '../../../shared/sessao/sessao-context';
import { CampoProtegido } from '../../../shared/ui/CampoProtegido';
import { FalhaApi } from '../../../shared/ui/FalhaApi';
import { revelarCampo } from '../api/solicitacoes';
import type { Campo, DetalhePedido } from '../model/respostas';

export function DadosProtegidos({
  pedido,
  reler,
}: {
  pedido: DetalhePedido;
  reler: () => void;
}) {
  const request = useApiRequest();
  const { actionsBlocked } = useContextoSessao();
  const [revelado, setRevelado] = useState<{ campo: Campo; valor: string }>();
  const [ocupado, setOcupado] = useState<Campo>();
  const [falha, setFalha] = useState<unknown>();
  const chamada = useRef<AbortController>(null);
  useLayoutEffect(() => () => chamada.current?.abort(), []);

  async function alternar(campo: Campo) {
    if (chamada.current || actionsBlocked) return;
    setFalha(undefined);
    setRevelado(undefined);
    if (revelado?.campo === campo) return;
    const operacao = new AbortController();
    chamada.current = operacao;
    setOcupado(campo);
    try {
      const resposta = await revelarCampo(
        request,
        pedido.id,
        campo,
        operacao.signal,
      );
      operacao.signal.throwIfAborted();
      setRevelado({
        campo,
        valor:
          resposta.campo === 'CPF'
            ? formatarCpf(resposta.cpf)
            : formatarCentavos(resposta.valorCentavos),
      });
    } catch (erro) {
      if (operacao.signal.aborted || isCancellation(erro)) return;
      if (
        erro instanceof ApiError &&
        erro.status === 409 &&
        erro.codigo === 'SEM_RENDA_COMPROVADA'
      )
        reler();
      else setFalha(erro);
    } finally {
      chamada.current = null;
      if (!operacao.signal.aborted) setOcupado(undefined);
    }
  }

  const campos = [
    { chave: 'CPF', rotulo: 'CPF', mascara: pedido.cpfMascarado },
    {
      chave: 'RENDA_DECLARADA',
      rotulo: 'Renda declarada',
      mascara: pedido.rendaDeclaradaMascarada,
    },
    {
      chave: 'RENDA_COMPROVADA',
      rotulo: 'Renda comprovada',
      mascara: pedido.rendaComprovadaMascarada,
    },
  ] as const;
  return (
    <section className="cartao">
      <h2>
        {pedido.visao === 'RESPONSAVEL' ? 'Dados do cliente' : 'Seus dados'}
      </h2>
      <dl className="grupo-pedido">
        {pedido.visao === 'RESPONSAVEL' && (
          <div className="campo-protegido">
            <dt>Nome</dt>
            <dd>{pedido.nomeCliente}</dd>
          </div>
        )}
        {campos.map(
          ({ chave, rotulo, mascara }) =>
            mascara && (
              <CampoProtegido
                key={chave}
                rotulo={rotulo}
                mascara={mascara}
                valor={revelado?.campo === chave ? revelado.valor : undefined}
                ocupado={ocupado === chave}
                desabilitado={ocupado !== undefined || actionsBlocked}
                alternar={() => void alternar(chave)}
              />
            ),
        )}
        {pedido.visao === 'RESPONSAVEL' && !pedido.rendaComprovadaMascarada && (
          <div className="campo-protegido">
            <dt>Renda comprovada</dt>
            <dd>Ainda não conferida</dd>
          </div>
        )}
      </dl>
      <FalhaApi erro={falha} />
    </section>
  );
}
