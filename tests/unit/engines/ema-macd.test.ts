/**
 * EMA y MACD (TAREA-10, historia B5 de Etapa 1): "Indicadores probados contra series de referencia".
 * Tres referencias: casos cerrados (serie constante y lineal), un caso calculado a mano y una implementación
 * independiente (suma ponderada, no recurrencia) sobre una serie DEMO larga.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoProvider, demoInstrumentKeys } from "../../../src/adapters/demo/index.ts";
import { ema, macd } from "../../../src/engines/indicators.ts";

const close = (a: number | null | undefined, b: number, eps = 1e-9) => {
  assert.ok(a !== null && a !== undefined, "se esperaba un número");
  assert.ok(Math.abs(a - b) <= eps * Math.max(1, Math.abs(b)), `${String(a)} no está cerca de ${String(b)}`);
};

/**
 * EMA por suma ponderada, sin recurrencia: semilla = media de los primeros `period` valores, y para t ≥ period
 * EMA_t = (1−α)^(t−period+1)·semilla + Σ_{k=period}^{t} α·(1−α)^(t−k)·x_k.
 */
function referenceEma(values: readonly number[], period: number): (number | null)[] {
  const alpha = 2 / (period + 1);
  const seed = values.slice(0, period).reduce((s, v) => s + v, 0) / period;
  return values.map((_, t) => {
    if (t < period - 1) return null;
    let acc = (1 - alpha) ** (t - period + 1) * seed;
    for (let k = period; k <= t; k++) acc += alpha * (1 - alpha) ** (t - k) * (values[k] ?? 0);
    return acc;
  });
}

test("ema: serie constante da la constante desde la semilla", () => {
  const out = ema(Array<number>(30).fill(7.5), 9);
  assert.deepEqual(out.slice(0, 8), Array<null>(8).fill(null));
  for (const v of out.slice(8)) close(v, 7.5);
});

test("ema: en una serie lineal, el retraso es exactamente b·(period−1)/2 desde la semilla", () => {
  // x_t = 10 + 2t. Con semilla de media simple, EMA_t = x_t − b·(1−α)/α = x_t − b·(period−1)/2.
  const xs = Array.from({ length: 400 }, (_, t) => 10 + 2 * t);
  for (const period of [9, 50, 200]) {
    const out = ema(xs, period);
    assert.equal(out[period - 2] ?? null, null, `period ${String(period)}`);
    for (let t = period - 1; t < xs.length; t++) close(out[t], (xs[t] ?? 0) - (2 * (period - 1)) / 2);
  }
});

test("ema: caso calculado a mano (período 3, α = 0,5)", () => {
  // Semilla (10 + 11 + 13) / 3 = 11,3333; luego 11,3333 + 0,5·(12 − 11,3333) = 11,6667;
  // 11,6667 + 0,5·(15 − 11,6667) = 13,3333; 13,3333 + 0,5·(14 − 13,3333) = 13,6667.
  const out = ema([10, 11, 13, 12, 15, 14], 3);
  assert.equal(out[0], null);
  assert.equal(out[1], null);
  close(out[2], 34 / 3);
  close(out[3], 35 / 3);
  close(out[4], 40 / 3);
  close(out[5], 41 / 3);
});

test("serie irregular con resultados fijados (aritmética racional exacta, fuera del motor)", () => {
  // Esperados calculados con Python `fractions.Fraction` (sin coma flotante), con la misma definición escrita en
  // la decisión 0011, y redondeados a 10 decimales. Tolerancia absoluta 1e-9.
  const xs = [22.27, 22.19, 22.08, 22.17, 22.18, 22.13, 22.23, 22.43, 22.24, 22.29, 22.15, 22.39];
  const ema5 = [
    22.178, 22.162, 22.1846666667, 22.2664444444, 22.2576296296, 22.2684197531, 22.2289465021, 22.2826310014,
  ];
  const got = ema(xs, 5);
  assert.deepEqual(got.slice(0, 4), [null, null, null, null]);
  ema5.forEach((v, i) => {
    close(got[i + 4], v);
  });

  // MACD (3, 6, 4): la línea desde la barra 6, la señal y el histograma desde la 9 (contando desde 1).
  const ys = [
    10.5, 11.2, 10.8, 11.9, 12.4, 12.1, 11.6, 12.8, 13.3, 12.9, 13.7, 14.1, 13.2, 12.6, 13.0, 13.9, 14.4, 14.0, 15.1,
    14.7,
  ];
  const line = [
    0.5083333333, 0.2791666667, 0.4145833333, 0.5108630952, 0.3865539966, 0.4583644619, 0.5042447049, 0.2557384053,
    0.001880669, -0.0033371896, 0.1881331737, 0.3367821358, 0.2560450314, 0.4263467754, 0.3405478589,
  ];
  const signal = [
    0.4282366071, 0.4115635629, 0.4302839225, 0.4598682355, 0.3782163034, 0.2276820496, 0.1352743539, 0.1564178819,
    0.2285635834, 0.2395561626, 0.3142724077, 0.3247825882,
  ];
  const histogram = [
    0.0826264881, -0.0250095663, 0.0280805394, 0.0443764694, -0.1224778981, -0.2258013807, -0.1386115435, 0.0317152919,
    0.1082185524, 0.0164888688, 0.1120743676, 0.0157652707,
  ];
  const m = macd(ys, 3, 6, 4);
  assert.equal(
    m.line.findIndex((v) => v !== null),
    5,
  );
  assert.equal(
    m.signal.findIndex((v) => v !== null),
    8,
  );
  line.forEach((v, i) => {
    close(m.line[i + 5], v);
  });
  signal.forEach((v, i) => {
    close(m.signal[i + 8], v);
  });
  histogram.forEach((v, i) => {
    close(m.histogram[i + 8], v);
  });
  // Semilla de la señal: media simple de los 4 primeros valores de la línea.
  close(m.signal[8], (0.5083333333 + 0.2791666667 + 0.4145833333 + 0.5108630952) / 4);
});

test("ema y macd: iguales a una implementación independiente sobre 1500 ruedas DEMO", async () => {
  const provider = createDemoProvider({ seed: 42, asOfUtc: "2026-10-20T18:30:00.000Z" });
  const key = demoInstrumentKeys().find((k) => k.symbol === "DEMOALFA");
  assert.ok(key);
  const { bars } = await provider.getBars(key, "1D", "2020-01-01T00:00:00.000Z", "2026-10-20T00:00:00.000Z");
  const closes = bars.map((b) => b.c);
  assert.ok(closes.length > 1500);
  for (const period of [9, 12, 26, 50, 200]) {
    const got = ema(closes, period);
    const want = referenceEma(closes, period);
    assert.equal(got.length, want.length);
    want.forEach((w, i) => {
      if (w === null) assert.equal(got[i], null);
      else close(got[i], w);
    });
  }
  // MACD: línea = EMA12 − EMA26; señal = EMA9 de la línea desde su primer valor; histograma = línea − señal.
  const m = macd(closes);
  const e12 = referenceEma(closes, 12);
  const e26 = referenceEma(closes, 26);
  const lineRef = closes.map((_, i) => (i < 25 ? null : (e12[i] ?? 0) - (e26[i] ?? 0)));
  const signalTail = referenceEma(lineRef.slice(25) as number[], 9);
  for (let i = 0; i < closes.length; i++) {
    const l = lineRef[i] ?? null;
    if (l === null) assert.equal(m.line[i], null);
    else close(m.line[i], l);
    const s = i < 25 ? null : (signalTail[i - 25] ?? null);
    if (s === null) {
      assert.equal(m.signal[i], null, `señal en ${String(i)}`);
      assert.equal(m.histogram[i], null);
    } else {
      close(m.signal[i], s);
      close(m.histogram[i], (l ?? 0) - s);
    }
  }
  // Primeros valores: línea en la posición 25 y señal en la 33 (9 valores de línea).
  assert.equal(
    m.line.findIndex((v) => v !== null),
    25,
  );
  assert.equal(
    m.signal.findIndex((v) => v !== null),
    33,
  );
});

test("macd: serie constante da 0 y serie lineal da una línea constante de 7·b y un histograma de 0", () => {
  const flat = macd(Array<number>(60).fill(100));
  for (let i = 33; i < 60; i++) {
    close(flat.line[i], 0);
    close(flat.signal[i], 0);
    close(flat.histogram[i], 0);
  }
  // EMA12 = x − 5,5·b y EMA26 = x − 12,5·b: la línea vale 7·b.
  const lin = macd(Array.from({ length: 80 }, (_, t) => 50 + 3 * t));
  for (let i = 25; i < 80; i++) close(lin.line[i], 21);
  for (let i = 33; i < 80; i++) close(lin.histogram[i], 0);
});

test("ema: períodos insuficientes, inválidos y discontinuidades sin rellenar con 0", () => {
  assert.deepEqual(ema([1, 2], 3), [null, null]);
  assert.deepEqual(ema([], 3), []);
  for (const bad of [0, -1, 2.5, Number.NaN]) assert.deepEqual(ema([1, 2, 3], bad), [null, null, null]);
  // Un hueco corta la serie: la media se vuelve a sembrar con los 2 valores siguientes.
  const out = ema([1, 3, null, 5, 7, 9], 2);
  close(out[1], 2);
  assert.equal(out[2], null);
  assert.equal(out[3], null);
  close(out[4], 6);
  close(out[5], 6 + (2 / 3) * (9 - 6));
  const nan = ema([1, 3, Number.NaN, Number.POSITIVE_INFINITY, 5, 7], 2);
  assert.deepEqual(nan.slice(2, 5), [null, null, null]);
  close(nan[5], 6);
  // MACD con menos de 26 cierres: todo null.
  const short = macd(Array.from({ length: 25 }, (_, i) => i + 1));
  assert.ok([...short.line, ...short.signal, ...short.histogram].every((v) => v === null));
});

test("macd: un período inválido en cualquiera de los tres parámetros anula toda la salida", () => {
  const closes = Array.from({ length: 60 }, (_, i) => i + 1);
  const bad = [0, -1, 2.5, Number.NaN, Number.POSITIVE_INFINITY];
  for (const b of bad) {
    for (const args of [
      [b, 26, 9],
      [12, b, 9],
      [12, 26, b],
    ] as const) {
      const m = macd(closes, ...args);
      assert.equal(m.line.length, 60);
      assert.ok(
        [...m.line, ...m.signal, ...m.histogram].every((v) => v === null),
        `macd(${args.map(String).join(", ")})`,
      );
    }
  }
});

test("macd: un corte reinicia línea, señal e histograma, que vuelven con datos posteriores al corte", () => {
  const xs: (number | null)[] = Array.from({ length: 140 }, (_, i) => 100 + Math.sin(i / 5) * 4 + i * 0.05);
  xs[40] = null;
  const m = macd(xs);
  const after = macd(xs.slice(41));
  // Antes del corte, como sin él.
  const before = macd(xs.slice(0, 40));
  for (let i = 0; i < 40; i++) assert.equal(m.line[i], before.line[i]);
  // En el corte y hasta volver a sembrar: null. La línea vuelve en 41 + 25 y la señal en 41 + 33.
  for (let i = 40; i < 66; i++) assert.equal(m.line[i], null, `línea ${String(i)}`);
  for (let i = 40; i < 74; i++) {
    assert.equal(m.signal[i], null, `señal ${String(i)}`);
    assert.equal(m.histogram[i], null, `histograma ${String(i)}`);
  }
  assert.notEqual(m.line[66], null);
  assert.notEqual(m.signal[74], null);
  // Después, igual al MACD de la serie que empieza en el corte.
  for (let i = 41; i < 140; i++) {
    assert.equal(m.line[i], after.line[i - 41]);
    assert.equal(m.signal[i], after.signal[i - 41]);
    assert.equal(m.histogram[i], after.histogram[i - 41]);
  }
});
