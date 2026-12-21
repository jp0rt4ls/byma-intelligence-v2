import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEMO_DATASET_VERSION,
  DEMO_EPOCH_UTC,
  DEMO_MAX_AS_OF_UTC,
  DEMO_MAX_BARS,
  DEMO_PROVIDER_ID,
  createDemoProvider,
  demoInstrumentKeys,
} from "../../../src/adapters/demo/index.ts";
import type { InstrumentKey } from "../../../src/domain/contracts.ts";
import { AS_OF, at, assertRejectsRange, keyOfClass, provider } from "./helpers.ts";

test("constantes públicas", () => {
  assert.equal(DEMO_PROVIDER_ID, "jmg-demo");
  assert.equal(DEMO_DATASET_VERSION, "1.1.0");
  assert.equal(DEMO_EPOCH_UTC, "2000-01-03T00:00:00.000Z");
  assert.equal(DEMO_MAX_BARS, 50000);
  assert.equal(DEMO_MAX_AS_OF_UTC, "2100-01-01T00:00:00.000Z");
});

test("asOfUtc igual o posterior a DEMO_MAX_AS_OF_UTC lanza RangeError", () => {
  for (const asOfUtc of [
    DEMO_MAX_AS_OF_UTC,
    "2100-01-01T00:00:00Z",
    "2100-01-01T00:00:00.001Z",
    "9999-12-31T23:59:59Z",
  ]) {
    assert.throws(() => createDemoProvider({ seed: 1, asOfUtc }), RangeError, `asOfUtc ${asOfUtc}`);
  }
});

test("asOfUtc justo antes de DEMO_MAX_AS_OF_UTC es válida", () => {
  // Solo se construye el proveedor: no se piden datos pesados con él.
  const p = createDemoProvider({ seed: 1, asOfUtc: "2099-12-31T23:59:59.999Z" });
  assert.equal(p.mode, "DEMO");
  assert.equal(p.capabilities().realtime, false);
});

test("asOfUtc acepta una fracción de 1 a 3 dígitos y rechaza más", () => {
  for (const asOfUtc of ["2026-10-20T18:30:00.5Z", "2026-10-20T18:30:00.25Z", "2026-10-20T18:30:00.125Z"]) {
    assert.doesNotThrow(() => createDemoProvider({ seed: 1, asOfUtc }), asOfUtc);
  }
  for (const asOfUtc of ["2026-10-20T18:30:00.1234Z", "2026-10-20T18:30:00.Z", "2026-10-20T18:30Z"]) {
    assert.throws(() => createDemoProvider({ seed: 1, asOfUtc }), RangeError, asOfUtc);
  }
});

test("modo DEMO y capacidades sin tiempo real", () => {
  const p = provider();
  assert.equal(p.mode, "DEMO");
  assert.deepEqual(p.capabilities(), { resolutions: ["1m", "5m", "1D", "1W"], realtime: false });
});

test("seed válida en los extremos del rango", () => {
  assert.doesNotThrow(() => createDemoProvider({ seed: 0, asOfUtc: AS_OF }));
  assert.doesNotThrow(() => createDemoProvider({ seed: 4294967295, asOfUtc: AS_OF }));
});

test("seed inválida lanza RangeError", () => {
  for (const seed of [-1, 1.5, 4294967296, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.throws(() => createDemoProvider({ seed, asOfUtc: AS_OF }), RangeError, `seed ${String(seed)}`);
  }
});

test("asOfUtc acepta ISO UTC con Z, con y sin milisegundos", () => {
  assert.doesNotThrow(() => createDemoProvider({ seed: 1, asOfUtc: "2026-10-20T18:30:00Z" }));
  assert.doesNotThrow(() => createDemoProvider({ seed: 1, asOfUtc: "2026-10-20T18:30:00.000Z" }));
  assert.doesNotThrow(() => createDemoProvider({ seed: 1, asOfUtc: DEMO_EPOCH_UTC }));
});

test("asOfUtc inválida o anterior a la época lanza RangeError", () => {
  for (const asOfUtc of [
    "",
    "hola",
    "2026-10-20",
    "2026-10-20T18:30:00",
    "2026-10-20T18:30:00+00:00",
    "2026-10-20T18:30:00-03:00",
    "2026-13-01T00:00:00Z",
    "2026-02-30T00:00:00Z",
    "2026-10-20T25:00:00Z",
    "1999-12-31T23:59:59.999Z",
    "2000-01-02T23:59:59Z",
  ]) {
    assert.throws(() => createDemoProvider({ seed: 1, asOfUtc }), RangeError, `asOfUtc ${JSON.stringify(asOfUtc)}`);
  }
});

test("clave desconocida lanza RangeError en getBars y getQuotes", async () => {
  const p = provider();
  const good = at(demoInstrumentKeys(), 0);
  const variants: InstrumentKey[] = [
    { ...good, instrumentId: "demo-no-existe" },
    { ...good, symbol: `${good.symbol}X` },
    { ...good, market: good.market === "BYMA" ? "SENEBI" : "BYMA" },
    { ...good, tradingCurrency: good.tradingCurrency === "ARS" ? "USD" : "ARS" },
    { ...good, settlement: good.settlement === "CI" ? "24H" : "CI" },
    good.fxVenue === undefined
      ? { ...good, fxVenue: "MEP" }
      : { ...good, fxVenue: good.fxVenue === "MEP" ? "CCL" : "MEP" },
  ];
  // Sin campos de más ni de menos.
  const withExtra: InstrumentKey = Object.assign({}, good, { extra: "x" });
  variants.push(withExtra);
  for (const k of demoInstrumentKeys()) {
    if (k.fxVenue !== undefined) {
      variants.push({
        instrumentId: k.instrumentId,
        symbol: k.symbol,
        market: k.market,
        tradingCurrency: k.tradingCurrency,
        settlement: k.settlement,
      });
    }
  }
  for (const key of variants) {
    await assertRejectsRange(() => p.getBars(key, "1D", "2026-01-01T00:00:00.000Z", AS_OF), JSON.stringify(key));
    await assertRejectsRange(() => p.getQuotes([key]), JSON.stringify(key));
    await assertRejectsRange(() => p.getQuotes([good, key]), JSON.stringify(key));
  }
});

test("getBars: fromUtc > toUtc o fechas inválidas lanzan RangeError", async () => {
  const p = provider();
  const key = await keyOfClass(p, "equity");
  await assertRejectsRange(() => p.getBars(key, "1m", "2026-10-20T15:00:00.000Z", "2026-10-20T14:00:00.000Z"));
  await assertRejectsRange(() => p.getBars(key, "1D", "2026-10-20T00:00:00.000Z", "2026-10-19T23:59:59.999Z"));
  for (const bad of ["hola", "2026-10-20", "2026-10-20T14:00:00", "2026-02-30T00:00:00Z"]) {
    await assertRejectsRange(() => p.getBars(key, "1m", bad, AS_OF), `fromUtc ${bad}`);
    await assertRejectsRange(() => p.getBars(key, "1m", "2026-10-19T00:00:00.000Z", bad), `toUtc ${bad}`);
  }
});

test("getBars: superar DEMO_MAX_BARS lanza RangeError", async () => {
  const p = provider();
  const key = await keyOfClass(p, "equity");
  // Más de 26 años de barras de 1m: millones de barras.
  await assertRejectsRange(() => p.getBars(key, "1m", DEMO_EPOCH_UTC, AS_OF));
});

test("getSession: fecha inválida lanza RangeError", async () => {
  const p = provider();
  for (const bad of ["", "hola", "2026-10-20T00:00:00Z", "2026-13-01", "2026-02-30", "20261020", "2026-1-5"]) {
    await assertRejectsRange(() => p.getSession(bad), `dateLocal ${JSON.stringify(bad)}`);
  }
});
