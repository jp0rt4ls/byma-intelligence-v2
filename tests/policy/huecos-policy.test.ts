/**
 * Política de la TAREA-18 (sin huecos entre los paneles), sin build:
 * - las filas de paneles no alinean al comienzo: se estiran a la misma altura;
 * - a ≥56.25em (900 px con el texto normal), el panel de instrumentos no aporta altura (contain: size) y su lista
 *   tiene scroll propio; con el texto agrandado la regla no se aplica y la lista se ve entera;
 * - la lectura descriptiva y las referencias usan flex con flex-wrap: la última fila se completa;
 * - el orden del HTML de la terminal no cambia.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const CSS = read("src/app/globals.css");
const TERMINAL = read("src/features/terminal/components/Terminal.tsx");

/** Cuerpos de las reglas cuyo selector es exactamente `selector`, dentro de `css`. */
function rules(css: string, selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\>]/g, "\\$&");
  return [...css.matchAll(new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, "g"))].map((m) => m[1] ?? "");
}

/** Contenido del bloque `@media (min-width: 56.25em)`: en em, para que siga al tamaño de letra del navegador. */
function media900(): string {
  const start = CSS.indexOf("@media (min-width: 56.25em) {");
  assert.ok(start >= 0, "falta @media (min-width: 56.25em)");
  let depth = 0;
  for (let i = CSS.indexOf("{", start); i < CSS.length; i++) {
    if (CSS[i] === "{") depth++;
    else if (CSS[i] === "}" && --depth === 0) return CSS.slice(start, i);
  }
  throw new Error("@media (min-width: 56.25em) sin cerrar");
}

test("las filas de paneles no declaran align-items: start (se estiran) y la de instrumentos se estira a ≥56.25em", () => {
  for (const selector of [".row-panels", ".row-referencias"])
    for (const body of rules(CSS, selector))
      assert.doesNotMatch(body, /align-items:\s*start/, `${selector} todavía tiene align-items: start`);
  assert.match(media900(), /\.row-main\s*\{[^}]*align-items:\s*stretch/, ".row-main no se estira a ≥56.25em");
});

test("a ≥56.25em, instrumentos no aporta altura y su lista tiene scroll propio", () => {
  const block = media900();
  assert.match(block, /\.row-main > \.side\s*\{[^}]*contain:\s*size/, "falta contain: size en .row-main > .side");
  const list = /\.side-list\s*\{([^}]*)\}/.exec(block)?.[1] ?? "";
  assert.match(list, /overflow-y:\s*auto/, ".side-list no tiene scroll propio");
  assert.match(list, /flex:\s*1 1 0/, ".side-list no ocupa el alto que queda (flex: 1 1 0)");
  assert.match(list, /min-height:\s*0/, ".side-list no puede achicarse (min-height: 0)");
  // Fuera de esa media, la lista no tiene scroll propio: se ve entera.
  assert.doesNotMatch(
    CSS.replace(block, ""),
    /\.side-list\s*\{[^}]*overflow-y/,
    ".side-list con scroll fuera de ≥56.25em",
  );
});

test("lectura descriptiva y referencias completan la última fila (flex con flex-wrap)", () => {
  for (const [container, item] of [
    [".insights-grid", ".insights-grid > .insight"],
    [".row-referencias", ".row-referencias > *"],
  ] as const) {
    const body = rules(CSS, container).join("\n");
    assert.match(body, /display:\s*flex/, `${container} no es flex`);
    assert.match(body, /flex-wrap:\s*wrap/, `${container} no tiene flex-wrap: wrap`);
    assert.match(rules(CSS, item).join("\n"), /flex:\s*1 1 /, `${item} no crece para completar la fila`);
  }
});

test("el orden del HTML de la terminal no cambia", () => {
  const order = [
    "<Ticker",
    "<SidePanel",
    "<ChartPanel",
    "<Insights",
    "<Heatmap",
    "<Comparator",
    "<RadarPanel",
    "<FxPanel",
    "<CountryRisk",
    "<Sectors",
    "<AdrPanel",
    "<Provenance",
  ];
  const positions = order.map((tag) => TERMINAL.indexOf(tag));
  for (const [i, tag] of order.entries()) assert.ok((positions[i] ?? -1) >= 0, `falta ${tag}`);
  assert.deepEqual(
    [...positions].sort((a, b) => a - b),
    positions,
    "cambió el orden de los paneles",
  );
});
