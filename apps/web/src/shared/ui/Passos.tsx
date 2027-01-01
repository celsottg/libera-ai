type Props = { label: string; etapas: readonly string[]; atual: number };

export function Passos({ label, etapas, atual }: Props) {
  return (
    <ol className="passos" role="list" aria-label={label}>
      {etapas.map((etapa, index) => (
        <li
          key={etapa}
          aria-current={index + 1 === atual ? 'step' : undefined}
          data-concluido={index + 1 < atual || undefined}
        >
          {index + 1}. {etapa}
        </li>
      ))}
    </ol>
  );
}
