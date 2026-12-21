/**
 * Política del vidrio de agua (TAREA-16), sin build:
 * - el fondo es decorativo (aria-hidden), lleva MERCADO, DATOS y FUTURO y no nombra a BYMA;
 * - los efectos de puntero viven en un Client Component que solo asigna variables CSS y atributos data-*: nada de
 *   estilos en línea, que la CSP bloquea (la CSP sin 'unsafe-inline' ya la fija tests/unit/csp.test.ts);
 * - con prefers-reduced-motion todo queda quieto y la inclinación, de 3° como máximo, solo va con pointer: fine;
 * - el filtro de agua va solo en capas ::before, nunca sobre el texto;
 * - sin dependencias nuevas.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const FONDO = read("src/features/terminal/components/FondoVidrio.tsx");
const INTERACTIVO = read("src/features/terminal/components/VidrioInteractivo.tsx");
const CSS = read("src/app/globals.css");

// ---------- Fondo ----------

test("FondoVidrio: el contenedor raíz tiene aria-hidden y lleva MERCADO, DATOS y FUTURO", () => {
  const root = /return\s*\(\s*<(\w+)\b([^>]*)>/.exec(FONDO);
  assert.ok(root, "FondoVidrio no devuelve un elemento JSX");
  assert.match(root[2] ?? "", /\baria-hidden="true"/, `el contenedor raíz <${root[1] ?? ""}> no tiene aria-hidden`);
  for (const word of ["MERCADO", "DATOS", "FUTURO"]) assert.ok(FONDO.includes(`"${word}"`), `falta ${word}`);
});

test("el vidrio no nombra a BYMA", () => {
  for (const [file, text] of [
    ["FondoVidrio.tsx", FONDO],
    ["VidrioInteractivo.tsx", INTERACTIVO],
  ] as const)
    assert.doesNotMatch(text, /byma/i, `${file} menciona BYMA`);
});

// ---------- Efectos de puntero ----------

test('VidrioInteractivo empieza con "use client" y respeta reduced-motion y pointer: fine', () => {
  assert.match(INTERACTIVO, /^["']use client["'];?\s*\n/, 'VidrioInteractivo no empieza con "use client"');
  assert.match(INTERACTIVO, /matchMedia\(\s*["']\(prefers-reduced-motion: reduce\)["']\s*\)/);
  assert.match(INTERACTIVO, /matchMedia\(\s*["']\(pointer: fine\)["']\s*\)/);
});

test("VidrioInteractivo: la inclinación máxima es de 3° o menos", () => {
  const tilt = /const MAX_TILT\s*=\s*([\d.]+)\s*;/.exec(INTERACTIVO)?.[1];
  assert.ok(tilt, "VidrioInteractivo no declara MAX_TILT");
  assert.ok(Number(tilt) > 0 && Number(tilt) <= 3, `MAX_TILT = ${tilt}`);
});

test("VidrioInteractivo solo escribe variables CSS: sin estilos en línea", () => {
  const offenders: string[] = [];
  // Toda referencia a .style tiene que ser setProperty o removeProperty.
  for (const m of INTERACTIVO.matchAll(/\.style\b(?:\s*\.\s*(\w+))?/g))
    if (m[1] !== "setProperty" && m[1] !== "removeProperty") offenders.push(m[0]);
  // setProperty y removeProperty solo con nombres de variable CSS ("--…").
  const listOf = (name: string): string[] | null => {
    const arr = new RegExp(`const ${name}\\s*=\\s*\\[([^\\]]*)\\]`).exec(INTERACTIVO)?.[1];
    return arr === undefined ? null : [...arr.matchAll(/["'`]([^"'`]*)["'`]/g)].map((x) => x[1] ?? "");
  };
  for (const m of INTERACTIVO.matchAll(/\.style\s*\.\s*(setProperty|removeProperty)\(\s*([^,)]+)/g)) {
    const arg = (m[2] ?? "").trim();
    if (/^["'`]--[\w-]+["'`]$/.test(arg)) continue;
    // Un identificador vale si sale de un for…of sobre una lista de literales "--…" del mismo archivo.
    const source = new RegExp(`for \\(const ${arg} of (\\w+)\\)`).exec(INTERACTIVO)?.[1];
    const items = source === undefined ? null : listOf(source);
    if (items !== null && items.length > 0 && items.every((v) => v.startsWith("--"))) continue;
    offenders.push(`${m[1] ?? ""}(${arg})`);
  }
  for (const [label, pattern] of [
    ['setAttribute("style"', /setAttribute\(\s*["'`]style["'`]/],
    ["cssText", /cssText/],
    ["style={", /\bstyle\s*=\s*\{/],
    ["Object.assign sobre style", /Object\.assign\([^)]*style/],
    ["<style", /<style\b/],
    ["insertRule", /insertRule/],
    ["adoptedStyleSheets", /adoptedStyleSheets/],
  ] as const)
    if (pattern.test(INTERACTIVO)) offenders.push(label);
  // Los únicos atributos que escribe: data-vidrio, data-onda y la frecuencia del ruido SVG.
  const allowedAttrs = new Set(["data-vidrio", "data-onda", "baseFrequency"]);
  for (const m of INTERACTIVO.matchAll(/setAttribute\(\s*["'`]([^"'`]+)["'`]/g))
    if (!allowedAttrs.has(m[1] ?? "")) offenders.push(`setAttribute("${m[1] ?? ""}")`);
  assert.deepEqual(offenders, [], `escrituras de estilo no permitidas:\n${offenders.join("\n")}`);
});

test("FondoVidrio no usa estilos en línea", () => {
  assert.doesNotMatch(FONDO, /\bstyle\s*=\s*[{"']/);
});

// ---------- CSS ----------

/** Declaraciones del CSS con la pila de bloques que las contiene (selectores y at-rules). */
function declarations(css: string): { prop: string; value: string; stack: string[] }[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: { prop: string; value: string; stack: string[] }[] = [];
  const stack: string[] = [];
  let buffer = "";
  const flush = () => {
    const m = /^\s*([\w-]+)\s*:([\s\S]*)$/.exec(buffer);
    if (m && stack.length > 0) out.push({ prop: m[1] ?? "", value: (m[2] ?? "").trim(), stack: [...stack] });
    buffer = "";
  };
  for (const ch of text) {
    if (ch === "{") {
      stack.push(buffer.trim());
      buffer = "";
    } else if (ch === "}") {
      flush();
      stack.pop();
    } else if (ch === ";") flush();
    else buffer += ch;
  }
  return out;
}
const DECLS = declarations(CSS);
const inMedia = (stack: string[], ...features: string[]): boolean =>
  stack.some((h) => h.startsWith("@media") && features.every((f) => h.includes(f)));

test("toda animación del CSS está dentro de @media (prefers-reduced-motion: no-preference)", () => {
  const animations = DECLS.filter(
    (d) => (d.prop === "animation" || d.prop === "animation-name") && !d.stack.some((h) => h.startsWith("@keyframes")),
  );
  assert.ok(animations.length > 0, "no se encontraron animaciones: revisar el parser");
  const offenders = animations
    .filter((d) => !inMedia(d.stack, "prefers-reduced-motion: no-preference"))
    .map((d) => `${d.stack.join(" > ")}: ${d.prop}: ${d.value}`);
  assert.deepEqual(offenders, [], `animaciones sin la condición de movimiento:\n${offenders.join("\n")}`);
});

test("la inclinación (transform: perspective) solo va con pointer: fine y movimiento permitido", () => {
  const tilts = DECLS.filter((d) => d.prop === "transform" && d.value.includes("perspective("));
  assert.ok(tilts.length > 0, "no se encontró la inclinación");
  const offenders = tilts
    .filter((d) => !inMedia(d.stack, "pointer: fine", "prefers-reduced-motion: no-preference"))
    .map((d) => `${d.stack.join(" > ")}: ${d.value}`);
  assert.deepEqual(offenders, [], `inclinación fuera de la condición:\n${offenders.join("\n")}`);
});

test("el filtro de agua solo va en capas ::before, nunca sobre el texto", () => {
  const uses = DECLS.filter((d) => d.value.includes("url(#vidrio-agua)"));
  assert.ok(uses.length > 0, "no se encontró filter: url(#vidrio-agua)");
  const offenders: string[] = [];
  for (const d of uses) {
    const selectors = (d.stack.at(-1) ?? "").split(",").map((s) => s.trim());
    if (d.prop !== "filter" || !selectors.every((s) => s.endsWith("::before")))
      offenders.push(`${selectors.join(", ")}: ${d.prop}: ${d.value}`);
  }
  assert.deepEqual(offenders, [], `filtro de agua fuera de ::before:\n${offenders.join("\n")}`);
  // Los componentes no aplican el filtro por su cuenta: solo FondoVidrio lo define.
  assert.doesNotMatch(INTERACTIVO, /url\(#vidrio-agua\)/);
  assert.doesNotMatch(FONDO, /url\(#vidrio-agua\)/);
});

// ---------- Dependencias ----------

test("sin dependencias nuevas: los nombres de package.json son los de antes de la TAREA-16", () => {
  const pkg = JSON.parse(read("package.json")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}).sort(), ["next", "react", "react-dom"]);
  assert.deepEqual(Object.keys(pkg.devDependencies ?? {}).sort(), [
    "@eslint/js",
    "@types/node",
    "@types/react",
    "@types/react-dom",
    "eslint",
    "eslint-plugin-jsx-a11y",
    "eslint-plugin-react-hooks",
    "prettier",
    "typescript",
    "typescript-eslint",
  ]);
});
