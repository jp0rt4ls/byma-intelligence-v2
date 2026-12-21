// Utilidades compartidas por las pruebas del adaptador DEMO.
// No es un archivo de pruebas: `npm test` solo corre los *.test.ts.
import assert from "node:assert/strict";
import { createDemoProvider, demoInstrumentKeys } from "../../../src/adapters/demo/index.ts";
import type {
  Bar,
  DataProvenance,
  InstrumentKey,
  MarketDataProvider,
  Resolution,
} from "../../../src/domain/contracts.ts";

/** "Ahora" fijo de las pruebas: martes 2026-10-20, 18:30 UTC (15:30 en Buenos Aires). Nunca el reloj del sistema. */
export const AS_OF = "2026-10-20T18:30:00.000Z";
export const SEED = 42;

export const ISO_UTC_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export const provider = (seed: number = SEED, asOfUtc: string = AS_OF): MarketDataProvider =>
  createDemoProvider({ seed, asOfUtc });

/** Devuelve arr[i] o falla la prueba si no existe. */
export const at = <T>(arr: readonly T[], i: number): T => {
  const value = arr[i];
  assert.ok(value !== undefined, `falta el elemento ${String(i)} (longitud ${String(arr.length)})`);
  return value;
};

export const last = <T>(arr: readonly T[]): T => at(arr, arr.length - 1);

export const allKeys = (): InstrumentKey[] => demoInstrumentKeys();

/** Clave de un instrumento de la clase pedida. */
export const keyOfClass = async (p: MarketDataProvider, assetClass: "equity" | "index"): Promise<InstrumentKey> => {
  const metas = await p.listInstruments({ assetClass });
  const meta = at(metas, 0);
  const key = demoInstrumentKeys().find((k) => k.instrumentId === meta.instrumentId);
  assert.ok(key, `sin clave para ${meta.instrumentId}`);
  return key;
};

export const ms = (iso: string): number => {
  assert.match(iso, ISO_UTC_MS);
  return Date.parse(iso);
};

export const iso = (t: number): string => new Date(t).toISOString();

/** Fin de una barra según su resolución (1W cubre de lunes a viernes). */
export const barEndMs = (resolution: Resolution, startUtc: string): number => {
  const start = ms(startUtc);
  switch (resolution) {
    case "1m":
      return start + MINUTE_MS;
    case "5m":
      return start + 5 * MINUTE_MS;
    case "1D":
      return start + 6 * HOUR_MS;
    case "1W":
      return start + 4 * DAY_MS + 6 * HOUR_MS;
  }
};

export const hasTwoDecimals = (x: number): boolean => Number.isFinite(x) && Number(x.toFixed(2)) === x;

export const expectedProvenance = (seed: number = SEED, asOfUtc: string = AS_OF): DataProvenance => ({
  mode: "DEMO",
  synthetic: true,
  provider: "jmg-demo",
  eventAtUtc: asOfUtc,
  receivedAtUtc: asOfUtc,
  publishedAtUtc: asOfUtc,
  delay: { kind: "none" },
  quality: "ok",
  datasetVersion: `1.1.0+seed.${String(seed)}`,
});

export const assertProvenance = (p: DataProvenance, seed: number = SEED, asOfUtc: string = AS_OF): void => {
  assert.deepEqual(p, expectedProvenance(seed, asOfUtc));
  assert.ok(!("licenseId" in p), "la procedencia DEMO no debe tener licenseId");
};

/** Agregación de barras de 1m según el README: primer o, máximo h, mínimo l, último c, suma de v. */
export const aggregate = (bars: readonly Bar[]): { o: number; h: number; l: number; c: number; v: number } => {
  assert.ok(bars.length > 0, "no se puede agregar una lista vacía");
  return {
    o: at(bars, 0).o,
    h: Math.max(...bars.map((b) => b.h)),
    l: Math.min(...bars.map((b) => b.l)),
    c: last(bars).c,
    v: bars.reduce((sum, b) => sum + b.v, 0),
  };
};

/**
 * Los métodos asíncronos no lanzan: devuelven una promesa rechazada con RangeError (README).
 * Una excepción síncrona hace fallar la prueba.
 */
export const assertRejectsRange = async (fn: () => Promise<unknown>, message?: string): Promise<void> => {
  let promise: Promise<unknown>;
  try {
    promise = fn();
  } catch (error) {
    assert.fail(`lanzó de forma síncrona en vez de rechazar la promesa: ${String(error)}`);
  }
  await assert.rejects(promise, RangeError, message);
};
