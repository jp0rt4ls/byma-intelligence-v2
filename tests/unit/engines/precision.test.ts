// Decimales para mostrar precios (TAREA-08).
import { test } from "node:test";
import assert from "node:assert/strict";
import { significantDecimals } from "../../../src/engines/precision.ts";

test("significantDecimals: 4 cifras significativas del valor más alto, entre 2 y 6 decimales", () => {
  assert.equal(significantDecimals([0.1016, 0.1236]), 4);
  assert.equal(significantDecimals([3.03, 2.525]), 3);
  assert.equal(significantDecimals([12.4, 11.29]), 2);
  assert.equal(significantDecimals([1253.47]), 2);
  assert.equal(significantDecimals([0.00012345]), 6, "tope de 6 decimales");
  assert.equal(significantDecimals([-0.5, 0.2]), 4, "usa el valor absoluto");
});

test("significantDecimals sin valores útiles devuelve el mínimo", () => {
  assert.equal(significantDecimals([]), 2);
  assert.equal(significantDecimals([0, Number.NaN, Number.POSITIVE_INFINITY]), 2);
  assert.equal(significantDecimals([0.5], 3, 1, 4), 3);
});
