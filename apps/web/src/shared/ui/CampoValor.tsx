import type { ComponentProps } from 'react';
import { formatarCentavos, lerCentavos } from '../lib/centavos';
import { CampoTexto } from './CampoTexto';

type Props = Omit<
  ComponentProps<typeof CampoTexto>,
  'type' | 'inputMode' | 'onChange' | 'value' | 'defaultValue'
> & {
  value: string;
  onValueChange: (value: string) => void;
};

export function CampoValor({ value, onValueChange, onBlur, ...props }: Props) {
  return (
    <CampoTexto
      {...props}
      type="text"
      inputMode="decimal"
      value={value}
      onChange={(event) => onValueChange(event.currentTarget.value)}
      onBlur={(event) => {
        const centavos = lerCentavos(event.currentTarget.value);
        if (centavos !== undefined) {
          const formatado = formatarCentavos(centavos);
          if (formatado !== value) onValueChange(formatado);
        }
        onBlur?.(event);
      }}
    />
  );
}
