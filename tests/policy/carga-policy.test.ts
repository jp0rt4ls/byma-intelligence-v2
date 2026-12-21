/**
 * Estado de carga (D-4, TAREA-19), sin build. La terminal no tiene un estado de carga propio porque no hay nada que
 * esperar en el cliente: el servidor arma la página completa antes de responder y toda navegación es de documento
 * completo (enlaces y el formulario GET del buscador), con el indicador de carga del navegador. Un loading.tsx haría
 * que la respuesta empiece con 200 y rompería la redirección 307 del buscador (prueba de interfaz 42).
 *
 * Si alguna de estas premisas deja de valer, esta prueba falla para que se revise el estado de carga.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

function files(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile())
    .map((e) => relative(ROOT, join(e.parentPath, e.name)).split(sep).join("/"));
}

const APP = files("src/app");
const CODE = [...APP, ...files("src/features")].filter((f) => /\.(ts|tsx)$/.test(f));

test("el escaneo no pasa vacío", () => {
  assert.ok(APP.includes("src/app/page.tsx") && CODE.length > 20, String(CODE.length));
});

test("no hay loading.tsx ni límites de Suspense: la respuesta conserva su estado HTTP", () => {
  assert.deepEqual(
    APP.filter((f) => /(^|\/)loading\.(js|jsx|ts|tsx)$/.test(f)),
    [],
  );
  const offenders = CODE.filter((f) =>
    /<Suspense\b|\bSuspense\b.*from "react"/.test(readFileSync(join(ROOT, f), "utf8")),
  );
  assert.deepEqual(offenders, []);
});

test("sin navegación del lado del cliente ni pedidos desde el navegador: nada que esperar después de la carga", () => {
  const patterns: [string, RegExp][] = [
    ["next/link", /from "next\/link"/],
    ["useRouter", /\buseRouter\b/],
    ["fetch", /\bfetch\s*\(/],
    ["XMLHttpRequest", /\bXMLHttpRequest\b/],
  ];
  const offenders = CODE.flatMap((f) => {
    const text = readFileSync(join(ROOT, f), "utf8");
    return patterns.filter(([, re]) => re.test(text)).map(([name]) => `${f}: ${name}`);
  });
  assert.deepEqual(offenders, []);
});

test("los datos se cargan solo en el servidor, antes de responder", () => {
  const page = readFileSync(join(ROOT, "src/app/page.tsx"), "utf8");
  assert.match(page, /const model = await loadTerminal\(await searchParams\);/);
  assert.match(readFileSync(join(ROOT, "src/features/terminal/data.ts"), "utf8"), /^import "server-only";/);
});
