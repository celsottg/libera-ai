import { useId } from 'react';
import { Botao } from './Botao';

type Props = {
  rotulo: string;
  mascara: string;
  valor?: string;
  ocupado?: boolean;
  desabilitado?: boolean;
  alternar: () => void;
};

export function CampoProtegido({
  rotulo,
  mascara,
  valor,
  ocupado,
  desabilitado,
  alternar,
}: Props) {
  const id = useId();
  const revelado = valor !== undefined;
  const acao = revelado ? 'Ocultar' : 'Mostrar';
  return (
    <div className="campo-protegido">
      <dt>{rotulo}</dt>
      <dd id={id}>{valor ?? mascara}</dd>
      <dd className="campo-protegido-acao">
        <Botao
          variant="secondary"
          busy={ocupado}
          busyLabel="Abrindo…"
          disabled={desabilitado}
          aria-label={acao + ' ' + rotulo}
          aria-controls={id}
          onClick={alternar}
        >
          {acao}
        </Botao>
      </dd>
    </div>
  );
}
