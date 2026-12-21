/** Inclinación del vidrio (TAREA-16): la normal del panel no pasa de 3°, tampoco en las esquinas. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalAngle, tiltFor } from "../../../src/features/terminal/tilt.ts";

const MAX = 3;
/** acos(cos(3°)) puede devolver 3,0000000000001: tolerancia de coma flotante, no de diseño. */
const EPS = 1e-9;

test("en el centro no se inclina", () => {
  assert.deepEqual(tiltFor(0, 0, MAX), { x: 0, y: 0 });
});

test("en el borde de un lado llega a 3° en un solo eje", () => {
  assert.deepEqual(tiltFor(0.5, 0, MAX), { x: 0, y: 3 });
  assert.deepEqual(tiltFor(0, -0.5, MAX), { x: 3, y: 0 });
});

test("en las cuatro esquinas la inclinación resultante no pasa de 3° (sin el recorte daría 4,24°)", () => {
  assert.ok(normalAngle(3, 3) > 4.2, "control: los dos ejes a 3° superan el límite");
  for (const [nx, ny] of [
    [0.5, 0.5],
    [-0.5, 0.5],
    [0.5, -0.5],
    [-0.5, -0.5],
  ] as const) {
    const { x, y } = tiltFor(nx, ny, MAX);
    assert.ok(
      normalAngle(x, y) <= MAX + EPS,
      `esquina (${String(nx)}, ${String(ny)}): ${normalAngle(x, y).toFixed(3)}°`,
    );
  }
});

test("en una grilla de todo el panel la inclinación resultante no pasa de 3°", () => {
  let worst = 0;
  for (let i = 0; i <= 100; i++) {
    for (let j = 0; j <= 100; j++) {
      const { x, y } = tiltFor(i / 100 - 0.5, j / 100 - 0.5, MAX);
      worst = Math.max(worst, normalAngle(x, y));
    }
  }
  assert.ok(worst <= MAX + EPS, `máximo ${worst.toFixed(4)}°`);
  assert.ok(worst > 2.9, `la inclinación se sigue notando: ${worst.toFixed(4)}°`);
});
