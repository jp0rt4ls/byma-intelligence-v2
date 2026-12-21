/**
 * Política de la cinta automática (TAREA-17), sin build:
 * - CintaAutomatica es un Client Component que respeta prefers-reduced-motion y solo escribe la variable
 *   --cinta-duracion y los atributos data-cinta y data-pausa: nada de estilos en línea, que la CSP bloquea;
 * - el botón de pausa es un botón de verdad (type="button") con aria-pressed (WCAG 2.2.2);
 * - la copia del bucle es decorativa: aria-hidden, sin las marcas data-* de las pruebas y sin foco por teclado;
 * - toda animación de la cinta va dentro de @media (prefers-reduced-motion: no-preference) y solo con
 *   [data-cinta="activa"]; se pausa con el botón, el mouse y el foco en la cinta o en un enlace, venga del teclado,
 *   del mouse o de un toque; sin movimiento, la copia y el botón no se ven;
 * - la cinta no nombra a BYMA.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (path: string): string => readFileSync(join(ROOT, path), "utf8");
const TICKER = read("src/features/terminal/components/Ticker.tsx");
const CINTA = read("src/features/terminal/components/CintaAutomatica.tsx");
const CSS = read("src/app/globals.css");

// ---------- CintaAutomatica ----------

test('CintaAutomatica empieza con "use client" y respeta prefers-reduced-motion', () => {
  assert.match(CINTA, /^["']use client["'];?\s*\n/, 'CintaAutomatica no empieza con "use client"');
  assert.match(
    CINTA,
    /matchMedia\(\s*["']\(prefers-reduced-motion: reduce\)["']\s*\)/,
    'CintaAutomatica no consulta matchMedia("(prefers-reduced-motion: reduce)")',
  );
});

test("CintaAutomatica solo escribe --cinta-duracion, data-cinta y data-pausa: sin estilos en línea", () => {
  const offenders: string[] = [];
  // Toda referencia a .style tiene que ser setProperty o removeProperty.
  for (const m of CINTA.matchAll(/\.style\b(?:\s*\.\s*(\w+))?/g))
    if (m[1] !== "setProperty" && m[1] !== "removeProperty") offenders.push(m[0]);
  // Y solo con la variable --cinta-duracion, escrita como literal.
  const uses = [...CINTA.matchAll(/\.style\s*\.\s*(setProperty|removeProperty)\(\s*([^,)]+)/g)];
  assert.ok(uses.length > 0, "CintaAutomatica no asigna --cinta-duracion: revisar la búsqueda");
  for (const m of uses) {
    const arg = (m[2] ?? "").trim();
    if (!/^["'`]--cinta-duracion["'`]$/.test(arg)) offenders.push(`${m[1] ?? ""}(${arg})`);
  }
  for (const [label, pattern] of [
    ['setAttribute("style"', /setAttribute\(\s*["'`]style["'`]/],
    ["cssText", /cssText/],
    ["style={", /\bstyle\s*=\s*[{"']/],
    ["Object.assign sobre style", /Object\.assign\([^)]*style/],
    ["<style", /<style\b/],
    ["insertRule", /insertRule/],
    ["adoptedStyleSheets", /adoptedStyleSheets/],
    ["CSSStyleSheet", /CSSStyleSheet/],
    ["attributeStyleMap", /attributeStyleMap/],
    ["dangerouslySetInnerHTML", /dangerouslySetInnerHTML/],
    ["innerHTML", /\b(?:inner|outer)HTML\b/],
  ] as const)
    if (pattern.test(CINTA)) offenders.push(label);
  // Los únicos atributos que escribe son data-cinta y data-pausa, siempre como literal.
  const allowedAttrs = new Set(["data-cinta", "data-pausa"]);
  for (const m of CINTA.matchAll(/setAttribute(?:NS)?\(\s*([^,)]+)/g)) {
    const name = /^["'`]([^"'`]+)["'`]$/.exec((m[1] ?? "").trim())?.[1];
    if (name === undefined || !allowedAttrs.has(name)) offenders.push(`setAttribute(${(m[1] ?? "").trim()})`);
  }
  assert.deepEqual(offenders, [], `escrituras no permitidas en CintaAutomatica:\n${offenders.join("\n")}`);
});

test('CintaAutomatica: el botón de pausa tiene type="button" y aria-pressed', () => {
  const button = /<button\b([^>]*)>/.exec(CINTA);
  assert.ok(button, "CintaAutomatica no renderiza un <button>");
  const attrs = button[1] ?? "";
  assert.match(attrs, /\btype="button"/, 'el botón de pausa no tiene type="button"');
  assert.match(attrs, /\baria-pressed=\{/, "el botón de pausa no tiene aria-pressed");
});

// ---------- Ticker ----------

test('Ticker: la copia del bucle es la lista "ticker-copia" con aria-hidden="true"', () => {
  const copies = [...TICKER.matchAll(/<ul\b([^>]*)>/g)].filter((m) =>
    (m[1] ?? "").includes(`className="ticker-copia"`),
  );
  assert.equal(copies.length, 1, 'Ticker no tiene una sola <ul className="ticker-copia">');
  assert.match(copies[0]?.[1] ?? "", /\baria-hidden="true"/, 'la copia de la cinta no tiene aria-hidden="true"');
  // La copia se arma con TickerItems en modo copia, y la lista real sin él.
  assert.match(TICKER, /<ul className="ticker-copia" aria-hidden="true">\s*<TickerItems\b[^>]*\bcopy\s*\/>/);
  assert.match(TICKER, /<ul>\s*<TickerItems\b[^>]*\bcopy=\{false\}/, "la lista real no usa copy={false}");
});

test("Ticker: con copy, los ítems no llevan data-ref, data-symbol ni data-rotulo y los enlaces no reciben el foco", () => {
  const offenders: string[] = [];
  for (const attr of ["data-ref", "data-symbol", "data-rotulo"]) {
    const uses = [...TICKER.matchAll(new RegExp(`\\b${attr}=(\\{[^}]*\\}|"[^"]*")`, "g"))];
    if (uses.length === 0) offenders.push(`${attr}: no aparece (revisar la búsqueda)`);
    for (const m of uses)
      if (!/^\{\s*copy\s*\?\s*undefined\s*:/.test(m[1] ?? ""))
        offenders.push(`${attr}=${m[1] ?? ""} no se omite con copy`);
  }
  const links = [...TICKER.matchAll(/<a\b([^>]*)>/g)];
  if (links.length === 0) offenders.push("<a>: no aparece (revisar la búsqueda)");
  for (const m of links)
    if (!/\btabIndex=\{\s*copy\s*\?\s*-1\s*:\s*undefined\s*\}/.test(m[1] ?? ""))
      offenders.push(`<a${m[1] ?? ""}> sin tabIndex={copy ? -1 : undefined}`);
  assert.deepEqual(offenders, [], `la copia no es decorativa:\n${offenders.join("\n")}`);
});

test("Ticker no usa estilos en línea", () => {
  assert.doesNotMatch(TICKER, /\bstyle\s*=\s*[{"']/, "Ticker.tsx tiene style= en línea");
  assert.doesNotMatch(TICKER, /dangerouslySetInnerHTML/, "Ticker.tsx usa dangerouslySetInnerHTML");
});

test("la cinta no nombra a BYMA", () => {
  for (const [file, text] of [
    ["Ticker.tsx", TICKER],
    ["CintaAutomatica.tsx", CINTA],
  ] as const)
    assert.doesNotMatch(text, /byma/i, `${file} menciona BYMA`);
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
      stack.push(buffer.trim().replace(/\s+/g, " "));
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
const NO_PREFERENCE = "prefers-reduced-motion: no-preference";
const inMedia = (stack: string[], ...features: string[]): boolean =>
  stack.some((h) => h.startsWith("@media") && features.every((f) => h.includes(f)));
const outsideMedia = (stack: string[]): boolean => !stack.some((h) => h.startsWith("@"));
/** Selectores de la regla que contiene la declaración. */
const selectorsOf = (stack: string[]): string[] => (stack.at(-1) ?? "").split(",").map((s) => s.trim());
const where = (d: { prop: string; value: string; stack: string[] }): string =>
  `${d.stack.join(" > ")}: ${d.prop}: ${d.value}`;

test('la animación cinta solo va con movimiento permitido y con [data-cinta="activa"]', () => {
  const uses = DECLS.filter(
    (d) =>
      (d.prop === "animation" || d.prop === "animation-name") &&
      /(^|[\s,])cinta($|[\s,])/.test(d.value) &&
      !d.stack.some((h) => h.startsWith("@keyframes")),
  );
  assert.ok(uses.length > 0, "no se encontró la animación cinta: revisar el parser");
  const offenders = uses
    .filter(
      (d) =>
        !inMedia(d.stack, NO_PREFERENCE) || !selectorsOf(d.stack).every((s) => s.includes('[data-cinta="activa"]')),
    )
    .map(where);
  assert.deepEqual(offenders, [], `animación cinta fuera de la condición:\n${offenders.join("\n")}`);
});

test("@keyframes cinta va de translateX(0) a translateX(-50%)", () => {
  const frames = DECLS.filter((d) => d.stack[0] === "@keyframes cinta");
  assert.ok(frames.length > 0, "no existe @keyframes cinta");
  const at = (step: string): string[] =>
    frames.filter((d) => d.stack.at(-1) === step && d.prop === "transform").map((d) => d.value);
  assert.deepEqual(at("from"), ["translateX(0)"], "@keyframes cinta no empieza en translateX(0)");
  assert.deepEqual(at("to"), ["translateX(-50%)"], "@keyframes cinta no termina en translateX(-50%)");
});

test("sin movimiento, la copia y el botón de pausa no se ven: display: none fuera de toda @media", () => {
  for (const selector of [".ticker .ticker-copia", ".ticker-pausa"]) {
    const hidden = DECLS.filter(
      (d) =>
        outsideMedia(d.stack) && d.prop === "display" && d.value === "none" && selectorsOf(d.stack).includes(selector),
    );
    assert.ok(hidden.length > 0, `falta ${selector} { display: none } fuera de toda @media`);
  }
  // Y solo se muestran dentro de no-preference, con la cinta activa.
  const shown = DECLS.filter(
    (d) =>
      d.prop === "display" && d.value !== "none" && selectorsOf(d.stack).some((s) => /\.ticker-(copia|pausa)$/.test(s)),
  );
  const offenders = shown
    .filter(
      (d) =>
        !inMedia(d.stack, NO_PREFERENCE) || !selectorsOf(d.stack).every((s) => s.includes('[data-cinta="activa"]')),
    )
    .map(where);
  assert.deepEqual(offenders, [], `la copia o el botón se muestran sin la condición:\n${offenders.join("\n")}`);
});

test('la cinta se pausa con [data-pausa="si"], :hover, :focus y el foco en un enlace dentro de no-preference', () => {
  const paused = DECLS.filter(
    (d) => d.prop === "animation-play-state" && d.value === "paused" && inMedia(d.stack, NO_PREFERENCE),
  ).flatMap((d) => selectorsOf(d.stack).filter((s) => s.includes(".ticker-track")));
  // :focus y no :focus-visible: el foco que llega con el mouse o con un toque también tiene que pausarla.
  for (const trigger of [
    '[data-pausa="si"]',
    ".ticker-track:hover",
    '"]:focus .ticker-track',
    "a:focus) .ticker-track",
  ])
    assert.ok(
      paused.some((s) => s.includes(trigger)),
      `falta animation-play-state: paused para ${trigger} en la cinta (selectores: ${paused.join(" | ")})`,
    );
});

test("con el foco en un enlace de la cinta, la animación se apaga", () => {
  const off = DECLS.filter(
    (d) =>
      d.prop === "animation" &&
      d.value === "none" &&
      inMedia(d.stack, NO_PREFERENCE) &&
      selectorsOf(d.stack).some((s) => s.includes("a:focus-visible") && s.endsWith(".ticker-track")),
  );
  assert.ok(off.length > 0, "falta animation: none en .ticker-track con un enlace enfocado");
});

// ---------- TAREA-19 ----------

test("CintaAutomatica no activa la cinta a 320 px o menos, en em (WCAG 1.4.10)", () => {
  assert.match(CINTA, /const STILL_MAX_WIDTH = "\(max-width: 20em\)";/, "falta STILL_MAX_WIDTH en 20em");
  assert.match(CINTA, /matchMedia\(STILL_MAX_WIDTH\)/, "CintaAutomatica no consulta STILL_MAX_WIDTH");
  assert.match(
    CINTA,
    /if \(reduce\.matches \|\| narrow\.matches\) tape\.removeAttribute\("data-cinta"\);/,
    "a 320 px la cinta tiene que quedar sin data-cinta",
  );
  assert.match(CINTA, /narrow\.addEventListener\("change", sync\)/, "la cinta no sigue los cambios de ancho");
});

test("pausada con el botón o con el foco en la cinta, se puede desplazar: overflow-x: auto dentro de no-preference", () => {
  const scroll = DECLS.filter(
    (d) => d.prop === "overflow-x" && d.value === "auto" && inMedia(d.stack, NO_PREFERENCE),
  ).flatMap((d) => selectorsOf(d.stack));
  for (const selector of ['.ticker[data-cinta="activa"][data-pausa="si"]', '.ticker[data-cinta="activa"]:focus'])
    assert.ok(scroll.includes(selector), `falta overflow-x: auto para ${selector} (selectores: ${scroll.join(" | ")})`);
});

test("al reanudar con el botón, la cinta vuelve al comienzo", () => {
  assert.match(CINTA, /if \(paused && tape\) tape\.scrollLeft = 0;/, "el botón no lleva scrollLeft a 0 al reanudar");
});
