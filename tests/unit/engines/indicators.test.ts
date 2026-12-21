import { test } from "node:test";
import assert from "node:assert/strict";
import { beta, lastCross, maxWithIndex, pctChange, rsi, sma, volumeRatio } from "../../../src/engines/indicators.ts";
import { rebase100 } from "../../../src/engines/rebase.ts";

const close = (a: number | null | undefined, b: number, eps = 1e-9) => {
  assert.ok(a !== null && a !== undefined, "se esperaba un número");
  assert.ok(Math.abs(a - b) <= eps, `${String(a)} no está cerca de ${String(b)}`);
};

test("sma: mismo largo y null hasta completar el período", () => {
  assert.deepEqual(sma([1, 2, 3, 4, 5], 3), [null, null, 2, 3, 4]);
  assert.deepEqual(sma([], 3), []);
  assert.deepEqual(sma([1, 2], 3), [null, null]);
  assert.deepEqual(sma([4], 1), [4]);
});

test("rsi: serie de referencia de Wilder (14 ruedas)", () => {
  // Serie clásica de "New Concepts in Technical Trading Systems" / StockCharts.
  const closes = [
    44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.0, 46.03,
    46.41, 46.22, 45.64,
  ];
  // RSI con los primeros 15 cierres: 70,46 (avg gain 0,2386, avg loss 0,0999).
  close(rsi(closes.slice(0, 15), 14), 70.464, 0.01);
  // Con suavizado de Wilder en los siguientes.
  close(rsi(closes.slice(0, 16), 14), 66.25, 0.01);
  close(rsi(closes, 14), 57.92, 0.05);
});

test("rsi: casos límite", () => {
  assert.equal(rsi([1, 2, 3], 14), null);
  assert.equal(
    rsi(
      Array.from({ length: 15 }, (_, i) => i + 1),
      14,
    ),
    100,
  );
  assert.equal(rsi(Array.from({ length: 15 }, () => 5)), 50);
  close(
    rsi(
      Array.from({ length: 15 }, (_, i) => 20 - i),
      14,
    ),
    0,
  );
});

test("pctChange", () => {
  close(pctChange(100, 110), 10);
  close(pctChange(200, 150), -25);
  assert.equal(pctChange(null, 1), null);
  assert.equal(pctChange(1, null), null);
  assert.equal(pctChange(0, 1), null);
  assert.equal(pctChange(-1, 1), null);
});

test("beta: una serie que duplica los rendimientos del índice da 2", () => {
  const index = [100];
  const asset = [50];
  for (let i = 1; i <= 300; i++) {
    const r = Math.sin(i * 0.7) * 0.01;
    index.push((index[i - 1] ?? 0) * (1 + r));
    asset.push((asset[i - 1] ?? 0) * (1 + 2 * r));
  }
  close(beta(asset, index, 252), 2, 1e-9);
  close(beta(index, index, 252), 1, 1e-12);
  assert.equal(beta(asset.slice(0, 100), index.slice(0, 100), 252), null);
  assert.equal(beta(asset, index.slice(1), 252), null);
  const flat = Array.from({ length: 300 }, () => 10);
  assert.equal(beta(asset.slice(0, 300), flat, 252), null);
});

test("volumeRatio: último contra el promedio de los anteriores", () => {
  const v = [...Array.from({ length: 20 }, () => 100), 250];
  close(volumeRatio(v, 20), 2.5);
  // Solo cuentan los 20 anteriores al último.
  close(volumeRatio([9999, ...v], 20), 2.5);
  assert.equal(volumeRatio(v.slice(1), 20), null);
  assert.equal(volumeRatio([...Array.from({ length: 20 }, () => 0), 5], 20), null);
});

test("lastCross: el cruce más reciente y su antigüedad", () => {
  const fast = [1, 1, 3, 3, 3, 0, 0];
  const slow = [2, 2, 2, 2, 2, 2, 2];
  assert.deepEqual(lastCross(fast, slow, 60), { kind: "bajista", barsAgo: 1 });
  assert.deepEqual(lastCross(fast.slice(0, 5), slow.slice(0, 5), 60), { kind: "alcista", barsAgo: 2 });
  assert.deepEqual(lastCross([1, 3], [2, 2]), { kind: "alcista", barsAgo: 0 });
  // Fuera de la ventana.
  assert.equal(lastCross(fast.slice(0, 5), slow.slice(0, 5), 2), null);
  assert.deepEqual(lastCross([null, null, 1, 3], [null, 2, 2, 2]), { kind: "alcista", barsAgo: 0 });
  assert.equal(lastCross([null, 3], [2, 2]), null);
  assert.equal(lastCross([1, 1, 1], [2, 2, 2]), null);
});

test("maxWithIndex", () => {
  assert.deepEqual(maxWithIndex([3, 7, 2, 7]), { value: 7, index: 1 });
  assert.equal(maxWithIndex([]), null);
});

test("rebase100", () => {
  assert.deepEqual(rebase100([50, 75, 25]), [100, 150, 50]);
  assert.deepEqual(rebase100([]), []);
  assert.deepEqual(rebase100([0, 1]), []);
});
