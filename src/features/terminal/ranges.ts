/** Qué pide y cómo se rotula cada rango del gráfico. Puro. */
import type { Resolution } from "../../domain/contracts.ts";
import type { RangeId } from "./types.ts";

export interface RangeSpec {
  resolution: Resolution;
  /**
   * Máximo de puntos que se muestran. En 1D y 1S es el máximo de barras de 5m de 1 y 5 ruedas;
   * con la rueda en curso hay menos.
   */
  points: number;
  indicatorsAvailable: boolean;
  label: string;
}

const BARS_5M_PER_DAY = 72;

const SPECS: Readonly<Record<RangeId, RangeSpec>> = {
  "1D": { resolution: "5m", points: BARS_5M_PER_DAY, indicatorsAvailable: false, label: "hoy" },
  "1S": { resolution: "5m", points: 5 * BARS_5M_PER_DAY, indicatorsAvailable: false, label: "en la semana" },
  "1M": { resolution: "1D", points: 21, indicatorsAvailable: true, label: "en el mes" },
  "3M": { resolution: "1D", points: 63, indicatorsAvailable: true, label: "en 3 meses" },
  "1A": { resolution: "1D", points: 252, indicatorsAvailable: true, label: "en el año" },
  "5A": { resolution: "1W", points: 260, indicatorsAvailable: true, label: "en 5 años" },
};

export const RANGE_IDS: readonly RangeId[] = ["1D", "1S", "1M", "3M", "1A", "5A"];

/** Ruedas que abarca un rango intradiario (1D: 1; 1S: 5). */
export function intradayDays(range: RangeId): number {
  return range === "1S" ? 5 : 1;
}

export function rangeSpec(range: RangeId): RangeSpec {
  return SPECS[range];
}
