import type { ComponentPropsWithRef } from 'react';
import { Campo, type CampoProps } from './Campo';

type Props = Omit<ComponentPropsWithRef<'textarea'>, 'children'> & CampoProps;

export function AreaTexto({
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
      {(control) => <textarea {...props} {...control} />}
    </Campo>
  );
}
