// Motores de la TAREA-07: brecha, conversión a USD CCL, agregación semanal, ADR, sectores y riesgo país.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ADR_THRESHOLD_PCT, adrDeviations, adrReading, impliedCcl } from "../../../src/engines/adr.ts";
import { countryRiskStats } from "../../../src/engines/country-risk.ts";
import {
  aggregateBy,
  convertToUsd,
  gapPct,
  latestAtOrBefore,
  toUsd,
  type DatedValue,
} from "../../../src/engines/fx.ts";
import { sectorChanges } from "../../../src/engines/sectors.ts";

const close = (dateLocal: string, value: number): DatedValue => ({
  dateLocal,
  atUtc: `${dateLocal}T20:00:00.000Z`,
  value,
});
const CCL = [close("2026-10-15", 1000), close("2026-10-16", 1010), close("2026-10-19", 1020)];
const openOf = (t: string): number => Date.parse(`${t.slice(0, 10)}T14:00:00.000Z`);
const bar = (t: string, price: number, v = 7) => ({ t, o: price, h: price + 10, l: price - 10, c: price, v });

test("latestAtOrBefore: el último publicado hasta el instante, incluido el borde exacto", () => {
  assert.equal(latestAtOrBefore(CCL, Date.parse("2026-10-15T19:59:59.999Z")), null);
  assert.equal(latestAtOrBefore(CCL, Date.parse("2026-10-15T20:00:00.000Z"))?.dateLocal, "2026-10-15");
  assert.equal(latestAtOrBefore(CCL, Date.parse("2026-10-19T14:00:00.000Z"))?.dateLocal, "2026-10-16");
  assert.equal(latestAtOrBefore(CCL, Date.parse("2026-10-20T14:00:00.000Z"))?.dateLocal, "2026-10-19");
  assert.equal(latestAtOrBefore([], Date.parse("2026-10-20T14:00:00.000Z")), null);
});

test("convertToUsd: cada rueda usa el CCL del cierre anterior a su apertura, nunca uno posterior", () => {
  const points = [
    bar("2026-10-15T14:00:00.000Z", 2000), // sin CCL previo a su apertura: se omite
    bar("2026-10-16T14:00:00.000Z", 2020),
    bar("2026-10-19T15:30:00.000Z", 2040), // intradiaria del lunes: CCL del viernes 16
    bar("2026-10-20T14:00:00.000Z", 2060), // rueda en curso: CCL del 19, publicado antes de abrir
  ];
  const r = convertToUsd(points, CCL, openOf);
  assert.equal(r.dropped, 1);
  assert.deepEqual(
    r.rates.map((x) => x.dateLocal),
    ["2026-10-15", "2026-10-16", "2026-10-19"],
  );
  assert.deepEqual(
    r.points.map((p) => p.c),
    [2020 / 1000, 2040 / 1010, 2060 / 1020],
  );
  const first = r.points[0];
  assert.ok(first);
  assert.equal(first.h, 2030 / 1000);
  assert.equal(first.l, 2010 / 1000);
  assert.equal(first.v, 7, "el volumen conserva su unidad");
  for (const [i, p] of r.points.entries()) {
    const rate = r.rates[i];
    assert.ok(rate);
    assert.ok(Date.parse(rate.atUtc) <= openOf(p.t), "CCL posterior a la apertura de la rueda");
  }
});

test("convertToUsd sin CCL: omite todo, no rellena con cero", () => {
  const r = convertToUsd([bar("2026-10-20T14:00:00.000Z", 100)], [], openOf);
  assert.deepEqual(r.points, []);
  assert.equal(r.dropped, 1);
});

test("aggregateBy: convierte primero y agrega después (semana con dos CCL distintos)", () => {
  const days = [bar("2026-10-15T14:00:00.000Z", 2000), bar("2026-10-16T14:00:00.000Z", 2020)].map((p, i) => ({
    ...p,
    v: 10 + i,
  }));
  const ccl = [close("2026-10-14", 1000), close("2026-10-15", 1010)];
  const converted = convertToUsd(days, ccl, openOf).points;
  const [week] = aggregateBy(converted, () => "2026-10-12T14:00:00.000Z");
  assert.ok(week);
  assert.equal(week.t, "2026-10-12T14:00:00.000Z");
  assert.equal(week.o, 2000 / 1000);
  assert.equal(week.c, 2020 / 1010);
  assert.equal(week.h, Math.max(2010 / 1000, 2030 / 1010));
  assert.equal(week.l, Math.min(1990 / 1000, 2010 / 1010));
  assert.equal(week.v, 21);
  // Agregar en pesos y convertir el total con un solo CCL daría otro cierre.
  assert.notEqual(week.c, 2020 / 1000);
});

test("gapPct y toUsd: null si falta un dato o no es positivo", () => {
  assert.equal(gapPct(1100, 1000), 10.000000000000009);
  assert.equal(gapPct(null, 1000), null);
  assert.equal(gapPct(1100, 0), null);
  assert.equal(toUsd(2000, 1000), 2);
  assert.equal(toUsd(2000, null), null);
  assert.equal(toUsd(2000, 0), null);
  assert.equal(toUsd(null, 1000), null);
});

test("ADR: CCL implícito, desvío contra el promedio y lectura con umbral de ±0,3 %", () => {
  assert.equal(impliedCcl(155.43, 100, 12.4), (155.43 * 100) / 12.4);
  assert.equal(impliedCcl(155.43, 100, 0), null);
  assert.equal(impliedCcl(null, 100, 12.4), null);
  const { average, deviationsPct } = adrDeviations([1000, 1010, null, 990]);
  assert.equal(average, 1000);
  assert.deepEqual(deviationsPct, [0, 1.0000000000000009, null, -1.0000000000000009]);
  assert.deepEqual(adrDeviations([null]), { average: null, deviationsPct: [null] });
  assert.equal(ADR_THRESHOLD_PCT, 0.3);
  assert.equal(adrReading(0.31), "above");
  assert.equal(adrReading(-0.31), "below");
  assert.equal(adrReading(0.3), "inline");
  assert.equal(adrReading(-0.3), "inline");
  assert.equal(adrReading(null), null);
});

test("sectores: ponderados por monto; sin monto o sin variación no pesan; sector vacío queda null", () => {
  const r = sectorChanges([
    { sectorId: "e", name: "Energía", symbol: "B", changePct: 2, turnover: 300 },
    { sectorId: "e", name: "Energía", symbol: "G", changePct: -1, turnover: 100 },
    { sectorId: "f", name: "Finanzas", symbol: "A", changePct: 1, turnover: 0 },
    { sectorId: "t", name: "Tecnología", symbol: "D", changePct: null, turnover: 50 },
    { sectorId: "t", name: "Tecnología", symbol: "E", changePct: 3, turnover: 50 },
  ]);
  assert.deepEqual(
    r.map((s) => [s.sectorId, s.changePct, s.turnover, s.members, s.excluded]),
    [
      ["t", 3, 50, ["E"], ["D"]],
      ["e", 1.25, 400, ["B", "G"], []],
      ["f", null, 0, [], ["A"]],
    ],
  );
});

test("riesgo país: último, cambio en pb, valor de hace 252 ruedas y extremos, con sus fechas", () => {
  const points = Array.from({ length: 300 }, (_, i) => ({
    dateLocal: `d${String(i).padStart(3, "0")}`,
    value: 500 + i,
  }));
  points[100] = { dateLocal: "d100", value: 400 };
  const s = countryRiskStats(points);
  assert.deepEqual(s.last, { dateLocal: "d299", value: 799 });
  assert.equal(s.changeBps, 1);
  assert.deepEqual(s.windowAgo, { dateLocal: "d047", value: 547 });
  assert.deepEqual(s.min, { dateLocal: "d100", value: 400 });
  assert.deepEqual(s.max, { dateLocal: "d299", value: 799 });
  const short = countryRiskStats([{ dateLocal: "a", value: 1 }]);
  assert.equal(short.changeBps, null);
  assert.equal(short.windowAgo, null);
  assert.deepEqual(countryRiskStats([]), {
    last: null,
    previous: null,
    changeBps: null,
    windowAgo: null,
    min: null,
    max: null,
  });
});
