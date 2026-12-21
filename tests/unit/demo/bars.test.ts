import { test } from "node:test";
import assert from "node:assert/strict";
import { DEMO_EPOCH_UTC } from "../../../src/adapters/demo/index.ts";
import type { Bar, InstrumentKey, Resolution } from "../../../src/domain/contracts.ts";
import {
  AS_OF,
  DAY_MS,
  HOUR_MS,
  MINUTE_MS,
  ISO_UTC_MS,
  aggregate,
  allKeys,
  assertProvenance,
  at,
  barEndMs,
  hasTwoDecimals,
  iso,
  keyOfClass,
  last,
  ms,
  provider,
} from "./helpers.ts";

/**
 * Rangos que garantizan al menos 1000 barras por resolución con asOfUtc = martes 2026-10-20 18:30Z:
 * - 1m: miércoles 14 a martes 20 (4 días completos + 270 barras) = 1710.
 * - 5m: lunes 28/09 a martes 20/10 (16 días completos + 54 barras) = 1206.
 * - 1D: desde 2021 (unos 5,8 años de días hábiles) ≈ 1514.
 * - 1W: desde la época (lunes 2000-01-03) ≈ 1397.
 */
const RANGES: Record<Resolution, [string, string]> = {
  "1m": ["2026-10-14T00:00:00.000Z", AS_OF],
  "5m": ["2026-09-28T00:00:00.000Z", AS_OF],
  "1D": ["2021-01-01T00:00:00.000Z", AS_OF],
  "1W": [DEMO_EPOCH_UTC, AS_OF],
};
const RESOLUTIONS: Resolution[] = ["1m", "5m", "1D", "1W"];

const isWeekday = (t: number): boolean => {
  const d = new Date(t).getUTCDay();
  return d >= 1 && d <= 5;
};

const checkBars = (
  key: InstrumentKey,
  resolution: Resolution,
  bars: readonly Bar[],
  from: string,
  isIndex: boolean,
) => {
  const label = `${key.instrumentId} ${resolution}`;
  const asOf = ms(AS_OF);
  const fromMs = ms(from);
  const ids = new Set<string>();
  let prev = -Infinity;
  for (const b of bars) {
    assert.match(b.startUtc, ISO_UTC_MS, `${label}: startUtc ${b.startUtc}`);
    const start = ms(b.startUtc);
    assert.equal(iso(start), b.startUtc, `${label}: startUtc no canónico`);
    assert.ok(start > prev, `${label}: orden no ascendente en ${b.startUtc}`);
    prev = start;
    assert.ok(start >= fromMs, `${label}: barra antes de fromUtc`);
    assert.ok(barEndMs(resolution, b.startUtc) <= asOf, `${label}: barra incompleta o futura ${b.startUtc}`);

    assert.equal(b.barId, `${key.instrumentId}:${resolution}:${b.startUtc}`, `${label}: barId`);
    assert.ok(!ids.has(b.barId), `${label}: barId repetido ${b.barId}`);
    ids.add(b.barId);

    for (const x of [b.o, b.h, b.l, b.c]) {
      assert.ok(x > 0, `${label}: precio no positivo en ${b.startUtc}`);
      assert.ok(hasTwoDecimals(x), `${label}: precio ${String(x)} sin 2 decimales en ${b.startUtc}`);
    }
    assert.ok(b.l <= Math.min(b.o, b.c), `${label}: l > min(o, c) en ${b.startUtc}`);
    assert.ok(Math.max(b.o, b.c) <= b.h, `${label}: max(o, c) > h en ${b.startUtc}`);
    assert.ok(Number.isInteger(b.v) && b.v >= 0, `${label}: v inválido en ${b.startUtc}`);
    if (isIndex) assert.equal(b.v, 0, `${label}: un índice tiene v = 0`);

    // Horario de comienzo por resolución.
    const d = new Date(start);
    assert.ok(isWeekday(start), `${label}: barra en fin de semana ${b.startUtc}`);
    assert.equal(d.getUTCSeconds(), 0);
    assert.equal(d.getUTCMilliseconds(), 0);
    if (resolution === "1m" || resolution === "5m") {
      assert.ok(d.getUTCHours() >= 14 && d.getUTCHours() < 20, `${label}: fuera de sesión ${b.startUtc}`);
      if (resolution === "5m") assert.equal(d.getUTCMinutes() % 5, 0, `${label}: 5m desalineada ${b.startUtc}`);
    } else {
      assert.equal(d.getUTCHours(), 14, `${label}: no comienza a las 14:00Z`);
      assert.equal(d.getUTCMinutes(), 0, `${label}: no comienza a las 14:00Z`);
      if (resolution === "1W") assert.equal(d.getUTCDay(), 1, `${label}: 1W no comienza en lunes`);
    }
  }
};

test("invariantes OHLC, formato, barId, orden y nada posterior a asOfUtc: ≥1000 barras por resolución", async () => {
  const p = provider();
  const metas = await p.listInstruments({});
  for (const resolution of RESOLUTIONS) {
    const [from, to] = RANGES[resolution];
    for (const key of allKeys()) {
      const meta = metas.find((m) => m.instrumentId === key.instrumentId);
      assert.ok(meta);
      const { bars, provenance } = await p.getBars(key, resolution, from, to);
      assert.ok(bars.length >= 1000, `${key.instrumentId} ${resolution}: solo ${String(bars.length)} barras`);
      checkBars(key, resolution, bars, from, meta.assetClass === "index");
      assertProvenance(provenance);
    }
  }
});

test("conteos exactos por día y por rango", async () => {
  const p = provider();
  const key = await keyOfClass(p, "equity");
  // 4 días hábiles completos + martes hasta 18:30 (270 de 1m, 54 de 5m).
  assert.equal((await p.getBars(key, "1m", ...RANGES["1m"])).bars.length, 4 * 360 + 270);
  assert.equal((await p.getBars(key, "5m", ...RANGES["5m"])).bars.length, 16 * 72 + 54);
});

test("intradiarias: 360 de 1m y 72 de 5m por día completo, de 14:00 a 19:59 / 19:55", async () => {
  const p = provider();
  const key = await keyOfClass(p, "equity");
  const day = "2026-10-19"; // lunes completo
  const m1 = (await p.getBars(key, "1m", `${day}T00:00:00.000Z`, "2026-10-20T00:00:00.000Z")).bars;
  assert.equal(m1.length, 360);
  assert.equal(at(m1, 0).startUtc, `${day}T14:00:00.000Z`);
  assert.equal(last(m1).startUtc, `${day}T19:59:00.000Z`);
  for (let i = 1; i < m1.length; i++) assert.equal(ms(at(m1, i).startUtc) - ms(at(m1, i - 1).startUtc), MINUTE_MS);

  const m5 = (await p.getBars(key, "5m", `${day}T00:00:00.000Z`, "2026-10-20T00:00:00.000Z")).bars;
  assert.equal(m5.length, 72);
  assert.equal(at(m5, 0).startUtc, `${day}T14:00:00.000Z`);
  assert.equal(last(m5).startUtc, `${day}T19:55:00.000Z`);
  for (let i = 1; i < m5.length; i++) assert.equal(ms(at(m5, i).startUtc) - ms(at(m5, i - 1).startUtc), 5 * MINUTE_MS);
});

test("fin de semana: sin barras intradiarias ni diarias", async () => {
  const p = provider();
  const key = await keyOfClass(p, "equity");
  const from = "2026-10-17T00:00:00.000Z"; // sábado
  const to = "2026-10-19T00:00:00.000Z"; // lunes 00:00
  for (const resolution of ["1m", "5m", "1D", "1W"] as const) {
    assert.deepEqual((await p.getBars(key, resolution, from, to)).bars, [], resolution);
  }
});

test("1D: un día hábil por barra a las 14:00Z, sin huecos; 1W: lunes consecutivos", async () => {
  const p = provider();
  const key = await keyOfClass(p, "equity");
  const daily = (await p.getBars(key, "1D", "2026-01-01T00:00:00.000Z", AS_OF)).bars;
  for (let i = 1; i < daily.length; i++) {
    const a = ms(at(daily, i - 1).startUtc);
    const b = ms(at(daily, i).startUtc);
    const gap = new Date(a).getUTCDay() === 5 ? 3 * DAY_MS : DAY_MS;
    assert.equal(b - a, gap, `hueco entre ${at(daily, i - 1).startUtc} y ${at(daily, i).startUtc}`);
  }
  assert.equal(at(daily, 0).startUtc, "2026-01-01T14:00:00.000Z"); // jueves
  assert.equal(last(daily).startUtc, "2026-10-19T14:00:00.000Z"); // el martes 20 no está completo

  const weekly = (await p.getBars(key, "1W", "2026-01-01T00:00:00.000Z", AS_OF)).bars;
  for (let i = 1; i < weekly.length; i++) {
    assert.equal(ms(at(weekly, i).startUtc) - ms(at(weekly, i - 1).startUtc), 7 * DAY_MS);
  }
  assert.equal(at(weekly, 0).startUtc, "2026-01-05T14:00:00.000Z");
  assert.equal(last(weekly).startUtc, "2026-10-12T14:00:00.000Z"); // la semana del 19 no está completa
});

test("la primera barra del dataset está en la época; antes no hay barras", async () => {
  const p = provider();
  const key = await keyOfClass(p, "equity");
  const before = await p.getBars(key, "1D", "1999-01-01T00:00:00.000Z", DEMO_EPOCH_UTC);
  assert.deepEqual(before.bars, []);
  const first = (await p.getBars(key, "1D", "1999-01-01T00:00:00.000Z", "2000-01-10T00:00:00.000Z")).bars;
  assert.equal(at(first, 0).startUtc, "2000-01-03T14:00:00.000Z");
  assert.equal(first.length, 5);
  const firstWeek = (await p.getBars(key, "1W", "1999-01-01T00:00:00.000Z", "2000-01-10T00:00:00.000Z")).bars;
  assert.deepEqual(
    firstWeek.map((b) => b.startUtc),
    ["2000-01-03T14:00:00.000Z"],
  );
});

test("rango: fromUtc ≤ startUtc < toUtc, vacío si fromUtc === toUtc, y nada después de asOfUtc", async () => {
  const p = provider();
  const key = await keyOfClass(p, "equity");
  const r = (await p.getBars(key, "1m", "2026-10-19T15:00:00.000Z", "2026-10-19T15:10:00.000Z")).bars;
  assert.equal(r.length, 10);
  assert.equal(at(r, 0).startUtc, "2026-10-19T15:00:00.000Z");
  assert.equal(last(r).startUtc, "2026-10-19T15:09:00.000Z");

  assert.deepEqual((await p.getBars(key, "1m", "2026-10-19T15:00:00.000Z", "2026-10-19T15:00:00.000Z")).bars, []);

  // toUtc en el futuro: la última barra de 1m termina exactamente en asOfUtc.
  const tail = (await p.getBars(key, "1m", "2026-10-20T00:00:00.000Z", "2027-01-01T00:00:00.000Z")).bars;
  assert.equal(tail.length, 270);
  assert.equal(last(tail).startUtc, "2026-10-20T18:29:00.000Z");
  const tail5 = (await p.getBars(key, "5m", "2026-10-20T00:00:00.000Z", "2027-01-01T00:00:00.000Z")).bars;
  assert.equal(last(tail5).startUtc, "2026-10-20T18:25:00.000Z");

  // asOfUtc a mitad de un minuto: la barra en curso no aparece.
  const mid = provider(42, "2026-10-20T18:30:59.999Z");
  const tailMid = (await mid.getBars(key, "1m", "2026-10-20T00:00:00.000Z", "2027-01-01T00:00:00.000Z")).bars;
  assert.equal(last(tailMid).startUtc, "2026-10-20T18:29:00.000Z");
  // Y cambiar asOfUtc no altera las barras ya cerradas.
  assert.deepEqual(tailMid, tail);
});

test("agregación: 5m, 1D y 1W coinciden con sus barras de 1m", async () => {
  const p = provider();
  for (const key of [await keyOfClass(p, "equity"), await keyOfClass(p, "index")]) {
    // Semana completa del lunes 12 al viernes 16 de octubre de 2026.
    const weekFrom = "2026-10-12T00:00:00.000Z";
    const weekTo = "2026-10-17T00:00:00.000Z";
    const m1 = (await p.getBars(key, "1m", weekFrom, weekTo)).bars;
    assert.equal(m1.length, 5 * 360);

    const daily = (await p.getBars(key, "1D", weekFrom, weekTo)).bars;
    assert.equal(daily.length, 5);
    for (const d of daily) {
      const start = ms(d.startUtc);
      const ofDay = m1.filter((b) => ms(b.startUtc) >= start && ms(b.startUtc) < start + 6 * HOUR_MS);
      assert.equal(ofDay.length, 360);
      assert.deepEqual({ o: d.o, h: d.h, l: d.l, c: d.c, v: d.v }, aggregate(ofDay), `1D ${d.startUtc}`);
    }

    const weekly = (await p.getBars(key, "1W", weekFrom, weekTo)).bars;
    assert.equal(weekly.length, 1);
    const w = at(weekly, 0);
    assert.deepEqual({ o: w.o, h: w.h, l: w.l, c: w.c, v: w.v }, aggregate(m1), "1W");

    const m5 = (await p.getBars(key, "5m", weekFrom, weekTo)).bars;
    assert.equal(m5.length, 5 * 72);
    for (const b of m5) {
      const start = ms(b.startUtc);
      const parts = m1.filter((x) => ms(x.startUtc) >= start && ms(x.startUtc) < start + 5 * MINUTE_MS);
      assert.equal(parts.length, 5);
      assert.deepEqual({ o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }, aggregate(parts), `5m ${b.startUtc}`);
    }
  }
});
