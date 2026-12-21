/**
 * Series de referencia del proveedor DEMO (TAREA-07): dólares y riesgo país, más la diferencia
 * de precio de cada ADR contra su paridad. Todo sintético y determinista.
 *
 * Cada proceso tiene su propio flujo (subsemilla `${seed}|ref|${nombre}|daily`), así que pedir una serie
 * no cambia los valores de otra, ni los de ningún instrumento. Un valor por día hábil, desde el día 0.
 *
 * - Oficial: paseo geométrico sin deriva desde 1000, con volatilidad diaria de 0,4 %.
 * - MEP: oficial · e^(brecha), con una brecha AR(1) que vuelve al 5 %.
 * - CCL: oficial · e^(brecha MEP + diferencial), con un diferencial AR(1) que vuelve al 1 %:
 *   así el CCL queda cerca del MEP.
 * - Informal: oficial · e^(brecha), con una brecha AR(1) propia que vuelve al 4 %.
 * - Riesgo país: AR(1) en logaritmo alrededor de 800 pb, con piso de 100 pb y valores enteros.
 * - Diferencia de un ADR: AR(1) alrededor de 0, con desvío estacionario cercano al 0,4 %.
 */
import type { ReferenceSeriesId } from "../../domain/contracts.ts";
import { round2 } from "./generator.ts";
import { streamFor } from "./prng.ts";
import type { Rng } from "./prng.ts";

/** Proceso AR(1): x = media + persistencia · (x anterior − media) + desvío · z. Empieza en la media. */
class Ar1 {
  private readonly rng: Rng;
  private readonly mean: number;
  private readonly persistence: number;
  private readonly sd: number;
  private readonly values: number[] = [];

  constructor(stream: string, mean: number, persistence: number, sd: number) {
    this.rng = streamFor(stream);
    this.mean = mean;
    this.persistence = persistence;
    this.sd = sd;
  }

  at(day: number): number {
    while (this.values.length <= day) {
      const previous = this.values.at(-1) ?? this.mean;
      this.values.push(this.mean + this.persistence * (previous - this.mean) + this.sd * this.rng.gaussian());
    }
    return this.values[day] ?? this.mean;
  }
}

/** Paseo geométrico sin deriva: log x = log x anterior + desvío · z. */
class GeometricWalk {
  private readonly rng: Rng;
  private readonly base: number;
  private readonly sd: number;
  private readonly values: number[] = [];

  constructor(stream: string, base: number, sd: number) {
    this.rng = streamFor(stream);
    this.base = base;
    this.sd = sd;
  }

  at(day: number): number {
    while (this.values.length <= day) {
      const previous = this.values.at(-1) ?? this.base;
      this.values.push(previous * Math.exp(this.sd * this.rng.gaussian()));
    }
    return this.values[day] ?? this.base;
  }
}

export const REFERENCE_SERIES: readonly {
  seriesId: ReferenceSeriesId;
  name: string;
  unit: "ARS_per_USD" | "bps";
}[] = [
  { seriesId: "fx_official", name: "Dólar oficial (sintético)", unit: "ARS_per_USD" },
  { seriesId: "fx_mep", name: "Dólar MEP (sintético)", unit: "ARS_per_USD" },
  { seriesId: "fx_ccl", name: "Dólar CCL (sintético)", unit: "ARS_per_USD" },
  { seriesId: "fx_informal", name: "Dólar informal (sintético)", unit: "ARS_per_USD" },
  { seriesId: "country_risk", name: "Riesgo país (sintético)", unit: "bps" },
];

export function isReferenceSeriesId(value: unknown): value is ReferenceSeriesId {
  return typeof value === "string" && REFERENCE_SERIES.some((s) => s.seriesId === value);
}

const COUNTRY_RISK_FLOOR = 100;

export class ReferenceSeries {
  private readonly official: GeometricWalk;
  private readonly mepGap: Ar1;
  private readonly cclSpread: Ar1;
  private readonly informalGap: Ar1;
  private readonly riskLog: Ar1;

  constructor(seed: number) {
    const stream = (name: string): string => `${String(seed)}|ref|${name}|daily`;
    this.official = new GeometricWalk(stream("fx_official"), 1000, 0.004);
    this.mepGap = new Ar1(stream("fx_mep"), 0.05, 0.98, 0.004);
    this.cclSpread = new Ar1(stream("fx_ccl"), 0.01, 0.95, 0.002);
    this.informalGap = new Ar1(stream("fx_informal"), 0.04, 0.98, 0.005);
    this.riskLog = new Ar1(stream("country_risk"), Math.log(800), 0.995, 0.02);
  }

  /** Valor publicado (redondeado) de la serie en el día hábil `day` (≥ 0). */
  value(seriesId: ReferenceSeriesId, day: number): number {
    const official = this.official.at(day);
    switch (seriesId) {
      case "fx_official":
        return round2(official);
      case "fx_mep":
        return round2(official * Math.exp(this.mepGap.at(day)));
      case "fx_ccl":
        return round2(official * Math.exp(this.mepGap.at(day) + this.cclSpread.at(day)));
      case "fx_informal":
        return round2(official * Math.exp(this.informalGap.at(day)));
      case "country_risk":
        return Math.max(COUNTRY_RISK_FLOOR, Math.round(Math.exp(this.riskLog.at(day))));
    }
  }
}

/** Diferencia (en logaritmo) del precio de un ADR contra su paridad con la acción local y el CCL. */
export class AdrBasis {
  private readonly process: Ar1;

  constructor(seed: number, instrumentId: string) {
    this.process = new Ar1(`${String(seed)}|${instrumentId}|basis`, 0, 0.7, 0.003);
  }

  at(day: number): number {
    return this.process.at(day);
  }
}
