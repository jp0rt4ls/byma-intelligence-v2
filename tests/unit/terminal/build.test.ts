import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoProvider, demoInstrumentKeys, type DemoProvider } from "../../../src/adapters/demo/index.ts";
import { buildTerminalModel } from "../../../src/features/terminal/build.ts";
import { TERMINAL_AS_OF_UTC, TERMINAL_SEED } from "../../../src/features/terminal/config.ts";
import { parseParams, type SearchParamsInput } from "../../../src/features/terminal/params.ts";
import type { RangeId, TerminalModel } from "../../../src/features/terminal/types.ts";

const provider = createDemoProvider({ seed: TERMINAL_SEED, asOfUtc: TERMINAL_AS_OF_UTC });
const keys = demoInstrumentKeys().filter((k) => k.market === "BYMA");
const adrKeys = demoInstrumentKeys().filter((k) => k.market === "EXTERIOR");
const SYMBOLS = keys.map((k) => k.symbol);
const INDEX = "DEMOINDICE";

function load(search: SearchParamsInput = {}, p: DemoProvider = provider): Promise<TerminalModel> {
  return buildTerminalModel(p, keys, parseParams(search, SYMBOLS, INDEX), adrKeys);
}

test("filas: 10 instrumentos en el orden del proveedor, con minigráfico", async () => {
  const m = await load();
  assert.equal(m.rows.length, 10);
  assert.deepEqual(
    m.rows.map((r) => r.symbol),
    SYMBOLS,
  );
  assert.equal(m.selected.symbol, "DEMOALFA");
  assert.deepEqual(m.panelRows, m.rows);
  // 18:30 UTC: 54 barras de 5m completas desde las 14:00.
  for (const r of m.rows) assert.equal(r.spark.length, 54, r.symbol);
  assert.equal(m.rows.find((r) => r.symbol === INDEX)?.currencyLabel, "puntos");
});

test("determinismo: dos llamadas dan el mismo JSON", async () => {
  const a = await load({ rango: "5A", comparar: "DEMOBETA,DEMOGAMMA" });
  const b = await load({ rango: "5A", comparar: "DEMOBETA,DEMOGAMMA" });
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test("largo de puntos por rango", async () => {
  const expected: Record<RangeId, number> = { "1D": 54, "1S": 4 * 72 + 54, "1M": 21, "3M": 63, "1A": 252, "5A": 260 };
  for (const [range, n] of Object.entries(expected)) {
    const m = await load({ rango: range });
    assert.equal(m.chart.points.length, n, range);
    assert.equal(m.chart.range, range);
    const intraday = range === "1D" || range === "1S";
    assert.equal(m.chart.indicatorsAvailable, !intraday, range);
    assert.equal(m.chart.showEma, !intraday, range);
    if (!intraday) {
      // Con 800 barras previas, la EMA 200 y el MACD están calentados desde el primer punto mostrado.
      assert.notEqual(m.chart.points[0]?.ema200, null, range);
      assert.notEqual(m.chart.points[0]?.macdSignal, null, range);
    }
    const ts = m.chart.points.map((p) => p.t);
    assert.deepEqual([...ts].sort(), ts, `${range} ordenado`);
    assert.equal(new Set(ts).size, ts.length, `${range} sin repetidos`);
  }
});

test("1A: el último punto es el last de la cotización", async () => {
  const m = await load({ rango: "1A" });
  const lastPoint = m.chart.points[m.chart.points.length - 1];
  assert.equal(lastPoint?.c, m.selected.last);
  assert.equal(lastPoint.t, "2026-10-20T14:00:00.000Z");
  assert.equal(m.chart.lastPointFromQuote, true);
  const first = m.chart.points[0]?.c ?? 0;
  assert.ok(Math.abs((m.chart.changePct ?? 0) - ((m.selected.last ?? 0) / first - 1) * 100) < 1e-9);

  const w = await load({ rango: "5A" });
  assert.equal(w.chart.points[w.chart.points.length - 1]?.c, w.selected.last);
  assert.equal(w.chart.points[w.chart.points.length - 1]?.t, "2026-10-19T14:00:00.000Z");
  assert.equal(w.chart.lastPointFromQuote, true);
});

test("medias=0 las oculta", async () => {
  const m = await load({ medias: "0" });
  assert.equal(m.chart.showEma, false);
  assert.equal(m.chart.indicatorsAvailable, true);
  // medias=0 oculta solo las EMA: el MACD sigue.
  assert.ok(m.chart.points.every((p) => p.macd !== null));
});

test("índice: sin volumen", async () => {
  const m = await load({ simbolo: INDEX });
  assert.equal(m.chart.volumeAvailable, false);
  assert.equal(m.selected.volume, null);
  assert.equal(m.insights.symbol, INDEX);
  const ar = await load();
  assert.equal(ar.chart.volumeAvailable, true);
});

test("lectura: tarjetas y limitaciones", async () => {
  const m = await load();
  assert.ok(m.insights.cards.length > 0);
  assert.ok(m.insights.limitations.length > 0);
  for (const c of m.insights.cards) assert.ok(!/comprar|vender|recomend/i.test(c.text), c.text);
});

test("mapa de calor: sin el índice, ponderado por monto operado y con áreas que suman 1", async () => {
  const m = await load();
  const tileSymbols = m.heatmap.tiles.map((t) => t.symbol);
  assert.ok(!tileSymbols.includes(INDEX));
  assert.ok(m.heatmap.excluded.some((e) => e.symbol === INDEX && e.reason.includes("monto")));
  assert.ok(m.heatmap.weightingNote.includes("monto operado"));
  assert.equal(m.heatmap.currency, "ARS");
  for (const e of m.heatmap.excluded) {
    const row = m.rows.find((r) => r.symbol === e.symbol);
    assert.ok(row?.assetClass === "index" || row?.tradingCurrency !== "ARS", e.symbol);
  }
  assert.equal(m.heatmap.tiles.length + m.heatmap.excluded.length, 10);
  const area = m.heatmap.tiles.reduce((s, t) => s + t.w * t.h, 0);
  assert.ok(Math.abs(area - 1) < 1e-6, String(area));
  for (const t of m.heatmap.tiles) {
    assert.ok(t.turnover > 0);
    assert.match(t.fill, /^#[0-9a-f]{6}$/i);
  }
});

test("comparador: índice y seleccionado por defecto, base 100 en el primer punto", async () => {
  const m = await load();
  assert.equal(m.comparator.series.length, 2);
  const [idx, sel] = m.comparator.series;
  assert.equal(idx?.symbol, INDEX);
  assert.equal(idx.isIndex, true);
  assert.equal(idx.colorIndex, 0);
  assert.equal(sel?.symbol, "DEMOALFA");
  assert.equal(sel.colorIndex, 1);
  for (const s of m.comparator.series) {
    assert.equal(s.points[0]?.v, 100);
    assert.equal(s.points.length, 253);
    assert.equal(s.last, s.points[s.points.length - 1]?.v);
  }
  assert.ok(!m.comparator.selectable.includes(INDEX));
  assert.equal(m.comparator.selectable.length, 9);
  assert.deepEqual(m.comparator.selected, ["DEMOALFA"]);

  const three = await load({ comparar: "DEMOGAMMA,DEMOBETA,DEMOETA36D" });
  assert.deepEqual(
    three.comparator.series.map((s) => [s.symbol, s.colorIndex]),
    [
      [INDEX, 0],
      ["DEMOGAMMA", 1],
      ["DEMOBETA", 2],
      ["DEMOETA36D", 3],
    ],
  );

  const fromIndex = await load({ simbolo: INDEX });
  assert.equal(fromIndex.comparator.series.length, 2);
  assert.notEqual(fromIndex.comparator.series[1]?.symbol, INDEX);
});

test("procedencia", async () => {
  const m = await load();
  assert.equal(m.provenance.asOfUtc, "2026-10-20T18:30:00.000Z");
  assert.equal(m.provenance.asOfLocalLabel, "20/10/2026 15:30 (Buenos Aires)");
  assert.equal(m.provenance.asOfUtcLabel, "18:30 UTC");
  assert.equal(m.provenance.delayLabel, "No aplica: datos sintéticos");
  assert.equal(m.provenance.datasetVersion, "1.1.0+seed.42");
  assert.equal(m.provenance.marketLabel, "BYMA (simulado)");
});

test("búsqueda filtra el panel pero no la selección", async () => {
  const m = await load({ simbolo: "DEMOBETA", buscar: "gamma" });
  assert.deepEqual(
    m.panelRows.map((r) => r.symbol),
    ["DEMOGAMMA"],
  );
  assert.equal(m.selected.symbol, "DEMOBETA");
});

test("guardia de procedencia: un proveedor que no es DEMO sintético hace rechazar", async () => {
  const delayed: DemoProvider = {
    ...provider,
    mode: "DEMO",
    capabilities: () => provider.capabilities(),
    listInstruments: (f) => provider.listInstruments(f),
    getSession: (d) => provider.getSession(d),
    getBars: (k, r, f, t) => provider.getBars(k, r, f, t),
    getQuotes: async (k) =>
      (await provider.getQuotes(k)).map((q) => ({ ...q, provenance: { ...q.provenance, mode: "DELAYED" as const } })),
  };
  await assert.rejects(load({}, delayed));

  const notSynthetic: DemoProvider = {
    ...delayed,
    getQuotes: (k) => provider.getQuotes(k),
    getBars: async (k, r, f, t) => {
      const res = await provider.getBars(k, r, f, t);
      return { ...res, provenance: { ...res.provenance, synthetic: false } };
    },
  };
  await assert.rejects(load({}, notSynthetic));

  const delayedMode: DemoProvider = { ...delayed, mode: "DELAYED", getQuotes: (k) => provider.getQuotes(k) };
  await assert.rejects(load({}, delayedMode));
});

test("rendimiento: 1A y 5A en frío", async () => {
  for (const range of ["1A", "5A"]) {
    const fresh = createDemoProvider({ seed: TERMINAL_SEED, asOfUtc: TERMINAL_AS_OF_UTC });
    const t0 = performance.now();
    await buildTerminalModel(fresh, keys, parseParams({ rango: range }, SYMBOLS, INDEX), adrKeys);
    const cold = performance.now() - t0;
    const t1 = performance.now();
    await buildTerminalModel(fresh, keys, parseParams({ rango: range }, SYMBOLS, INDEX), adrKeys);
    const warm = performance.now() - t1;
    console.log(`buildTerminalModel ${range}: frío ${cold.toFixed(0)} ms, reutilizado ${warm.toFixed(0)} ms`);
    assert.ok(cold < 5000, `${range} tardó ${String(cold)} ms`);
  }
});

// Regresión de AUDITORIA-05, observación 1: el modelo no vuelve a elegir una especie si el usuario quitó todas.
test("comparador con comparar=ninguna: solo el índice, sin elección automática", async () => {
  for (const search of [
    { comparar: "ninguna" },
    { comparar: "ninguna", simbolo: "DEMOBETA" },
    { comparar: "ninguna", simbolo: INDEX },
  ]) {
    const m = await load(search);
    assert.deepEqual(m.comparator.selected, [], JSON.stringify(search));
    assert.deepEqual(
      m.comparator.series.map((s) => s.symbol),
      [INDEX],
      JSON.stringify(search),
    );
    assert.equal(m.comparator.series[0]?.points[0]?.v, 100);
  }
  // Sin parámetro sigue el comportamiento predeterminado: índice y seleccionado.
  assert.deepEqual((await load({ simbolo: "DEMOBETA" })).comparator.selected, ["DEMOBETA"]);
});

// Regresión de AUDITORIA-05, observación 2: cada fila trae la unidad de su precio.
test("filas: unidad del precio de los instrumentos en USD y del índice", async () => {
  const m = await load();
  const unit = (s: string) => m.rows.find((r) => r.symbol === s)?.currencyLabel;
  assert.equal(unit("DEMOALFA"), "ARS");
  assert.equal(unit("DEMOETA36D"), "USD MEP");
  assert.equal(unit("DEMOTHETA28"), "USD CCL");
  assert.equal(unit(INDEX), "puntos");
});
