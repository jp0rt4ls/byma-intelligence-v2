// D-7 (B1, "AL30, AL30D y AL30C no colisionan"): un trío sintético con el mismo instrumentId en pesos, dólar MEP y
// dólar CCL. El catálogo DEMO no tiene un trío y no se toca: el trío vive solo en esta prueba.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { InstrumentKey } from "../../../src/domain/contracts.ts";
import { INSTRUMENT_KEY_FIELDS, instrumentKeyId, sameInstrumentKey } from "../../../src/domain/instrument-key.ts";
import { demoInstrumentKeys } from "../../../src/adapters/demo/index.ts";
import { currencyLabel } from "../../../src/features/terminal/labels.ts";
import { AS_OF, assertRejectsRange, provider } from "./helpers.ts";

const PESOS: InstrumentKey = {
  instrumentId: "demo-trio",
  symbol: "DEMOTRIO",
  market: "BYMA",
  tradingCurrency: "ARS",
  settlement: "24H",
};
const MEP: InstrumentKey = { ...PESOS, symbol: "DEMOTRIOD", tradingCurrency: "USD", fxVenue: "MEP" };
const CCL: InstrumentKey = { ...PESOS, symbol: "DEMOTRIOC", tradingCurrency: "USD", fxVenue: "CCL" };
const TRIO = [PESOS, MEP, CCL];

test("trío: mismo instrumentId, tres claves distintas", () => {
  assert.equal(new Set(TRIO.map((k) => k.instrumentId)).size, 1);
  assert.equal(new Set(TRIO.map(instrumentKeyId)).size, 3);
  for (const a of TRIO)
    for (const b of TRIO) assert.equal(sameInstrumentKey(a, b), a === b, `${a.symbol} y ${b.symbol}`);
});

test("trío: con el instrumentId solo colisionarían; con la clave completa, no", () => {
  assert.equal(new Map(TRIO.map((k) => [k.instrumentId, k])).size, 1);
  const byKey = new Map(TRIO.map((k) => [instrumentKeyId(k), k]));
  assert.equal(byKey.size, 3);
  for (const k of TRIO) assert.equal(byKey.get(instrumentKeyId(k)), k);
});

test("trío: MEP y CCL con el mismo símbolo tampoco colisionan", () => {
  // Solo cambia fxVenue: la moneda y el símbolo no alcanzan para distinguir MEP de CCL.
  const cclSameSymbol: InstrumentKey = { ...MEP, fxVenue: "CCL" };
  assert.ok(!sameInstrumentKey(MEP, cclSameSymbol));
  // Sin fxVenue no es lo mismo que con fxVenue "LOCAL".
  assert.ok(!sameInstrumentKey(PESOS, { ...PESOS, fxVenue: "LOCAL" }));
});

test("la identidad no depende del orden de los campos", () => {
  const reordered: InstrumentKey = {
    settlement: "24H",
    fxVenue: "CCL",
    tradingCurrency: "USD",
    market: "BYMA",
    symbol: "DEMOTRIOC",
    instrumentId: "demo-trio",
  };
  assert.equal(instrumentKeyId(reordered), instrumentKeyId(CCL));
});

test("INSTRUMENT_KEY_FIELDS cubre todos los campos de las claves del catálogo", () => {
  for (const key of [...demoInstrumentKeys(), ...TRIO])
    for (const field of Object.keys(key))
      assert.ok((INSTRUMENT_KEY_FIELDS as readonly string[]).includes(field), `falta ${field}`);
});

test("trío: cada línea muestra su moneda", () => {
  assert.deepEqual(
    TRIO.map((k) => currencyLabel(k, "sovereign_bond")),
    ["ARS", "USD MEP", "USD CCL"],
  );
});

test("el proveedor DEMO no confunde las líneas: con el instrumentId de una especie y otra moneda o plaza, rechaza", async () => {
  const p = provider();
  // El trío no está en el catálogo: ninguna de sus claves existe.
  for (const key of TRIO) await assertRejectsRange(() => p.getQuotes([key]), key.symbol);
  // Cada especie del catálogo, llevada a las otras dos líneas del patrón del trío, tampoco existe.
  for (const k of demoInstrumentKeys()) {
    const candidates: InstrumentKey[] = [
      {
        instrumentId: k.instrumentId,
        symbol: k.symbol,
        market: k.market,
        tradingCurrency: "ARS",
        settlement: k.settlement,
      },
      { ...k, tradingCurrency: "USD", fxVenue: "MEP" },
      { ...k, tradingCurrency: "USD", fxVenue: "CCL" },
    ];
    const lines = candidates.filter((line) => !sameInstrumentKey(line, k));
    assert.ok(lines.length >= 2, k.symbol);
    for (const line of lines) {
      await assertRejectsRange(() => p.getQuotes([line]), JSON.stringify(line));
      await assertRejectsRange(() => p.getBars(line, "1D", "2026-01-01T00:00:00.000Z", AS_OF), JSON.stringify(line));
    }
  }
});
