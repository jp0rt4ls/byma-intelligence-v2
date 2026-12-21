/**
 * Motor del radar (TAREA-12, B6): reglas versionadas, bordes, vencimiento, invalidación, validez de insumos y
 * trazabilidad. Series construidas a mano sobre el calendario de lunes a viernes.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { ema } from "../../../src/engines/indicators.ts";
import {
  evaluateSignals,
  fnv1a32,
  parameterHash,
  SIGNAL_RULES,
  weekdayCalendar,
  type SignalBar,
} from "../../../src/engines/signals.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const calendar = weekdayCalendar(6 * HOUR);

/** Barras en días hábiles seguidos desde el lunes 5/1/2015, a las 14:00 UTC. */
function makeBars(n: number, fn: (i: number) => Partial<SignalBar> = () => ({})): SignalBar[] {
  const bars: SignalBar[] = [];
  let day = Date.UTC(2015, 0, 5);
  for (let i = 0; i < n; i++) {
    while (new Date(day).getUTCDay() === 0 || new Date(day).getUTCDay() === 6) day += DAY;
    const t = new Date(day + 14 * HOUR).toISOString();
    bars.push({ id: `b${String(i)}`, t, o: 100, h: 100, l: 100, c: 100, v: 1000, ...fn(i) });
    day += DAY;
  }
  return bars;
}

/** Hora de referencia: una hora después del cierre de la barra `i`. */
const after = (bars: SignalBar[], i: number) => calendar.closeMs(bars[i]?.t ?? "") + HOUR;
const run = (bars: SignalBar[], asOfMs = after(bars, bars.length - 1), window = 5, qualityOk = true) =>
  evaluateSignals(bars, { qualityOk, asOfMs, calendar, window });

test("FNV-1a de 32 bits: vectores conocidos; parameterHash no depende del orden y cambia con los valores", () => {
  assert.equal(fnv1a32(""), "811c9dc5");
  assert.equal(fnv1a32("a"), "e40c292c");
  assert.equal(fnv1a32("foobar"), "bf9cf968");
  assert.equal(parameterHash({ b: 1, a: 2 }), parameterHash({ a: 2, b: 1 }));
  assert.notEqual(parameterHash({ a: 2 }), parameterHash({ a: 3 }));
  assert.equal(parameterHash({ a: 2, b: 1 }), fnv1a32('{"a":2,"b":1}'));
  // Las reglas tienen versión 1.0.0 y su minBars.
  assert.deepEqual(
    SIGNAL_RULES.map((r) => [r.ruleId, r.ruleVersion, r.minBars]),
    [
      ["ruptura", "1.0.0", 253],
      ["volumen-anormal", "1.0.0", 21],
      ["gap", "1.0.0", 2],
      ["cruce-ema", "1.0.0", 201],
    ],
  );
});

test("calendario: cierre a las 20:00 UTC, vencimiento en ruedas hábiles y ruedas seguidas", () => {
  const friday = "2026-10-16T14:00:00.000Z";
  assert.equal(new Date(calendar.closeMs(friday)).toISOString(), "2026-10-16T20:00:00.000Z");
  assert.equal(new Date(calendar.closeAfterMs(friday, 1)).toISOString(), "2026-10-19T20:00:00.000Z");
  assert.equal(new Date(calendar.closeAfterMs(friday, 5)).toISOString(), "2026-10-23T20:00:00.000Z");
  assert.equal(calendar.consecutive(friday, "2026-10-19T14:00:00.000Z"), true);
  assert.equal(calendar.consecutive(friday, "2026-10-20T14:00:00.000Z"), false);
});

test("ruptura: al alza y a la baja; la igualdad no cuenta; ventana de 253 barras", () => {
  const up = run(makeBars(260, (i) => (i === 259 ? { c: 101, h: 101 } : {})));
  const det = up.detections.filter((d) => d.ruleId === "ruptura");
  assert.equal(det.length, 1);
  assert.equal(det[0]?.direction, "alza");
  assert.equal(det[0].level, 100);
  assert.equal(det[0].barIndex, 259);
  assert.equal(det[0].inputFrom, 259 - 252);
  const equal = run(makeBars(260));
  assert.equal(equal.detections.filter((d) => d.ruleId === "ruptura").length, 0);
  const down = run(makeBars(260, (i) => (i === 259 ? { c: 99, l: 99 } : {})));
  assert.equal(down.detections.find((d) => d.ruleId === "ruptura")?.direction, "baja");
});

test("minBars: con 252 barras la ruptura no se evalúa y dice cuántas hay y cuántas pide", () => {
  const r = run(makeBars(252));
  const reason = r.notEvaluated.find((n) => n.ruleId === "ruptura" && n.barIndex === 251);
  assert.ok(reason);
  assert.equal(reason.reason, "faltan barras: hay 252 y la regla pide 253");
  assert.equal(reason.required, 253);
  assert.equal(reason.available, 252);
});

test("volumen anormal: 2 × promedio incluido, 1999 no; promedio 0 no se evalúa; sentido neutro", () => {
  const two = run(makeBars(30, (i) => (i === 29 ? { v: 2000 } : {})));
  const det = two.detections.find((d) => d.ruleId === "volumen-anormal");
  assert.ok(det);
  assert.equal(det.direction, "neutral");
  assert.equal(det.ratio, 2);
  assert.equal(det.level, 1000);
  const below = run(makeBars(30, (i) => (i === 29 ? { v: 1999 } : {})));
  assert.equal(below.detections.filter((d) => d.ruleId === "volumen-anormal").length, 0);
  const zero = run(makeBars(30, () => ({ v: 0 })));
  assert.ok(
    zero.notEvaluated.some(
      (n) => n.ruleId === "volumen-anormal" && n.reason === "el volumen promedio de las 20 barras anteriores es 0",
    ),
  );
});

test("gap: 2 % incluido al alza y a la baja; 1,99 % no", () => {
  const gap = (o: number) => run(makeBars(10, (i) => (i === 9 ? { o, h: Math.max(o, 100), l: Math.min(o, 100) } : {})));
  const up = gap(102).detections.find((d) => d.ruleId === "gap");
  assert.equal(up?.direction, "alza");
  assert.equal(up.level, 100);
  assert.ok(Math.abs((up.ratio ?? 0) - 0.02) < 1e-12);
  assert.equal(gap(98).detections.find((d) => d.ruleId === "gap")?.direction, "baja");
  assert.equal(gap(101.99).detections.filter((d) => d.ruleId === "gap").length, 0);
});

test("estado: activa antes del vencimiento, vencida desde el cierre exacto de D + 5", () => {
  const bars = makeBars(10, (i) => (i === 5 ? { o: 103, h: 103, c: 103 } : i > 5 ? { c: 103, h: 103 } : {}));
  // El gap del día 5 (+3 %) vence en el cierre de la rueda 10, que todavía no existe.
  const det = run(bars, after(bars, 9), 5).detections.find((d) => d.ruleId === "gap");
  assert.ok(det);
  const validUntil = calendar.closeAfterMs(bars[5]?.t ?? "", 5);
  assert.equal(det.validUntilMs, validUntil);
  assert.equal(det.detectedAtMs, calendar.closeMs(bars[5]?.t ?? ""));
  assert.equal(run(bars, validUntil - 1, 5).detections.find((d) => d.ruleId === "gap")?.status, "active");
  assert.equal(run(bars, validUntil, 5).detections.find((d) => d.ruleId === "gap")?.status, "expired");
});

test("invalidación: antes del vencimiento invalida; en el cierre del vencimiento ya no", () => {
  // Gap al alza en la barra 5 sobre el cierre 100; la barra 7 cierra en 100 (≤ nivel) → invalidada.
  const early = makeBars(12, (i) => (i === 5 ? { o: 103, h: 103, c: 103 } : i === 6 ? { c: 103, h: 103 } : {}));
  const inv = run(early, after(early, 11), 7).detections.find((d) => d.ruleId === "gap" && d.barIndex === 5);
  assert.equal(inv?.status, "invalidated");
  assert.equal(inv.invalidation?.barIndex, 7);
  // Si recién la barra 10 (= D + 5, el vencimiento) vuelve a 100, la señal queda vencida, no invalidada.
  const late = makeBars(12, (i) => (i >= 5 && i < 10 ? { o: i === 5 ? 103 : 103, h: 103, c: 103 } : {}));
  const exp = run(late, after(late, 11), 7).detections.find((d) => d.ruleId === "gap" && d.barIndex === 5);
  assert.equal(exp?.status, "expired");
  assert.equal(exp.invalidation, null);
});

test("cruce de EMA: 200 barras no alcanzan, 201 sí; igualdad no cruza; coincide con la semántica de lastCross", () => {
  assert.ok(
    run(makeBars(200)).notEvaluated.some(
      (n) => n.ruleId === "cruce-ema" && n.reason === "faltan barras: hay 200 y la regla pide 201",
    ),
  );
  assert.ok(!run(makeBars(201)).notEvaluated.some((n) => n.ruleId === "cruce-ema" && n.barIndex === 200));
  // Serie constante: la diferencia es 0 siempre; no hay cruce.
  assert.equal(run(makeBars(260), undefined, 60).detections.filter((d) => d.ruleId === "cruce-ema").length, 0);
  // Serie ondulada: cada detección coincide con un cálculo directo sobre las 201 barras que terminan en D.
  const bars = makeBars(420, (i) => {
    const c = 100 + 8 * Math.sin(i / 11);
    return { o: c, h: c + 1, l: c - 1, c };
  });
  const result = run(bars, undefined, 220);
  const expected: { d: number; dir: string }[] = [];
  for (let d = 200; d < bars.length; d++) {
    const closes = bars.slice(d - 200, d + 1).map((b) => b.c);
    const e9 = ema(closes, 9);
    const e50 = ema(closes, 50);
    const prev = (e9[199] ?? 0) - (e50[199] ?? 0);
    const cur = (e9[200] ?? 0) - (e50[200] ?? 0);
    if (d >= bars.length - 220) {
      if (prev <= 0 && cur > 0) expected.push({ d, dir: "alza" });
      else if (prev >= 0 && cur < 0) expected.push({ d, dir: "baja" });
    }
  }
  const got = result.detections
    .filter((x) => x.ruleId === "cruce-ema")
    .map((x) => ({ d: x.barIndex, dir: x.direction }));
  assert.ok(expected.length >= 2, "la serie tiene que cruzar");
  assert.deepEqual(got, expected);
  // La semilla está incluida en las barras usadas.
  assert.equal(result.detections.find((x) => x.ruleId === "cruce-ema")?.inputFrom, (expected[0]?.d ?? 0) - 200);
});

test("insumos inválidos: no finitos, precios no positivos, OHLC incoherente, volumen negativo, desorden y huecos", () => {
  const reasonFor = (bars: SignalBar[]) =>
    run(bars).notEvaluated.find((n) => n.ruleId === "gap" && n.barIndex === bars.length - 1)?.reason ?? "";
  assert.match(reasonFor(makeBars(5, (i) => (i === 3 ? { c: Number.NaN } : {}))), /no finitos/);
  assert.match(reasonFor(makeBars(5, (i) => (i === 4 ? { o: 0, l: 0 } : {}))), /no positivos/);
  assert.match(reasonFor(makeBars(5, (i) => (i === 4 ? { c: 105 } : {}))), /no es coherente/);
  assert.match(reasonFor(makeBars(5, (i) => (i === 4 ? { v: -1 } : {}))), /volumen negativo/);
  const dup = makeBars(5);
  const third = dup[3];
  assert.ok(third);
  dup[4] = { ...third, id: "dup" };
  assert.match(reasonFor(dup), /desordenadas o repetidas/);
  const holed = makeBars(6);
  holed.splice(4, 1);
  assert.match(reasonFor(holed), /hueco/);
});

test("calidad no «ok» y rueda sin cerrar: no se evalúa, y se dice por qué", () => {
  const bars = makeBars(30, (i) => (i === 29 ? { v: 5000 } : {}));
  const bad = run(bars, undefined, 5, false);
  assert.equal(bad.detections.length, 0);
  assert.ok(bad.notEvaluated.every((n) => n.reason === "la calidad de los datos no es «ok»"));
  // Sin anticipación: la última barra cierra después de la hora de referencia.
  const early = run(bars, calendar.closeMs(bars[29]?.t ?? "") - 1);
  assert.ok(early.notEvaluated.some((n) => n.barIndex === 29 && n.reason === "la rueda todavía no cerró"));
  assert.equal(early.detections.filter((d) => d.barIndex === 29).length, 0);
});

/** Diferencia EMA 9 − EMA 50 sobre las 201 barras que terminan en j (cálculo directo, para comparar). */
function fixedDiff(closes: readonly number[], j: number): number {
  const window = closes.slice(j - 200, j + 1);
  const e9 = ema(window, 9);
  const e50 = ema(window, 50);
  return (e9[200] ?? Number.NaN) - (e50[200] ?? Number.NaN);
}

test("cruce: la invalidación usa la misma ventana fija de 201 barras (caso de AUDITORIA-12)", () => {
  // Cierres [200, 199 × 100, 100,0297…, 99,9916…]: cruce al alza en la barra 200. En la 201 la ventana fija sigue
  // positiva (no hay cruce contrario); una ventana que creciera desde la detección daría negativo.
  const closes = [200, ...Array<number>(199).fill(100), 100.02970041588529, 99.99162419712025];
  const bars = makeBars(closes.length, (i) => {
    const c = closes[i] ?? 100;
    return { o: c, h: c, l: c, c };
  });
  assert.ok(fixedDiff(closes, 200) > 0);
  assert.ok(fixedDiff(closes, 201) > 0, "la ventana fija no cruza en D+1");
  const det = run(bars, undefined, 2).detections.find((d) => d.ruleId === "cruce-ema" && d.barIndex === 200);
  assert.equal(det?.direction, "alza");
  assert.equal(det.status, "active");
  assert.equal(det.invalidation, null);
});

test("cruce: un cruce contrario dentro de la ventana fija sí invalida", () => {
  // Plana, sube (cruce al alza) y cae fuerte (cruce a la baja) antes del vencimiento.
  const closes = [...Array<number>(240).fill(100), 104, 108, 90, 80, 80, 80];
  const bars = makeBars(closes.length, (i) => {
    const c = closes[i] ?? 100;
    return { o: c, h: c, l: c, c };
  });
  const up = closes.findIndex((_, j) => j >= 200 && fixedDiff(closes, j - 1) <= 0 && fixedDiff(closes, j) > 0);
  const down = closes.findIndex((_, j) => j > up && fixedDiff(closes, j - 1) >= 0 && fixedDiff(closes, j) < 0);
  assert.equal(up, 240);
  assert.ok(down > up && down <= up + 4, `cruce contrario en ${String(down)}`);
  const det = run(bars, undefined, 6).detections.find((d) => d.ruleId === "cruce-ema" && d.barIndex === up);
  assert.equal(det?.status, "invalidated");
  assert.equal(det.invalidation?.barIndex, down);
});

test("una barra defectuosa después de la detección: el estado no se resuelve y la señal no se publica", () => {
  // Gap al alza de 100 a 103 en la barra 5; la 6 tiene volumen NaN; la 7 vuelve a 100 (invalidaría).
  const bars = makeBars(9, (i) =>
    i === 5 ? { o: 103, h: 103, c: 103 } : i === 6 ? { c: 103, h: 103, v: Number.NaN } : {},
  );
  const r = run(bars, undefined, 9);
  assert.equal(r.detections.filter((d) => d.ruleId === "gap" && d.barIndex === 5).length, 0);
  const reason = r.notEvaluated.find((n) => n.ruleId === "gap" && n.barIndex === 5)?.reason ?? "";
  assert.match(reason, /^no se pudo resolver el estado de la señal: la barra .* no finitos$/, reason);
});
