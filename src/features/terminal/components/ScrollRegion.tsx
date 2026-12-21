import type { HTMLAttributes, ReactNode } from "react";

/**
 * Contenedor con scroll local (tablas anchas): región con nombre que recibe el foco con Tab, así el teclado puede
 * desplazarla en cualquier navegador, no solo en los que enfocan solos los contenedores con scroll (TAREA-13).
 */
export function ScrollRegion({
  label,
  className = "table-scroll",
  children,
  ...rest
}: { label: string; className?: string; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return (
    // Una región con scroll tiene que ser enfocable para desplazarla con el teclado (axe: scrollable-region-focusable).
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <div {...rest} className={className} role="region" aria-label={label} tabIndex={0}>
      {children}
    </div>
  );
}
