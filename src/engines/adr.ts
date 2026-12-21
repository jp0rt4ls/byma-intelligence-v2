/**
 * ADR y CCL implícito (TAREA-07). Puro.
 *
 * CCL implícito = precio local (ARS) × ratio ÷ precio del ADR (USD), con los dos precios del mismo instante.
 * El desvío se mide contra el promedio de los CCL implícitos disponibles. La lectura es descriptiva:
 * dice si la acción local está por encima o por debajo de ese promedio, nunca si conviene operar.
 */

/** Umbral de la lectura, en %. Un desvío de exactamente ±0,3 % cuenta como "en línea". */
export const ADR_THRESHOLD_PCT = 0.3;

export type AdrReading = "above" | "below" | "inline";

export function impliedCcl(
  localPrice: number | null | undefined,
  ratio: number | null | undefined,
  adrPrice: number | null | undefined,
): number | null {
  if (localPrice == null || ratio == null || adrPrice == null) return null;
  if (!(localPrice > 0) || !(ratio > 0) || !(adrPrice > 0)) return null;
  return (localPrice * ratio) / adrPrice;
}

/** Promedio de los implícitos disponibles y desvío de cada uno contra él, en %. Los null se mantienen null. */
export function adrDeviations(implied: readonly (number | null)[]): {
  average: number | null;
  deviationsPct: (number | null)[];
} {
  const values = implied.filter((v): v is number => v !== null && Number.isFinite(v));
  if (values.length === 0) return { average: null, deviationsPct: implied.map(() => null) };
  const average = values.reduce((a, b) => a + b, 0) / values.length;
  return { average, deviationsPct: implied.map((v) => (v === null ? null : (v / average - 1) * 100)) };
}

export function adrReading(deviationPct: number | null, thresholdPct = ADR_THRESHOLD_PCT): AdrReading | null {
  if (deviationPct === null || !Number.isFinite(deviationPct)) return null;
  if (deviationPct > thresholdPct) return "above";
  if (deviationPct < -thresholdPct) return "below";
  return "inline";
}

export const ADR_READING_LABELS: Readonly<Record<AdrReading, string>> = {
  above: "Local por encima del promedio",
  below: "Local por debajo del promedio",
  inline: "En línea",
};
