import { test } from "node:test";
import assert from "node:assert/strict";
import {
  areaPath,
  bandX,
  extent,
  indexFromX,
  linePath,
  linearScale,
  niceTicks,
  segmentedAreaPath,
  segmentedLinePath,
  segments,
} from "../../../src/engines/chart-geometry.ts";
import { squarify } from "../../../src/engines/treemap.ts";

test("extent: margen proporcional y valor único", () => {
  assert.deepEqual(extent([10, 20], 0.1), [9, 21]);
  const [lo, hi] = extent([5, 5]);
  assert.ok(lo < 5 && hi > 5);
  const [z0, z1] = extent([0]);
  assert.ok(z0 < 0 && z1 > 0);
  assert.deepEqual(extent([]), [0, 1]);
});

test("linearScale: mapea e invierte", () => {
  const s = linearScale([0, 100], [200, 0]);
  assert.equal(s(0), 200);
  assert.equal(s(100), 0);
  assert.equal(s(25), 150);
  assert.equal(linearScale([5, 5], [0, 10])(5), 5);
});

test("niceTicks: valores redondos dentro del rango", () => {
  assert.deepEqual(niceTicks(0, 100, 4), [0, 25, 50, 75, 100]);
  assert.deepEqual(niceTicks(0.12, 0.98, 4), [0.25, 0.5, 0.75]);
  assert.deepEqual(niceTicks(0.12, 0.98, 5), [0.2, 0.4, 0.6, 0.8]);
  assert.deepEqual(niceTicks(1003, 1087, 4), [1025, 1050, 1075]);
  for (const t of niceTicks(-3.7, 12.2, 5)) assert.ok(t >= -3.7 && t <= 12.2);
  assert.deepEqual(niceTicks(7, 7), [7]);
});

test("linePath y areaPath", () => {
  assert.equal(linePath([]), "");
  assert.equal(areaPath([], 10), "");
  const pts = [
    { x: 0, y: 1.234 },
    { x: 10.005, y: 2 },
  ];
  assert.equal(linePath(pts), "M 0 1.23 L 10.01 2");
  assert.equal(areaPath(pts, 50), "M 0 1.23 L 10.01 2 L 10.01 50 L 0 50 Z");
});

test("bandX e indexFromX", () => {
  const b = bandX(10, 100);
  assert.equal(b.step, 10);
  assert.equal(b.center(0), 5);
  assert.equal(b.center(9), 95);
  assert.equal(b.bodyWidth, 7);
  assert.equal(bandX(1000, 100).bodyWidth, 1);
  assert.equal(indexFromX(0, 100, 11), 0);
  assert.equal(indexFromX(54, 100, 11), 5);
  assert.equal(indexFromX(100, 100, 11), 10);
  assert.equal(indexFromX(-20, 100, 11), 0);
  assert.equal(indexFromX(500, 100, 11), 10);
  assert.equal(indexFromX(50, 100, 0), 0);
});

test("squarify: áreas proporcionales, sin solapamientos y cubriendo el rectángulo", () => {
  const items = [
    { id: "a", weight: 6 },
    { id: "b", weight: 6 },
    { id: "c", weight: 4 },
    { id: "d", weight: 3 },
    { id: "e", weight: 2 },
    { id: "f", weight: 2 },
    { id: "g", weight: 1 },
    { id: "cero", weight: 0 },
    { id: "neg", weight: -3 },
  ];
  const rects = squarify(items);
  assert.equal(rects.length, 7);
  assert.ok(!rects.some((r) => r.id === "cero" || r.id === "neg"));
  // Orden por peso descendente.
  assert.deepEqual(
    rects.map((r) => r.id),
    ["a", "b", "c", "d", "e", "f", "g"],
  );
  const total = rects.reduce((s, r) => s + r.w * r.h, 0);
  assert.ok(Math.abs(total - 1) < 1e-9, `suma de áreas ${String(total)}`);
  for (const r of rects) {
    const w = items.find((i) => i.id === r.id)?.weight ?? 0;
    assert.ok(Math.abs(r.w * r.h - w / 24) < 1e-9, `área de ${r.id}`);
    assert.ok(r.x >= -1e-9 && r.y >= -1e-9 && r.x + r.w <= 1 + 1e-9 && r.y + r.h <= 1 + 1e-9);
  }
  for (let i = 0; i < rects.length; i++) {
    for (let j = i + 1; j < rects.length; j++) {
      const a = rects[i];
      const b = rects[j];
      assert.ok(a && b);
      const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
      const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
      assert.ok(ox <= 1e-9 || oy <= 1e-9, `${a.id} y ${b.id} se solapan`);
    }
  }
});

test("squarify: rectángulo no cuadrado y casos vacíos", () => {
  const rects = squarify(
    [
      { id: "x", weight: 1 },
      { id: "y", weight: 3 },
    ],
    4,
    2,
  );
  const total = rects.reduce((s, r) => s + r.w * r.h, 0);
  assert.ok(Math.abs(total - 8) < 1e-9);
  assert.equal(rects[0]?.id, "y");
  assert.deepEqual(squarify([]), []);
  assert.deepEqual(squarify([{ id: "z", weight: 0 }]), []);
  assert.deepEqual(squarify([{ id: "solo", weight: 5 }]), [{ id: "solo", x: 0, y: 0, w: 1, h: 1 }]);
});

test("trazos cortados (TAREA-10): un corte abre un tramo y no une los extremos de una omisión", () => {
  const pts = [
    { x: 0, y: 10 },
    { x: 1, y: 11 },
    { x: 2, y: 12 },
    { x: 3, y: 13 },
  ];
  assert.deepEqual(segments([1, 2, 3, 4], [false, false, true, false]), [
    [1, 2],
    [3, 4],
  ]);
  assert.deepEqual(segments([1, 2], [true, false]), [[1, 2]]);
  // Sin cortes, igual al trazo de siempre.
  assert.equal(segmentedLinePath(pts, [false, false, false, false]), linePath(pts));
  assert.equal(segmentedAreaPath(pts, [false, false, false, false], 20), areaPath(pts, 20));
  // Con un corte antes del tercer punto: dos "M" y ninguna "L" del punto 2 al 3.
  const line = segmentedLinePath(pts, [false, false, true, false]);
  assert.equal(line, `${linePath(pts.slice(0, 2))} ${linePath(pts.slice(2))}`);
  assert.equal((line.match(/M/g) ?? []).length, 2);
  assert.ok(!line.includes("L 2 12"), line);
  // El área: un polígono cerrado por tramo.
  const area = segmentedAreaPath(pts, [false, false, true, false], 20);
  assert.equal(area, `${areaPath(pts.slice(0, 2), 20)} ${areaPath(pts.slice(2), 20)}`);
  assert.equal((area.match(/Z/g) ?? []).length, 2);
});
