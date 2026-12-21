/**
 * Modelo del radar (TAREA-12, B6): señales del contrato sobre barras completas del proveedor, independencia del
 * gráfico y de la selección, `?senal` y enlaces.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoProvider, demoInstrumentKeys } from "../../../src/adapters/demo/index.ts";
import { buildTerminalModel } from "../../../src/features/terminal/build.ts";
import { TERMINAL_AS_OF_UTC, TERMINAL_SEED } from "../../../src/features/terminal/config.ts";
import { hrefFor, parseParams, type SearchParamsInput } from "../../../src/features/terminal/params.ts";
import {
  buildRadar,
  SIGNAL_DISCLAIMER,
  signalHref,
  type InstrumentRadar,
} from "../../../src/features/terminal/radar.ts";
import type { TerminalModel } from "../../../src/features/terminal/types.ts";

const provider = createDemoProvider({ seed: TERMINAL_SEED, asOfUtc: TERMINAL_AS_OF_UTC });
const keys = demoInstrumentKeys().filter((k) => k.market === "BYMA");
const adrKeys = demoInstrumentKeys().filter((k) => k.market === "EXTERIOR");
const SYMBOLS = keys.map((k) => k.symbol);
const INDEX = "DEMOINDICE";

function load(search: SearchParamsInput = {}): Promise<TerminalModel> {
  return buildTerminalModel(provider, keys, parseParams(search, SYMBOLS, INDEX), adrKeys);
}

test("radar con la hora de referencia: señales esperadas, en orden cronológico", async () => {
  const m = await load();
  assert.deepEqual(
    m.radar.rows.map((r) => [r.detectedLabel, r.symbol, r.ruleId, r.directionLabel, r.statusLabel]),
    [
      ["19/10/2026", "DEMOEPSIC", "gap", "al alza", "Vigente"],
      ["16/10/2026", "DEMOEPSIC", "gap", "al alza", "Invalidada"],
      ["15/10/2026", "DEMODELTAC", "ruptura", "al alza", "Invalidada"],
      ["13/10/2026", "DEMOALFAC1500", "gap", "a la baja", "Vigente"],
      ["13/10/2026", "DEMOALFAC1500", "ruptura", "a la baja", "Vigente"],
    ],
  );
  // El índice no tiene volumen: la regla no se evalúa y lo dice.
  assert.deepEqual(
    m.radar.notEvaluated.map((n) => [n.symbol, n.reason, n.dates.length]),
    [["DEMOINDICE", "el volumen promedio de las 20 barras anteriores es 0", 5]],
  );
  assert.ok(m.radar.windowLabel.startsWith("Ruedas completas del 13/10/2026 al 19/10/2026"), m.radar.windowLabel);
  // Las barras disponibles cambian por rueda (276 a 280): se muestra el rango, no solo la primera.
  assert.equal(m.radar.notEvaluated[0]?.availableLabel, "276 a 280");
  assert.equal(m.radar.emptyLabel, null);
});

test("evidencia del contrato: barras del proveedor, completas, sin escenario y con vencimiento coherente", async () => {
  const m = await load();
  const asOf = Date.parse(TERMINAL_AS_OF_UTC);
  for (const s of m.radar.signals) {
    const rule = m.radar.rules.find((r) => r.ruleId === s.ruleId);
    assert.ok(rule);
    assert.equal(s.ruleVersion, rule.ruleVersion);
    assert.equal(s.parameterHash, rule.parameterHash);
    assert.equal(s.inputBarIds.length, rule.minBars, `${s.signalId}: barras usadas`);
    assert.ok(!("syntheticScenario" in s), `${s.signalId}: tiene escenario`);
    assert.equal(s.provenance.mode, "DEMO");
    assert.equal(s.provenance.synthetic, true);
    // Cada barId existe en el proveedor, y ninguna es la rueda en curso (20/10).
    const { bars } = await provider.getBars(s.instrument, "1D", "2020-01-01T00:00:00.000Z", TERMINAL_AS_OF_UTC);
    const ids = new Set(bars.map((b) => b.barId));
    for (const id of s.inputBarIds) assert.ok(ids.has(id), `${s.signalId}: ${id} no es del proveedor`);
    assert.ok(!s.inputBarIds.some((id) => id.includes("2026-10-20")), "usa la rueda en curso");
    // Detección: cierre (20:00 UTC) de la última barra usada; vencimiento posterior.
    const last = s.inputBarIds.at(-1) ?? "";
    assert.ok(s.detectedAtUtc.endsWith("T20:00:00.000Z"), s.detectedAtUtc);
    assert.ok(last.includes(s.detectedAtUtc.slice(0, 10)), `${last} / ${s.detectedAtUtc}`);
    assert.ok(Date.parse(s.validUntilUtc) > Date.parse(s.detectedAtUtc));
    if (s.status === "active") assert.ok(Date.parse(s.validUntilUtc) > asOf);
    if (s.status === "expired") assert.ok(Date.parse(s.validUntilUtc) <= asOf);
    assert.ok(s.limitations.includes("Regla determinista sin histórico validado: no hay tasa de acierto."));
  }
  // Reglas: frecuencia 1D, precio de referencia close y universo con claves completas.
  for (const r of m.radar.rules) {
    assert.equal(r.frequency, "1D");
    assert.equal(r.referencePrice, "close");
    assert.ok(r.universe.includes("DEMOALFA (BYMA, ARS, 24H)"), r.universe);
    assert.ok(r.universe.includes("DEMOINDICE"), r.universe);
  }
});

test("el radar no depende de la moneda, el rango, el tipo, las medias ni la ficha seleccionada", async () => {
  const strip = (m: TerminalModel) => ({
    signals: m.radar.signals,
    notEvaluated: m.radar.notEvaluated,
    // Los enlaces conservan el estado del pedido; el resto de cada fila no cambia.
    rows: m.radar.rows.map((r) => ({ ...r, href: "" })),
  });
  const base = strip(await load());
  for (const search of [
    { moneda: "usd" },
    { rango: "5A" },
    { tipo: "velas" },
    { medias: "0" },
    { simbolo: "DEMOBETA" },
    { simbolo: INDEX, moneda: "usd", rango: "1D" },
  ]) {
    assert.deepEqual(strip(await load(search)), base, JSON.stringify(search));
  }
});

test("determinismo: el mismo pedido da las mismas señales e identificadores", async () => {
  const [a, b] = await Promise.all([load(), load()]);
  assert.deepEqual(a.radar.signals, b.radar.signals);
  assert.ok(a.radar.signals.every((s) => /^sig-[0-9a-f]{8}$/.test(s.signalId)));
});

test("?senal válido abre el detalle con todos los campos de B6", async () => {
  const first = (await load()).radar.rows[0];
  assert.ok(first);
  const m = await load({ senal: first.signalId, moneda: "usd" });
  const d = m.radar.detail;
  assert.ok(d);
  assert.equal(d.signalId, first.signalId);
  assert.equal(d.rule.ruleId, "gap");
  assert.equal(d.rule.ruleVersion, "1.0.0");
  assert.deepEqual(d.parameters, [
    { name: "threshold", value: 0.02 },
    { name: "validitySessions", value: 5 },
  ]);
  assert.equal(d.inputBars.length, 2);
  assert.equal(d.detectedUtcLabel, "19/10/2026 20:00 UTC");
  assert.equal(d.detectedLocalLabel, "19/10/2026 17:00 (Buenos Aires)");
  assert.equal(d.validUntilUtcLabel, "26/10/2026 20:00 UTC");
  assert.equal(d.evaluatedUtcLabel, "20/10/2026 18:30 UTC");
  assert.ok(d.limitations.length >= 4);
  assert.ok(d.conditions[0]?.includes("2 %"));
  assert.ok(d.composition.endsWith(d.inputBars.at(-1)?.barId ?? "?"), d.composition);
  // Cerrar vuelve a la lista con el resto del estado y sin senal.
  assert.equal(d.closeHref, "/?moneda=usd#radar-titulo");
  assert.equal(m.notices.length, 0);
  assert.equal(m.radar.disclaimer, SIGNAL_DISCLAIMER);
});

test("?senal vacío, desconocido o repetido: aviso, y la lista sin detalle (o la primera)", async () => {
  const empty = await load({ senal: "  " });
  assert.equal(empty.radar.detail, null);
  assert.ok(
    empty.notices.some((n) => n.includes("«senal» está vacío")),
    empty.notices.join(" | "),
  );
  const unknown = await load({ senal: "sig-00000000" });
  assert.equal(unknown.radar.detail, null);
  assert.ok(unknown.notices.some((n) => n.includes("no está en el radar")));
  const first = (await load()).radar.rows[0]?.signalId ?? "";
  const repeated = await load({ senal: [first, "sig-00000000"] });
  assert.equal(repeated.radar.detail?.signalId, first);
  assert.ok(repeated.notices.some((n) => n.includes("«senal» se repitió")));
});

test("enlaces: hrefFor nunca lleva senal; el detalle conserva el estado y apunta a su título", async () => {
  const m = await load({ senal: "x", rango: "1M", moneda: "usd" });
  assert.ok(!hrefFor(m.params).includes("senal"));
  assert.equal(signalHref(m.params, "sig-abc"), "/?rango=1M&moneda=usd&senal=sig-abc#senal-titulo");
  assert.equal(signalHref(hrefParams(), "sig-abc"), "/?senal=sig-abc#senal-titulo");
  for (const r of m.radar.rows) assert.ok(r.href.startsWith("/?rango=1M&moneda=usd&senal=sig-"), r.href);
});

function hrefParams() {
  return parseParams({}, SYMBOLS, INDEX).params;
}

test("sin señales, el texto distingue «no hay ruedas», «no se pudo evaluar ninguna» y «no se cumplió ninguna»", async () => {
  const at = async (asOfUtc: string) => {
    const p = createDemoProvider({ seed: TERMINAL_SEED, asOfUtc });
    return (await buildTerminalModel(p, keys, parseParams({}, SYMBOLS, INDEX), adrKeys)).radar;
  };
  // Lunes 3/1/2000 a las 15:30: la primera rueda todavía no cerró.
  const none = await at("2000-01-03T18:30:00.000Z");
  assert.equal(none.rows.length, 0);
  assert.equal(none.emptyLabel, "No hay ruedas completas para evaluar.");
  // Martes: una sola rueda completa; ninguna regla tiene sus barras mínimas.
  const one = await at("2000-01-04T18:30:00.000Z");
  assert.equal(one.rows.length, 0);
  assert.equal(
    one.emptyLabel,
    "No se pudo evaluar ninguna regla en las ruedas de la ventana: los motivos están abajo.",
  );
  assert.ok(one.notEvaluated.some((n) => n.reason === "faltan barras: hay 1 y la regla pide 2"));
});

test("sin señales, con evaluaciones hechas: «ninguna se cumplió», con o sin reglas no evaluadas", async () => {
  // Barras planas sintéticas: ninguna regla se cumple. Con 10 barras solo se evalúa el gap; con 300, todas.
  const base = (await load()).radar;
  const key = keys[0];
  assert.ok(key);
  const flat = (n: number): InstrumentRadar => {
    const bars = [];
    let day = Date.UTC(2015, 0, 5);
    for (let i = 0; i < n; i++) {
      while (new Date(day).getUTCDay() === 0 || new Date(day).getUTCDay() === 6) day += 86_400_000;
      bars.push({
        id: `b${String(i)}`,
        t: new Date(day + 14 * 3_600_000).toISOString(),
        o: 100,
        h: 100,
        l: 100,
        c: 100,
        v: 1000,
      });
      day += 86_400_000;
    }
    const provenance = base.rules.length > 0 ? (base.signals[0]?.provenance ?? null) : null;
    assert.ok(provenance);
    return {
      key,
      meta: {
        instrumentId: key.instrumentId,
        assetClass: "equity",
        name: "Plana",
        metadataVersion: "1",
        validFromUtc: "2015-01-01T00:00:00.000Z",
      },
      bars,
      provenance,
    };
  };
  const options = {
    asOfUtc: "2016-06-01T18:30:00.000Z",
    params: parseParams({}, SYMBOLS, INDEX).params,
    requestedSignal: null,
    notices: [],
  };
  const some = buildRadar([flat(10)], options);
  assert.equal(some.rows.length, 0);
  assert.equal(
    some.emptyLabel,
    "Ninguna regla se cumplió en las evaluaciones que se pudieron hacer; algunas no se pudieron evaluar (motivos abajo). Eso no indica nada sobre lo que vendrá.",
  );
  const all = buildRadar([flat(300)], options);
  assert.equal(all.rows.length, 0);
  assert.equal(all.notEvaluated.length, 0);
  assert.equal(
    all.emptyLabel,
    "Ninguna regla se cumplió en las ruedas evaluadas. Eso no indica nada sobre lo que vendrá.",
  );
});
