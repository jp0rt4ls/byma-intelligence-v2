// Series de referencia y ADR del proveedor DEMO (TAREA-07).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoProvider, DEMO_MAX_REFERENCE_POINTS, demoInstrumentKeys } from "../../../src/adapters/demo/index.ts";
import type { ReferenceSeriesId } from "../../../src/domain/contracts.ts";
import { AS_OF, SEED, at, last } from "./helpers.ts";

const IDS: ReferenceSeriesId[] = ["fx_official", "fx_mep", "fx_ccl", "fx_informal", "country_risk"];
const FX: ReferenceSeriesId[] = ["fx_mep", "fx_ccl", "fx_informal"];
const p = (seed = SEED, asOfUtc = AS_OF) => createDemoProvider({ seed, asOfUtc });

test("listReferenceSeries: cinco series sintéticas, diarias, con su unidad", async () => {
  const metas = await p().listReferenceSeries();
  assert.deepEqual(
    metas.map((m) => m.seriesId),
    IDS,
  );
  for (const m of metas) {
    assert.ok(m.name.endsWith("(sintético)"), m.name);
    assert.equal(m.frequency, "1D");
    assert.equal(m.unit, m.seriesId === "country_risk" ? "bps" : "ARS_per_USD");
  }
  // Copias nuevas: modificarlas no altera las siguientes.
  const [first] = metas;
  if (first) first.name = "x";
  assert.notEqual(at(await p().listReferenceSeries(), 0).name, "x");
});

test("solo días completos: a las 15:30 del 20/10 el último cierre es el del 19/10", async () => {
  for (const id of IDS) {
    const { points, provenance } = await p().getReferenceSeries(id, "2026-10-12", "2026-10-20");
    assert.deepEqual(
      points.map((x) => x.dateLocal),
      ["2026-10-12", "2026-10-13", "2026-10-14", "2026-10-15", "2026-10-16", "2026-10-19"],
    );
    for (const x of points) assert.equal(x.atUtc, `${x.dateLocal}T20:00:00.000Z`);
    assert.equal(provenance.datasetVersion, "1.1.0+seed.42");
    assert.equal(provenance.synthetic, true);
  }
  // Con la sesión del 20/10 ya cerrada, el 20/10 aparece y los días anteriores no cambian.
  const before = await p().getReferenceSeries("fx_ccl", "2026-10-12", "2026-10-20");
  const after = await p(SEED, "2026-10-20T20:00:00.000Z").getReferenceSeries("fx_ccl", "2026-10-12", "2026-10-20");
  assert.equal(last(after.points).dateLocal, "2026-10-20");
  assert.deepEqual(after.points.slice(0, -1), before.points);
});

test("determinismo: misma semilla, mismos puntos; otra semilla, otros; el orden de los pedidos no importa", async () => {
  const a = p();
  const b = p();
  await b.getReferenceSeries("country_risk", "2010-01-01", "2026-10-20");
  for (const id of IDS) {
    const x = await a.getReferenceSeries(id, "2020-01-01", "2026-10-20");
    const y = await b.getReferenceSeries(id, "2020-01-01", "2026-10-20");
    assert.deepEqual(x, y, id);
    const z = await p(7).getReferenceSeries(id, "2020-01-01", "2026-10-20");
    assert.notDeepEqual(
      z.points.map((q) => q.value),
      x.points.map((q) => q.value),
      id,
    );
  }
});

test("invariantes de 26 años: valores positivos, riesgo país entero ≥ 100 y brechas acotadas", async () => {
  const series = new Map<ReferenceSeriesId, number[]>();
  for (const id of IDS) {
    const { points } = await p().getReferenceSeries(id, "2000-01-03", "2026-10-20");
    assert.equal(points.length, 6991, id);
    series.set(
      id,
      points.map((x) => x.value),
    );
  }
  const official = series.get("fx_official") ?? [];
  for (const id of IDS) {
    for (const v of series.get(id) ?? []) assert.ok(Number.isFinite(v) && v > 0, `${id}: ${String(v)}`);
  }
  for (const v of series.get("country_risk") ?? []) assert.ok(Number.isInteger(v) && v >= 100);
  for (const id of FX) {
    for (const [i, v] of (series.get(id) ?? []).entries()) {
      const gap = v / at(official, i) - 1;
      assert.ok(Math.abs(gap) < 0.5, `${id} día ${String(i)}: brecha ${String(gap)}`);
    }
  }
  const mep = series.get("fx_mep") ?? [];
  for (const [i, ccl] of (series.get("fx_ccl") ?? []).entries()) {
    assert.ok(Math.abs(ccl / at(mep, i) - 1) < 0.1, `CCL y MEP separados el día ${String(i)}`);
  }
});

test("validación: serie desconocida, fechas inválidas, rango invertido y límite de días", async () => {
  const provider = p();
  await assert.rejects(
    provider.getReferenceSeries("fx_blue" as ReferenceSeriesId, "2026-10-01", "2026-10-02"),
    RangeError,
  );
  await assert.rejects(provider.getReferenceSeries("fx_ccl", "2026-10-1", "2026-10-02"), RangeError);
  await assert.rejects(provider.getReferenceSeries("fx_ccl", "2026-02-30", "2026-03-02"), RangeError);
  await assert.rejects(provider.getReferenceSeries("fx_ccl", "2026-10-02", "2026-10-01"), RangeError);
  const far = p(SEED, "2060-01-01T00:00:00.000Z");
  await assert.rejects(far.getReferenceSeries("fx_ccl", "2000-01-03", "2059-12-31"), (error: unknown) => {
    assert.ok(error instanceof RangeError);
    assert.match(error.message, new RegExp(String(DEMO_MAX_REFERENCE_POINTS)));
    return true;
  });
});

test("bordes: antes de la época, fin de semana y futuro devuelven solo los días que existen", async () => {
  const provider = p();
  const early = await provider.getReferenceSeries("fx_official", "1999-12-01", "2000-01-04");
  assert.deepEqual(
    early.points.map((x) => x.dateLocal),
    ["2000-01-03", "2000-01-04"],
  );
  assert.deepEqual((await provider.getReferenceSeries("fx_official", "2026-10-17", "2026-10-18")).points, []);
  assert.deepEqual((await provider.getReferenceSeries("fx_official", "2026-10-21", "2026-12-31")).points, []);
  // Antes del primer cierre del dataset no hay ningún punto: nada se rellena con cero.
  const none = await p(SEED, "2000-01-03T19:00:00.000Z").getReferenceSeries("fx_ccl", "2000-01-03", "2000-01-03");
  assert.deepEqual(none.points, []);
});

test("ADR: precio y acción local del mismo instante; CCL implícito a menos de 3 % del CCL del día", async () => {
  const provider = p();
  const keys = demoInstrumentKeys();
  const adrs = await provider.listInstruments({ assetClass: "adr" });
  assert.equal(adrs.length, 3);
  const ccl = await provider.getReferenceSeries("fx_ccl", "2021-10-20", "2026-10-20");
  const cclByDate = new Map(ccl.points.map((x) => [x.dateLocal, x.value]));
  for (const meta of adrs) {
    const adr = meta.adr;
    assert.ok(adr);
    const adrKey = keys.find((k) => k.instrumentId === meta.instrumentId);
    const localKey = keys.find((k) => k.instrumentId === adr.localInstrumentId);
    assert.ok(adrKey && localKey);
    const from = "2021-10-20T00:00:00.000Z";
    const to = "2026-10-20T20:00:00.000Z";
    const adrBars = (await provider.getBars(adrKey, "1D", from, to)).bars;
    const localBars = (await provider.getBars(localKey, "1D", from, to)).bars;
    assert.equal(adrBars.length, localBars.length);
    for (const [i, bar] of adrBars.entries()) {
      const local = at(localBars, i);
      assert.equal(bar.startUtc, local.startUtc);
      const reference = cclByDate.get(bar.startUtc.slice(0, 10));
      assert.ok(reference !== undefined);
      const implied = (local.c * adr.ratio) / bar.c;
      assert.ok(Math.abs(implied / reference - 1) < 0.03, `${meta.instrumentId} ${bar.startUtc}: ${String(implied)}`);
    }
    // Cotizaciones del mismo instante: los dos en asOfUtc, con el mismo minuto de referencia.
    const [qa, ql] = await provider.getQuotes([adrKey, localKey]);
    assert.ok(qa && ql && qa.last !== null && ql.last !== null);
    assert.equal(qa.provenance.eventAtUtc, ql.provenance.eventAtUtc);
    assert.equal(qa.key.tradingCurrency, "USD");
  }
});

test("ADR: el 1m del ADR sigue al de su local (mismas barras, mismo minuto)", async () => {
  const provider = p();
  const keys = demoInstrumentKeys();
  const adrKey = keys.find((k) => k.symbol === "DEMOBETAADR");
  const localKey = keys.find((k) => k.symbol === "DEMOBETA");
  assert.ok(adrKey && localKey);
  const from = "2026-10-20T14:00:00.000Z";
  const adr = (await provider.getBars(adrKey, "1m", from, AS_OF)).bars;
  const local = (await provider.getBars(localKey, "1m", from, AS_OF)).bars;
  assert.deepEqual(
    adr.map((b) => b.startUtc),
    local.map((b) => b.startUtc),
  );
  // Dentro de un día, la relación local × ratio ÷ ADR solo varía por el redondeo a centavos.
  const ratios = adr.map((b, i) => (at(local, i).c * 20) / b.c);
  assert.ok(Math.max(...ratios) / Math.min(...ratios) - 1 < 0.002);
});
