/**
 * Identidad de una clave de instrumento (B1: "AL30, AL30D y AL30C no colisionan"). Un mismo `instrumentId` puede
 * cotizar en varias líneas (pesos, dólar MEP, dólar CCL), cada una con su símbolo, moneda y plaza: la identidad es la
 * clave completa, nunca el `instrumentId` solo.
 */
import type { InstrumentKey } from "./contracts.ts";

/** Todos los campos de `InstrumentKey`, en un orden fijo. */
export const INSTRUMENT_KEY_FIELDS = [
  "instrumentId",
  "symbol",
  "market",
  "tradingCurrency",
  "fxVenue",
  "settlement",
] as const satisfies readonly (keyof InstrumentKey)[];

/** Texto canónico de la clave: igual para dos claves con los mismos valores, sin importar el orden de los campos. */
export function instrumentKeyId(key: InstrumentKey): string {
  return JSON.stringify(INSTRUMENT_KEY_FIELDS.map((field) => key[field] ?? null));
}

export function sameInstrumentKey(a: InstrumentKey, b: InstrumentKey): boolean {
  return instrumentKeyId(a) === instrumentKeyId(b);
}
