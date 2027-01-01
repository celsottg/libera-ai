import { useRef, type Ref } from 'react';
import { Botao } from './Botao';

type Props = {
  rotulo: string;
  selecionar: (arquivo: File) => void;
  accept?: string;
  botaoRef?: Ref<HTMLButtonElement>;
  desabilitado?: boolean;
  variante?: 'secondary' | 'text';
};

export function EnvioArquivo({
  rotulo,
  selecionar,
  accept,
  botaoRef,
  desabilitado,
  variante = 'secondary',
}: Props) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        aria-label={rotulo}
        disabled={desabilitado}
        accept={accept}
        onChange={(event) => {
          const arquivo = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (arquivo) selecionar(arquivo);
        }}
      />
      <Botao
        ref={botaoRef}
        variant={variante}
        disabled={desabilitado}
        onClick={() => input.current?.click()}
      >
        {rotulo}
      </Botao>
    </>
  );
}
