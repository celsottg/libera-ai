import type { ComponentPropsWithRef } from 'react';
import { Campo, type CampoProps } from './Campo';

type Props = Omit<ComponentPropsWithRef<'input'>, 'children'> & CampoProps;

export function CampoTexto({
  label,
  ajuda,
  erro,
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
      {(control) => <input {...props} {...control} />}
    </Campo>
  );
}
