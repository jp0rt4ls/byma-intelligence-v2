// D-4: "dato viejo", parcial o con error visible en la pantalla. El DEMO siempre dice "ok"; estas pruebas envuelven
// al proveedor DEMO y cambian solo la calidad de lo que devuelve, sin tocar el catálogo ni los valores.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoProvider, demoInstrumentKeys, type DemoProvider } from "../../../src/adapters/demo/index.ts";
import type { DataProvenance } from "../../../src/domain/contracts.ts";
import { buildTerminalModel, qualityModel } from "../../../src/features/terminal/build.ts";
import { TERMINAL_AS_OF_UTC, TERMINAL_SEED } from "../../../src/features/terminal/config.ts";
import { parseParams } from "../../../src/features/terminal/params.ts";

const base = createDemoProvider({ seed: TERMINAL_SEED, asOfUtc: TERMINAL_AS_OF_UTC });
const keys = demoInstrumentKeys().filter((k) => k.market === "BYMA");
const adrKeys = demoInstrumentKeys().filter((k) => k.market === "EXTERIOR");
const SYMBOLS = keys.map((k) => k.symbol);

type Quality = DataProvenance["quality"];
const withQuality = <T extends { provenance: DataProvenance }>(x: T, quality: Quality): T => ({
  ...x,
  provenance: { ...x.provenance, quality },
});

/** El proveedor DEMO, con la calidad cambiada para las cotizaciones y las barras de `symbol`. */
function degrade(symbol: string, quotes: Quality, bars: Quality = quotes): DemoProvider {
  return {
    ...base,
    mode: base.mode,
    capabilities: () => base.capabilities(),
    listInstruments: (f) => base.listInstruments(f),
    getSession: (d) => base.getSession(d),
    listReferenceSeries: () => base.listReferenceSeries(),
    getReferenceSeries: (id, from, to) => base.getReferenceSeries(id, from, to),
    getQuotes: async (ks) =>
      (await base.getQuotes(ks)).map((q) => (q.key.symbol === symbol ? withQuality(q, quotes) : q)),
    getBars: async (key, resolution, from, to) => {
      const result = await base.getBars(key, resolution, from, to);
      return key.symbol === symbol ? withQuality(result, bars) : result;
    },
  };
}

const load = (p: DemoProvider) => buildTerminalModel(p, keys, parseParams({}, SYMBOLS, "DEMOINDICE"), adrKeys);

test("DEMO: todo al día, sin aviso de calidad", async () => {
  const m = await load(base);
  assert.deepEqual(m.quality, { ok: true, label: "Al día: todos los datos llegaron completos", notices: [] });
});

test("dato viejo: aviso con la cotización y las barras afectadas, y la procedencia lo dice", async () => {
  const m = await load(degrade("DEMOBETA", "stale"));
  assert.equal(m.quality.ok, false);
  assert.equal(m.quality.label, "Dato viejo");
  assert.equal(m.quality.notices.length, 1);
  const notice = m.quality.notices[0] ?? "";
  assert.ok(notice.startsWith("Dato viejo: cotización de DEMOBETA, "), notice);
  assert.ok(notice.includes("barras diarias de DEMOBETA"), notice);
  assert.ok(notice.includes("puede no estar al día"), notice);
  // Los valores no cambian: solo se avisa.
  const ok = await load(base);
  assert.deepEqual(
    m.rows.map((r) => r.last),
    ok.rows.map((r) => r.last),
  );
});

test("dato viejo: el radar no evalúa señales con esas barras", async () => {
  // DEMOEPSIC tiene señales en el DEMO; con sus barras viejas, desaparecen y queda como no evaluada.
  assert.ok(
    (await load(base)).radar.rows.some((r) => r.symbol === "DEMOEPSIC"),
    "DEMOEPSIC no tiene señales en el DEMO",
  );
  const m = await load(degrade("DEMOEPSIC", "ok", "stale"));
  assert.equal(
    m.radar.rows.filter((r) => r.symbol === "DEMOEPSIC").length,
    0,
    "el radar mostró señales con barras viejas",
  );
  assert.ok(
    m.radar.notEvaluated.some((r) => r.symbol === "DEMOEPSIC"),
    "DEMOEPSIC no figura como no evaluada",
  );
  assert.ok(m.quality.notices[0]?.startsWith("Dato viejo: barras"), m.quality.notices[0]);
});

test("varias calidades: un aviso por calidad, del más grave al más leve", async () => {
  const m = await load(degrade("DEMOGAMMA", "partial", "error"));
  assert.equal(m.quality.label, "Dato con error");
  assert.equal(m.quality.notices.length, 2);
  assert.ok(m.quality.notices[0]?.startsWith("Dato con error: barras"), m.quality.notices[0]);
  assert.ok(m.quality.notices[1]?.startsWith("Dato parcial: cotización de DEMOGAMMA"), m.quality.notices[1]);
});

test("qualityModel: sin repetidos y en orden error, viejo, parcial", () => {
  const q = qualityModel([
    { source: "a", quality: "partial" },
    { source: "b", quality: "stale" },
    { source: "c", quality: "error" },
  ]);
  assert.deepEqual(
    q.notices.map((n) => n.split(":")[0]),
    ["Dato con error", "Dato viejo", "Dato parcial"],
  );
  assert.equal(q.ok, false);
  assert.deepEqual(qualityModel([]).notices, []);
});
