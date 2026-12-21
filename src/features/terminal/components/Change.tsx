import type { ReactNode } from "react";

export type SignTone = "up" | "down" | "neutral";

/** Tono según el signo: suba, baja o sin cambio. */
export function toneOf(value: number | null): SignTone {
  if (value === null || value === 0) return "neutral";
  return value > 0 ? "up" : "down";
}

/** Variación coloreada con flecha ▲/▼: el sentido no depende solo del color. */
export function Change({
  value,
  className,
  children,
}: {
  value: number | null;
  className?: string;
  children: ReactNode;
}) {
  const tone = toneOf(value);
  const arrow = tone === "up" ? "▲" : tone === "down" ? "▼" : "";
  return (
    <span className={className === undefined ? tone : `${className} ${tone}`}>
      {arrow === "" ? null : <span aria-hidden="true">{arrow} </span>}
      {children}
    </span>
  );
}
