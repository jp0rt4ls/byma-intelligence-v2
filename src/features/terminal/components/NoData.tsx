/**
 * Valor ausente: se dice "Sin datos", nunca 0 ni un guion solo. Las pruebas lo buscan por `data-empty`, salvo en la
 * copia decorativa de la cinta (`copy`), que no lleva marcas de prueba.
 */
export function NoData({ copy = false }: { copy?: boolean }) {
  return (
    <span data-empty={copy ? undefined : true} className="no-data">
      Sin datos
    </span>
  );
}

/** Fecha real del dato mostrado. Las pruebas la buscan por `data-fecha`, salvo en la copia de la cinta (`copy`). */
export function DateLabel({ children, copy = false }: { children: string; copy?: boolean }) {
  return (
    <span data-fecha={copy ? undefined : true} className="date-label">
      {children}
    </span>
  );
}
