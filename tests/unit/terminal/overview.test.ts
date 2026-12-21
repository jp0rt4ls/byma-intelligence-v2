/**
 * Diferencias de B3 corregidas en la TAREA-14: plazo de liquidación, amplitud del día y estado de la rueda DEMO.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoProvider, demoInstrumentKeys } from "../../../src/adapters/demo/index.ts";
import { buildTerminalModel } from "../../../src/features/terminal/build.ts";
import { TERMINAL_AS_OF_UTC, TERMINAL_SEED } from "../../../src/features/terminal/config.ts";
import { settlementLabel } from "../../../src/features/terminal/labels.ts";
import { parseParams } from "../../../src/features/terminal/params.ts";

const keys = demoInstrumentKeys().filter((k) => k.market === "BYMA");
const adrKeys = demoInstrumentKeys().filter((k) => k.market === "EXTERIOR");
const SYMBOLS = keys.map((k) => k.symbol);
const load = (asOfUtc = TERMINAL_AS_OF_UTC) =>
  buildTerminalModel(
    createDemoProvider({ seed: TERMINAL_SEED, asOfUtc }),
    keys,
    parseParams({}, SYMBOLS, "DEMOINDICE"),
    adrKeys,
  );

test("plazo: el de la clave de cada instrumento; el índice no tiene plazo", async () => {
  const m = await load();
  for (const row of m.rows) {
    const key = keys.find((k) => k.symbol === row.symbol);
    assert.ok(key);
    const expected =
      row.assetClass === "index" ? "sin plazo" : key.settlement === "OTHER" ? "otro plazo" : key.settlement;
    assert.equal(row.settlementLabel, expected, row.symbol);
  }
  const index = keys.find((k) => k.symbol === "DEMOINDICE");
  assert.ok(index);
  assert.equal(settlementLabel(index, "index"), "sin plazo");
  assert.equal(settlementLabel({ ...index, settlement: "OTHER" }, "equity"), "otro plazo");
});

test("amplitud: suben, bajan y sin cambio, sin el índice, coherente con las variaciones del día", async () => {
  const m = await load();
  const changes = m.rows.filter((r) => r.assetClass !== "index").map((r) => r.changePct);
  const known = changes.filter((c): c is number => c !== null);
  assert.equal(m.breadth.up, known.filter((c) => c > 0).length);
  assert.equal(m.breadth.down, known.filter((c) => c < 0).length);
  assert.equal(m.breadth.up + m.breadth.down + m.breadth.unchanged, m.breadth.total);
  assert.equal(m.breadth.total, 9);
  assert.equal(
    m.breadth.label,
    `Amplitud del día: ${String(m.breadth.up)} suben · ${String(m.breadth.down)} bajan · ${String(m.breadth.unchanged)} sin cambio (9 especies, sin el índice)`,
  );
});

test("estado de la rueda: abierta a las 15:30 y cerrada a las 18:00 (hora local), con el horario del proveedor", async () => {
  const open = await load();
  assert.equal(open.session.open, true);
  assert.equal(open.session.label, "Rueda DEMO abierta (simulada) · de 11:00 a 17:00");
  const closed = await load("2026-10-20T21:00:00.000Z");
  assert.equal(closed.session.open, false);
  assert.equal(closed.session.label, "Rueda DEMO cerrada (simulada) · de 11:00 a 17:00");
});

test("estado de la rueda en los bordes: apertura y su primer minuto, cierre, día inhábil y cruce de fecha UTC", async () => {
  const cases: [string, boolean, string][] = [
    ["2026-10-20T13:59:59.000Z", false, "Rueda DEMO cerrada (simulada) · de 11:00 a 17:00"],
    ["2026-10-20T14:00:00.000Z", true, "Rueda DEMO abierta (simulada) · de 11:00 a 17:00"],
    ["2026-10-20T14:00:30.000Z", true, "Rueda DEMO abierta (simulada) · de 11:00 a 17:00"],
    ["2026-10-20T19:59:59.000Z", true, "Rueda DEMO abierta (simulada) · de 11:00 a 17:00"],
    ["2026-10-20T20:00:00.000Z", false, "Rueda DEMO cerrada (simulada) · de 11:00 a 17:00"],
    // Sábado 24/10/2026, en el horario de una rueda: no hay rueda.
    ["2026-10-24T15:00:00.000Z", false, "Sin rueda DEMO hoy (simulada): no es día hábil"],
    // De 21:00 a 24:00 en Buenos Aires la fecha UTC ya es la del día siguiente: manda la fecha local.
    // Viernes 23/10 a las 21:30 (sábado en UTC): día hábil, rueda cerrada.
    ["2026-10-24T00:30:00.000Z", false, "Rueda DEMO cerrada (simulada) · de 11:00 a 17:00"],
    // Domingo 25/10 a las 21:30 (lunes en UTC): no es día hábil.
    ["2026-10-26T00:30:00.000Z", false, "Sin rueda DEMO hoy (simulada): no es día hábil"],
    // Lunes 26/10 a las 23:59:59 (martes en UTC): día hábil, rueda cerrada.
    ["2026-10-27T02:59:59.000Z", false, "Rueda DEMO cerrada (simulada) · de 11:00 a 17:00"],
  ];
  for (const [asOfUtc, open, label] of cases) {
    const m = await load(asOfUtc);
    assert.equal(m.session.open, open, asOfUtc);
    assert.equal(m.session.label, label, asOfUtc);
  }
});
