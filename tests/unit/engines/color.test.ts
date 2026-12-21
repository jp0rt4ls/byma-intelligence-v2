import { test } from "node:test";
import assert from "node:assert/strict";
import { contrastRatio, heatColor } from "../../../src/engines/color.ts";

const rgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

test("contrastRatio: valores de referencia WCAG", () => {
  assert.ok(Math.abs(contrastRatio("#000000", "#ffffff") - 21) < 1e-9);
  assert.equal(contrastRatio("#777777", "#777777"), 1);
  assert.ok(Math.abs(contrastRatio("#ffffff", "#777777") - 4.48) < 0.01);
  assert.equal(contrastRatio("#123456", "#abcdef"), contrastRatio("#abcdef", "#123456"));
});

test("heatColor: neutro, extremos y formato", () => {
  assert.equal(heatColor(null).fill, "#1a2538");
  assert.equal(heatColor(0).fill, "#1a2538");
  assert.equal(heatColor(4).fill, "#23845a");
  assert.equal(heatColor(10).fill, "#23845a");
  assert.equal(heatColor(-4).fill, "#c0394c");
  assert.equal(heatColor(-2, 2).fill, "#c0394c");
  for (const v of [-9, -3, -1.5, -0.2, 0, 0.3, 1, 2.5, 7, null]) {
    const { fill, text } = heatColor(v);
    assert.match(fill, /^#[0-9a-f]{6}$/);
    assert.ok(text === "#ffffff" || text === "#0b1628");
  }
});

test("heatColor: las bajas se ven rojas (canal rojo dominante), no violetas", () => {
  for (const v of [-0.5, -1, -2, -3, -4, -8]) {
    const [r, g, b] = rgb(heatColor(v).fill);
    assert.ok(r > b && r > g, `${String(v)}: ${heatColor(v).fill}`);
  }
  for (const v of [0.5, 1, 2, 4]) {
    const [r, g, b] = rgb(heatColor(v).fill);
    assert.ok(g > r && g > b, `${String(v)}: ${heatColor(v).fill}`);
  }
});

test("heatColor: el texto es el de mayor contraste y es legible", () => {
  for (let v = -6; v <= 6; v += 0.25) {
    const { fill, text } = heatColor(v);
    const other = text === "#ffffff" ? "#0b1628" : "#ffffff";
    const ratio = contrastRatio(fill, text);
    assert.ok(ratio >= contrastRatio(fill, other));
    // Los extremos se oscurecieron para que el texto llegue a 4,5 en todo el rango (AA).
    assert.ok(ratio >= 4.5, `${String(v)}: ${fill} con ${text} da ${ratio.toFixed(2)}`);
  }
  for (const v of [null, 0, 0.5, 1, 4, -0.5, -1]) {
    const { fill, text } = heatColor(v);
    assert.ok(contrastRatio(fill, text) >= 4.5, String(v));
  }
});
