/**
 * Estadísticas del riesgo país sobre sus cierres diarios (TAREA-07). Puro.
 * Cada valor sale con su fecha: la interfaz muestra la fecha real de cada dato.
 */

export interface DatedPoint {
  dateLocal: string;
  value: number;
}

export interface CountryRiskStats {
  last: DatedPoint | null;
  previous: DatedPoint | null;
  /** last − previous, en puntos básicos. null si falta alguno. */
  changeBps: number | null;
  /** El cierre `window` ruedas antes del último. null si la serie es más corta. */
  windowAgo: DatedPoint | null;
  /** Mínimo y máximo de las últimas `window` + 1 ruedas (incluye el último). El primero, si se repite. */
  min: DatedPoint | null;
  max: DatedPoint | null;
}

export function countryRiskStats(points: readonly DatedPoint[], window = 252): CountryRiskStats {
  const n = points.length;
  const last = points[n - 1] ?? null;
  const previous = points[n - 2] ?? null;
  const recent = points.slice(Math.max(0, n - window - 1));
  let min: DatedPoint | null = null;
  let max: DatedPoint | null = null;
  for (const p of recent) {
    if (min === null || p.value < min.value) min = p;
    if (max === null || p.value > max.value) max = p;
  }
  return {
    last,
    previous,
    changeBps: last !== null && previous !== null ? last.value - previous.value : null,
    windowAgo: n > window ? (points[n - 1 - window] ?? null) : null,
    min,
    max,
  };
}
