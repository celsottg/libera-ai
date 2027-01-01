export function Selo({
  rotulo,
  variante,
}: {
  rotulo: string;
  variante: string;
}) {
  return (
    <span className="selo" data-variante={variante}>
      {rotulo}
    </span>
  );
}
