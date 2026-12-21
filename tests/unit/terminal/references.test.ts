/**
 * Modelo de la terminal con las series de referencia (TAREA-07): dólares, riesgo país, cinta,
 * gráfico en USD CCL, sectores y ADR. Las cuentas se verifican contra las series del proveedor DEMO.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoProvider, demoInstrumentKeys, type DemoProvider } from "../../../src/adapters/demo/index.ts";
import type { ReferencePoint } from "../../../src/domain/contracts.ts";
import { ema } from "../../../src/engines/indicators.ts";
import { NO_CCL_REASON, USD_INSIGHTS_LIMITATION, buildTerminalModel } from "../../../src/features/terminal/build.ts";
import { TERMINAL_AS_OF_UTC, TERMINAL_SEED } from "../../../src/features/terminal/config.ts";
import { parseParams, type SearchParamsInput } from "../../../src/features/terminal/params.ts";
import type { TerminalModel } from "../../../src/features/terminal/types.ts";

const provider = createDemoProvider({ seed: TERMINAL_SEED, asOfUtc: TERMINAL_AS_OF_UTC });
const keys = demoInstrumentKeys().filter((k) => k.market === "BYMA");
const adrKeys = demoInstrumentKeys().filter((k) => k.market === "EXTERIOR");
const SYMBOLS = keys.map((k) => k.symbol);
const INDEX = "DEMOINDICE";
const DAY_MS = 86_400_000;
const OPEN_MS = 14 * 3_600_000;

function load(search: SearchParamsInput = {}, p: DemoProvider = provider): Promise<TerminalModel> {
  return buildTerminalModel(p, keys, parseParams(search, SYMBOLS, INDEX), adrKeys);
}

async function series(id: "fx_official" | "fx_ccl", from = "2019-01-01"): Promise<ReferencePoint[]> {
  return (await provider.getReferenceSeries(id, from, "2026-10-20")).points;
}

/** CCL que corresponde a la rueda de `t`: el último cierre publicado en o antes de su apertura. */
function cclFor(ccl: readonly ReferencePoint[], t: string): ReferencePoint {
  const open = Math.floor(Date.parse(t) / DAY_MS) * DAY_MS + OPEN_MS;
  const found = ccl.filter((p) => Date.parse(p.atUtc) <= open).at(-1);
  assert.ok(found, `sin CCL para ${t}`);
  return found;
}

function close(a: number | null | undefined, b: number, msg?: string): void {
  assert.ok(
    a !== null && a !== undefined && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)),
    msg ?? `${String(a)} ≠ ${String(b)}`,
  );
}

function mean(values: readonly number[]): number {
  return values.reduce((s, v) => s + v, 0) / values.length;
}

test("dólares: fecha real del cierre, brecha contra el oficial del mismo día y minigráficos", async () => {
  const m = await load();
  assert.deepEqual(
    m.fx.rows.map((r) => r.label),
    ["Oficial", "MEP", "CCL", "Informal"],
  );
  const official = await series("fx_official");
  const officialByDate = new Map(official.map((p) => [p.dateLocal, p.value]));
  for (const r of m.fx.rows) {
    // La rueda del 20/10 está en curso: el último cierre publicado es el del 19/10.
    assert.equal(r.dateLocal, "2026-10-19", r.label);
    assert.equal(r.dateLabel, "cierre del 19/10/2026", r.label);
    assert.equal(r.unitLabel, "ARS por USD");
    assert.equal(r.spark.length, 60);
    assert.equal(r.spark.at(-1), r.value);
    assert.equal(r.spark.at(-2), r.previous);
    close(r.changePct, ((r.value ?? 0) / (r.previous ?? 1) - 1) * 100);
    if (r.seriesId === "fx_official") assert.equal(r.gapPct, null);
    else close(r.gapPct, ((r.value ?? 0) / (officialByDate.get("2026-10-19") ?? 1) - 1) * 100, r.label);
  }
  assert.equal(m.fx.rows.find((r) => r.seriesId === "fx_ccl")?.name, "Dólar CCL (sintético)");
  assert.ok(m.fx.note.includes("mismo día"));
  assert.equal(
    m.provenance.referenceLabel,
    "Dólares y riesgo país: cierres diarios sintéticos; último publicado, 19/10/2026.",
  );
});

test("riesgo país: último cierre, hace un año, mínimo y máximo con sus fechas", async () => {
  const m = await load();
  const q = m.countryRisk.quote;
  assert.equal(q.unitLabel, "pb");
  assert.equal(q.dateLabel, "cierre del 19/10/2026");
  assert.equal(q.gapPct, null);
  assert.equal(q.spark.length, 253);
  assert.ok(Number.isInteger(q.value));
  const { yearAgo, min, max } = m.countryRisk;
  assert.ok(yearAgo && min && max);
  assert.equal(yearAgo.value, q.spark[0]);
  assert.match(yearAgo.dateLabel, /^cierre del \d\d\/\d\d\/2025$/);
  assert.equal(min.value, Math.min(...q.spark));
  assert.equal(max.value, Math.max(...q.spark));
  assert.match(min.dateLabel, /^cierre del /);
  assert.ok(m.countryRisk.note.includes("pb"));
});

test("cinta: CCL, MEP y riesgo país con su cierre; el índice en USD con el CCL disponible al abrir", async () => {
  const m = await load();
  assert.deepEqual(
    m.references.map((r) => r.id),
    ["fx_ccl", "fx_mep", "country_risk", "index_usd"],
  );
  const ccl = m.fx.rows.find((r) => r.seriesId === "fx_ccl");
  const [cclItem, mepItem, riskItem, indexItem] = m.references;
  assert.ok(cclItem);
  assert.equal(cclItem.value, ccl?.value);
  assert.equal(cclItem.unitLabel, "ARS");
  assert.equal(cclItem.dateLabel, "cierre del 19/10/2026");
  assert.equal(mepItem?.unitLabel, "ARS");
  assert.equal(riskItem?.unitLabel, "pb");

  const cclPoints = await series("fx_ccl");
  const ccl19 = cclPoints.find((p) => p.dateLocal === "2026-10-19");
  const ccl16 = cclPoints.find((p) => p.dateLocal === "2026-10-16");
  assert.ok(ccl19 && ccl16);
  const index = m.rows.find((r) => r.symbol === INDEX);
  assert.equal(indexItem?.label, "Índice DEMO convertido a USD mediante CCL sintético");
  assert.equal(indexItem.unitLabel, "USD CCL");
  close(indexItem.value, (index?.last ?? 0) / ccl19.value);
  // Rueda anterior (19/10) con el CCL disponible al abrirla: el cierre del 16/10.
  close(indexItem.changePct, ((index?.last ?? 0) / ccl19.value / ((index?.prevClose ?? 1) / ccl16.value) - 1) * 100);
  assert.ok(indexItem.dateLabel.includes("20/10/2026 15:30"), indexItem.dateLabel);
  assert.ok(indexItem.dateLabel.includes("cierre del 19/10/2026"), indexItem.dateLabel);
  // La cotización del 20/10 no se rotula como cierre.
  assert.ok(!indexItem.dateLabel.startsWith("cierre"), indexItem.dateLabel);
});

test("USD 1M: cada punto es el nativo dividido por el CCL del cierre anterior a su rueda", async () => {
  const [ars, usd, ccl] = await Promise.all([
    load({ rango: "1M" }),
    load({ rango: "1M", moneda: "usd" }),
    series("fx_ccl"),
  ]);
  assert.equal(usd.chart.currency, "usd");
  assert.equal(usd.chart.currencyAvailable, true);
  assert.equal(usd.chart.currencyReason, null);
  assert.equal(usd.chart.currencyLabel, "USD CCL");
  assert.equal(usd.chart.points.length, ars.chart.points.length);
  assert.equal(usd.chart.lastPointFromQuote, true);
  usd.chart.points.forEach((p, i) => {
    const n = ars.chart.points[i];
    assert.ok(n);
    assert.equal(p.t, n.t);
    const rate = cclFor(ccl, p.t);
    // Nunca un CCL posterior a la apertura de la rueda (ni el cierre del mismo día).
    assert.ok(Date.parse(rate.atUtc) < Date.parse(p.t), `${rate.atUtc} vs ${p.t}`);
    close(p.o, n.o / rate.value);
    close(p.h, n.h / rate.value);
    close(p.l, n.l / rate.value);
    close(p.c, n.c / rate.value, p.t);
    assert.equal(p.v, n.v, "el volumen no se convierte");
  });
  // La rueda en curso usa el CCL del 19/10, el último publicado.
  const last = usd.chart.points.at(-1);
  assert.equal(last?.t, "2026-10-20T14:00:00.000Z");
  assert.equal(cclFor(ccl, last.t).dateLocal, "2026-10-19");
  close(last.c, (ars.selected.last ?? 0) / (ccl.find((p) => p.dateLocal === "2026-10-19")?.value ?? 1));
  // Indicadores sobre los cierres convertidos (la comparación exacta está en ema-macd-model.test.ts).
  assert.notEqual(last.ema9, null);
  assert.notEqual(last.ema9, ars.chart.points.at(-1)?.ema9);
  close(usd.chart.changePct, (last.c / (usd.chart.points[0]?.c ?? 1) - 1) * 100);
  const note = usd.chart.conversionNote ?? "";
  assert.ok(note.includes("al cierre del 19/10/2026"), note);
  assert.ok(note.includes("La rueda en curso (20/10/2026 15:30) usa el CCL del cierre del 19/10/2026"), note);
  assert.ok(note.includes("El volumen no se convierte."), note);
  assert.ok(!note.includes("Se omitieron"), note);
  assert.equal(ars.chart.conversionNote, null);
  assert.equal(ars.chart.currency, "ars");
  assert.equal(ars.chart.currencyReason, null);
});

test("USD 1D: las barras de 5m de la rueda en curso usan el CCL del 19/10", async () => {
  const [ars, usd, ccl] = await Promise.all([
    load({ rango: "1D" }),
    load({ rango: "1D", moneda: "usd" }),
    series("fx_ccl"),
  ]);
  const rate = ccl.find((p) => p.dateLocal === "2026-10-19")?.value ?? 0;
  assert.equal(usd.chart.points.length, 54);
  usd.chart.points.forEach((p, i) => {
    close(p.c, (ars.chart.points[i]?.c ?? 0) / rate);
  });
});

test("USD 5A: semanas agregadas de diarios convertidos y medias recalculadas", async () => {
  const [ars, usd, ccl] = await Promise.all([
    load({ rango: "5A" }),
    load({ rango: "5A", moneda: "usd" }),
    series("fx_ccl"),
  ]);
  assert.equal(usd.chart.currency, "usd");
  assert.equal(usd.chart.points.length, 260);
  assert.equal(usd.chart.points.at(-1)?.t, "2026-10-19T14:00:00.000Z");
  assert.deepEqual(
    usd.chart.points.map((p) => p.t),
    ars.chart.points.map((p) => p.t),
  );

  // Semana del lunes 12/10/2026: cada día con su CCL (el lunes, el del viernes 9; el viernes, el del jueves 15).
  const key = keys.find((k) => k.symbol === "DEMOALFA");
  assert.ok(key);
  const days = (await provider.getBars(key, "1D", "2026-10-12T00:00:00.000Z", "2026-10-17T00:00:00.000Z")).bars;
  assert.equal(days.length, 5);
  const rates = days.map((d) => cclFor(ccl, d.startUtc));
  const [monday, , , , friday] = days;
  const [mondayRate, , , , fridayRate] = rates;
  assert.ok(monday && friday && mondayRate && fridayRate);
  assert.equal(mondayRate.dateLocal, "2026-10-09");
  assert.equal(fridayRate.dateLocal, "2026-10-15");
  assert.notEqual(mondayRate.value, fridayRate.value, "la semana tiene dos CCL distintos");
  const week = usd.chart.points.find((p) => p.t === "2026-10-12T14:00:00.000Z");
  const nativeWeek = ars.chart.points.find((p) => p.t === "2026-10-12T14:00:00.000Z");
  assert.ok(week && nativeWeek);
  close(week.c, friday.c / fridayRate.value, "cierre semanal = cierre del viernes ÷ CCL del jueves");
  close(week.o, monday.o / mondayRate.value);
  close(week.h, Math.max(...days.map((d, i) => d.h / (rates[i]?.value ?? 1))));
  close(week.l, Math.min(...days.map((d, i) => d.l / (rates[i]?.value ?? 1))));
  // No es la barra semanal nativa dividida por un solo CCL.
  assert.ok(Math.abs(week.c - nativeWeek.c / mondayRate.value) > 1e-9);
  assert.equal(week.v, nativeWeek.v, "el volumen no se convierte");

  const last = usd.chart.points.at(-1);
  // EMA 9 sobre los cierres semanales convertidos: con 250 actualizaciones, la semilla ya no pesa.
  const ema9 = ema(
    usd.chart.points.map((p) => p.c),
    9,
  );
  close(last?.ema9, ema9.at(-1) ?? 0);
  assert.notEqual(usd.chart.points[0]?.ema200, null, "la EMA 200 tiene calentamiento");
  assert.notEqual(usd.chart.points[0]?.macdSignal, null, "el MACD tiene calentamiento");
  assert.equal(usd.chart.lastPointFromQuote, true);
  for (const [i, p] of usd.chart.points.entries()) assert.equal(p.v, ars.chart.points[i]?.v, p.t);
});

test("USD: un instrumento que no cotiza en ARS no se convierte", async () => {
  for (const moneda of ["usd", "ars"]) {
    const m = await load({ simbolo: "DEMOETA36D", rango: "1M", moneda });
    assert.equal(m.chart.currencyAvailable, false, moneda);
    assert.equal(m.chart.currency, "ars", moneda);
    assert.equal(m.chart.currencyReason, "Cotiza en USD MEP: no se convierte a USD CCL.", moneda);
    assert.equal(m.chart.currencyLabel, "USD MEP");
    assert.equal(m.chart.conversionNote, null);
  }
  const native = await load({ simbolo: "DEMOETA36D", rango: "1M" });
  const usd = await load({ simbolo: "DEMOETA36D", rango: "1M", moneda: "usd" });
  assert.deepEqual(usd.chart.points, native.chart.points);
  // El índice cotiza en ARS (puntos): se convierte.
  const index = await load({ simbolo: INDEX, moneda: "usd" });
  assert.equal(index.chart.currency, "usd");
});

test("USD: la lectura usa cierres convertidos y lo dice; en pesos no cambia", async () => {
  const ars = await load();
  const usd = await load({ moneda: "usd" });
  assert.ok(usd.insights.limitations.includes(USD_INSIGHTS_LIMITATION));
  assert.ok(!ars.insights.limitations.includes(USD_INSIGHTS_LIMITATION));
  // El resto del modelo no depende de la moneda.
  assert.deepEqual(usd.rows, ars.rows);
  assert.deepEqual(usd.comparator, ars.comparator);
  assert.deepEqual(usd.heatmap, ars.heatmap);
  assert.deepEqual(usd.fx, ars.fx);
});

test("sin cierres publicados: el gráfico queda en pesos y ninguna referencia es 0", async () => {
  const early = createDemoProvider({ seed: TERMINAL_SEED, asOfUtc: "2000-01-03T18:30:00.000Z" });
  const m = await load({ moneda: "usd" }, early);
  assert.equal(m.chart.currency, "ars");
  assert.equal(m.chart.currencyAvailable, true);
  assert.equal(m.chart.currencyReason, NO_CCL_REASON);
  assert.equal(m.chart.conversionNote, null);
  assert.ok(m.chart.points.length > 0);
  for (const q of [...m.fx.rows, m.countryRisk.quote]) {
    assert.equal(q.value, null, q.label);
    assert.equal(q.dateLocal, null);
    assert.equal(q.dateLabel, "sin cierres publicados");
    assert.equal(q.previous, null);
    assert.equal(q.changePct, null);
    assert.equal(q.gapPct, null);
    assert.deepEqual(q.spark, []);
  }
  assert.equal(m.countryRisk.yearAgo, null);
  assert.equal(m.countryRisk.min, null);
  for (const r of m.references) assert.equal(r.value, null, r.id);
  assert.equal(m.adrs.publishedCcl, null);
  assert.ok(m.provenance.referenceLabel.endsWith("sin cierres publicados."));
  assert.ok(!m.insights.limitations.includes(USD_INSIGHTS_LIMITATION));
});

test("ADR: CCL implícito con cotizaciones del mismo instante, desvíos contra el promedio y enlace a la local", async () => {
  const m = await load({ moneda: "usd" });
  const { rows } = m.adrs;
  assert.deepEqual(
    rows.map((r) => [r.adrSymbol, r.localSymbol, r.ratio]),
    [
      ["DEMOALFAADR", "DEMOALFA", 100],
      ["DEMOBETAADR", "DEMOBETA", 20],
      ["DEMOGAMMAADR", "DEMOGAMMA", 25],
    ],
  );
  const adrQuotes = await provider.getQuotes(adrKeys);
  const localQuotes = await provider.getQuotes(keys);
  for (const [i, r] of rows.entries()) {
    const aq = adrQuotes[i];
    const lq = localQuotes[keys.findIndex((k) => k.symbol === r.localSymbol)];
    assert.ok(aq && lq);
    assert.equal(aq.provenance.eventAtUtc, lq.provenance.eventAtUtc);
    assert.equal(r.adrPrice, aq.last);
    assert.equal(r.localPrice, lq.last);
    close(r.impliedCcl, ((lq.last ?? 0) * r.ratio) / (aq.last ?? 1));
  }
  const average = mean(rows.map((r) => r.impliedCcl ?? 0));
  close(m.adrs.averageImplied, average);
  for (const r of rows) {
    close(r.deviationPct, ((r.impliedCcl ?? 0) / average - 1) * 100);
    const expected = (r.deviationPct ?? 0) > 0.3 ? "above" : (r.deviationPct ?? 0) < -0.3 ? "below" : "inline";
    assert.equal(r.reading, expected);
    assert.notEqual(r.readingLabel, "Sin datos");
  }
  assert.deepEqual(
    rows.map((r) => r.href),
    ["/?moneda=usd", "/?simbolo=DEMOBETA&moneda=usd", "/?simbolo=DEMOGAMMA&moneda=usd"],
  );
  assert.equal(m.adrs.atLabel, "20/10/2026 15:30 (Buenos Aires)");
  assert.equal(m.adrs.publishedCcl?.dateLabel, "cierre del 19/10/2026");
  assert.ok(m.adrs.formula.includes("mismo instante"));
  assert.ok(m.adrs.thresholdLabel.includes("0,3 %"));
});

test("ADR: cotizaciones de instantes distintos no se comparan", async () => {
  const skewed: DemoProvider = {
    ...provider,
    getQuotes: async (k) =>
      (await provider.getQuotes(k)).map((q, i) =>
        k[i]?.symbol === "DEMOBETAADR"
          ? { ...q, provenance: { ...q.provenance, eventAtUtc: "2026-10-20T18:25:00.000Z" } }
          : q,
      ),
  };
  const m = await load({}, skewed);
  const beta = m.adrs.rows.find((r) => r.adrSymbol === "DEMOBETAADR");
  assert.equal(beta?.impliedCcl, null);
  assert.equal(beta.adrPrice, null);
  assert.equal(beta.localPrice, null);
  assert.equal(beta.deviationPct, null);
  assert.equal(beta.readingLabel, "Sin datos");
  const others = m.adrs.rows.filter((r) => r.adrSymbol !== "DEMOBETAADR");
  close(m.adrs.averageImplied, mean(others.map((r) => r.impliedCcl ?? 0)));
});

test("sectores: 3 sectores ponderados por monto operado en ARS", async () => {
  const m = await load();
  assert.equal(m.sectors.rows.length, 3);
  assert.equal(m.sectors.currency, "ARS");
  assert.equal(m.sectors.rows.flatMap((r) => [...r.members, ...r.excluded]).length, 5);
  const bySymbol = new Map(m.rows.map((r) => [r.symbol, r]));
  for (const s of m.sectors.rows) {
    const members = s.members.map((sym) => bySymbol.get(sym));
    const turnover = members.reduce((acc, r) => acc + (r?.turnover ?? 0), 0);
    close(s.turnover, turnover);
    const weighted = members.reduce((acc, r) => acc + (r?.changePct ?? 0) * (r?.turnover ?? 0), 0) / turnover;
    close(s.changePct, weighted, s.name);
  }
  const pcts = m.sectors.rows.map((r) => r.changePct ?? 0);
  assert.deepEqual(
    pcts,
    [...pcts].sort((a, b) => b - a),
  );
  assert.ok(m.sectors.weightingNote.includes("monto operado"));
  assert.ok(m.sectors.weightingNote.includes("capitalización"));
  assert.equal(m.sectors.dateLabel, "20/10/2026 15:30 (rueda en curso)");
});

test("guardia de procedencia: series de referencia y ADR también tienen que ser DEMO sintéticos", async () => {
  const badSeries: DemoProvider = {
    ...provider,
    getReferenceSeries: async (id, f, t) => {
      const res = await provider.getReferenceSeries(id, f, t);
      return { ...res, provenance: { ...res.provenance, synthetic: false } };
    },
  };
  await assert.rejects(load({}, badSeries));
  const badAdr: DemoProvider = {
    ...provider,
    getQuotes: async (k) =>
      (await provider.getQuotes(k)).map((q, i) =>
        k[i]?.market === "EXTERIOR" ? { ...q, provenance: { ...q.provenance, mode: "DELAYED" as const } } : q,
      ),
  };
  await assert.rejects(load({}, badAdr));
});

test("en pesos, los 10 instrumentos y el resto del modelo no dependen de los ADR", async () => {
  const withAdr = await load();
  const without = await buildTerminalModel(provider, keys, parseParams({}, SYMBOLS, INDEX));
  assert.equal(withAdr.rows.length, 10);
  assert.deepEqual(without.adrs.rows, []);
  assert.deepEqual({ ...withAdr, adrs: null }, { ...without, adrs: null });
});

test("decimales del gráfico: 2 en la moneda de negociación; en USD CCL, 4 cifras significativas", async () => {
  const ars = await load();
  assert.equal(ars.chart.priceDecimals, 2);
  // DEMOALFA vale unos 0,12 USD CCL: con 2 decimales se perdería la forma del gráfico.
  const usd = await load({ moneda: "usd" });
  const top = Math.max(...usd.chart.points.map((p) => p.h));
  assert.ok(top < 1, String(top));
  assert.equal(usd.chart.priceDecimals, 4);
  const index = await load({ moneda: "usd", simbolo: INDEX });
  assert.equal(index.chart.priceDecimals, 3 - Math.floor(Math.log10(Math.max(...index.chart.points.map((p) => p.h)))));
});

test("tarjetas de lectura en USD CCL: precios con 4 cifras significativas; en pesos y en USD MEP, 2 decimales (TAREA-08)", async () => {
  const card = (m: TerminalModel, id: string) => m.insights.cards.find((c) => c.id === id)?.text ?? "";
  const usd = await load({ moneda: "usd" });
  assert.equal(card(usd, "retorno1a"), "En 252 ruedas pasó de 0,1016 USD CCL a 0,1236 USD CCL.");
  assert.equal(card(usd, "maximo52"), "Cotiza en su máximo de cierre de 52 semanas (0,1236 USD CCL).");
  const ars = await load();
  assert.equal(card(ars, "retorno1a"), "En 252 ruedas pasó de 121,21 ARS a 155,43 ARS.");
  // El bono en USD MEP no se convierte: sus tarjetas siguen con 2 decimales.
  const mep = await load({ moneda: "usd", simbolo: "DEMOETA36D" });
  assert.equal(card(mep, "retorno1a"), "En 252 ruedas pasó de 53,09 USD MEP a 49,18 USD MEP.");
});
