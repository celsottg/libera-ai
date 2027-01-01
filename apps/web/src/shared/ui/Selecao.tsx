import type { ComponentPropsWithRef } from 'react';
import { Campo, type CampoProps } from './Campo';

type Props = Omit<ComponentPropsWithRef<'select'>, 'children' | 'multiple'> &
  CampoProps & {
    opcaoInicial?: string;
    opcoes: readonly { value: string; label: string }[];
  };

export function Selecao({
  label,
  ajuda,
  erro,
  opcoes,
  defaultValue = '',
  opcaoInicial = 'Selecione uma opção',
  id,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
  ...props
}: Props) {
  return (
    <Campo
      label={label}
      ajuda={ajuda}
      erro={erro}
      id={id}
      aria-describedby={describedBy}
      aria-invalid={invalid}
    >
      {(control) => (
        <select
          {...props}
          {...control}
          defaultValue={props.value === undefined ? defaultValue : undefined}
        >
          <option value="" disabled>
            {opcaoInicial}
          </option>
          {opcoes.map(({ value, label: texto }) => (
            <option key={value} value={value}>
              {texto}
            </option>
          ))}
        </select>
      )}
    </Campo>
  );
}
