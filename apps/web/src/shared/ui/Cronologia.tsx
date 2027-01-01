type Marco = { titulo: string; dataHora: string; mensagem?: string | null };
export function Cronologia({ marcos }: { marcos: readonly Marco[] }) {
  return (
    <ol className="cronologia" role="list">
      {marcos.map(({ titulo, dataHora, mensagem }, i) => (
        <li key={i} aria-current={i === marcos.length - 1 ? 'step' : undefined}>
          <div>
            <strong>{titulo}</strong>
            <small>{dataHora}</small>
            {mensagem && <p>{mensagem}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}
