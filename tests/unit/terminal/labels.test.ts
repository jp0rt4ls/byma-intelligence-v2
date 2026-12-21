/**
 * Rótulos de la TAREA-09 en el modelo de la terminal: funciones DEMO sin fuente real, aclaración del CCL implícito
 * e índice convertido a USD. Los textos son exactos: los fijó Juan en la TAREA.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoProvider, demoInstrumentKeys, type DemoProvider } from "../../../src/adapters/demo/index.ts";
import {
  ADR_COSTS_NOTE,
  DEMO_FUNCTION_LABEL,
  INDEX_USD_LABEL,
  buildTerminalModel,
} from "../../../src/features/terminal/build.ts";
import { TERMINAL_AS_OF_UTC, TERMINAL_SEED } from "../../../src/features/terminal/config.ts";
import { parseParams, type SearchParamsInput } from "../../../src/features/terminal/params.ts";
import type { TerminalModel } from "../../../src/features/terminal/types.ts";

const provider = createDemoProvider({ seed: TERMINAL_SEED, asOfUtc: TERMINAL_AS_OF_UTC });
const keys = demoInstrumentKeys().filter((k) => k.market === "BYMA");
const adrKeys = demoInstrumentKeys().filter((k) => k.market === "EXTERIOR");
const SYMBOLS = keys.map((k) => k.symbol);
const INDEX = "DEMOINDICE";

function load(search: SearchParamsInput = {}, p: DemoProvider = provider): Promise<TerminalModel> {
  return buildTerminalModel(p, keys, parseParams(search, SYMBOLS, INDEX), adrKeys);
}

test("textos exactos de la TAREA-09", () => {
  assert.equal(DEMO_FUNCTION_LABEL, "Función DEMO: sin fuente real autorizada");
  assert.equal(
    ADR_COSTS_NOTE,
    "El CCL implícito no contempla costos de operación ni spread y no representa una oportunidad de operación.",
  );
  assert.equal(INDEX_USD_LABEL, "Índice DEMO convertido a USD mediante CCL sintético");
});

test("función DEMO: solo el dólar informal y el riesgo país, en el panel, la cinta y la procedencia", async () => {
  const m = await load();
  for (const row of m.fx.rows) {
    assert.equal(row.demoFunctionLabel, row.seriesId === "fx_informal" ? DEMO_FUNCTION_LABEL : null, row.label);
  }
  assert.equal(m.countryRisk.quote.demoFunctionLabel, DEMO_FUNCTION_LABEL);
  for (const ref of m.references) {
    assert.equal(ref.demoFunctionLabel, ref.id === "country_risk" ? DEMO_FUNCTION_LABEL : null, ref.id);
  }
  assert.equal(m.provenance.demoFunctionsLabel, `Dólar informal y riesgo país. ${DEMO_FUNCTION_LABEL}.`);
});

test("función DEMO: el rótulo sigue sin cierres publicados", async () => {
  const early = createDemoProvider({ seed: TERMINAL_SEED, asOfUtc: "2000-01-03T18:30:00.000Z" });
  const m = await load({}, early);
  assert.equal(m.fx.rows.find((r) => r.seriesId === "fx_informal")?.demoFunctionLabel, DEMO_FUNCTION_LABEL);
  assert.equal(m.countryRisk.quote.demoFunctionLabel, DEMO_FUNCTION_LABEL);
  assert.equal(m.references.find((r) => r.id === "country_risk")?.demoFunctionLabel, DEMO_FUNCTION_LABEL);
});

test("ADR: la aclaración de costos y spread va siempre, aparte de la nota descriptiva", async () => {
  for (const moneda of ["ars", "usd"]) {
    const m = await load({ moneda });
    assert.equal(m.adrs.costsNote, ADR_COSTS_NOTE, moneda);
    assert.notEqual(m.adrs.note, ADR_COSTS_NOTE);
  }
});

test("índice convertido: en la cinta siempre; en el gráfico solo con el índice seleccionado y en USD", async () => {
  const cases: { search: SearchParamsInput; label: string | null }[] = [
    { search: { simbolo: INDEX, moneda: "usd" }, label: INDEX_USD_LABEL },
    { search: { simbolo: INDEX, moneda: "usd", rango: "1D" }, label: INDEX_USD_LABEL },
    { search: { simbolo: INDEX, moneda: "usd", rango: "5A" }, label: INDEX_USD_LABEL },
    { search: { simbolo: INDEX, moneda: "ars" }, label: null },
    { search: { simbolo: INDEX }, label: null },
    { search: { simbolo: "DEMOALFA", moneda: "usd" }, label: null },
    { search: { simbolo: "DEMOETA36D", moneda: "usd" }, label: null },
    { search: {}, label: null },
  ];
  for (const { search, label } of cases) {
    const m = await load(search);
    assert.equal(m.chart.conversionLabel, label, JSON.stringify(search));
    assert.equal(m.references.find((r) => r.id === "index_usd")?.label, INDEX_USD_LABEL, JSON.stringify(search));
    assert.ok(!m.references.some((r) => r.label.includes("en USD CCL")), JSON.stringify(search));
  }
});

test("índice convertido: sin un CCL publicado el gráfico queda en pesos y no lleva el rótulo", async () => {
  const early = createDemoProvider({ seed: TERMINAL_SEED, asOfUtc: "2000-01-03T18:30:00.000Z" });
  const m = await load({ simbolo: INDEX, moneda: "usd" }, early);
  assert.equal(m.chart.currency, "ars");
  assert.equal(m.chart.conversionLabel, null);
});
