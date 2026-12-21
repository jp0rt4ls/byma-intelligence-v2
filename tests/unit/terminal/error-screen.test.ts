// D-4 y D-6: la pantalla de error (src/app/error.tsx) muestra la franja DEMO, un mensaje en español y "Reintentar",
// sin trazas. Se renderiza ErrorScreen, que error.tsx devuelve tal cual (lo controla la última prueba).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ErrorScreen } from "../../../src/features/terminal/components/ErrorScreen.ts";
import { DEMO_NOTICE } from "../../../src/features/terminal/labels.ts";

const html = renderToStaticMarkup(createElement(ErrorScreen, { retry: () => undefined }));
const text = html.replace(/<[^>]+>/g, "");

test("pantalla de error: franja DEMO · DATOS SINTÉTICOS", () => {
  assert.equal(DEMO_NOTICE, "DEMO · DATOS SINTÉTICOS · No es tiempo real");
  assert.ok(text.includes(DEMO_NOTICE), text);
  assert.match(html, /<p class="demo-tag"><span class="demo-dot" aria-hidden="true"><\/span>DEMO · DATOS SINTÉTICOS/);
});

test("pantalla de error: un main con id contenido, un h1 y el botón Reintentar", () => {
  assert.match(html, /^<main id="contenido" class="error-box">/);
  assert.equal(html.match(/<h1>/g)?.length, 1);
  assert.ok(text.includes("No se pudo mostrar la terminal DEMO"));
  assert.match(html, /<button type="button" class="btn">Reintentar<\/button>/);
});

test("pantalla de error: Reintentar llama a retry", () => {
  let calls = 0;
  const element = ErrorScreen({
    retry: () => {
      calls++;
    },
  });
  const props = element.props as { children: unknown[] };
  const button = props.children.find(
    (c): c is { type: string; props: { onClick: () => void } } =>
      typeof c === "object" && c !== null && (c as { type?: unknown }).type === "button",
  );
  assert.ok(button, "falta el botón");
  button.props.onClick();
  assert.equal(calls, 1);
});

test("pantalla de error: sin trazas ni detalles internos", () => {
  // ErrorScreen no recibe el error; error.tsx tampoco lo lee.
  const page = readFileSync(new URL("../../../src/app/error.tsx", import.meta.url), "utf8");
  assert.ok(page.startsWith('"use client";'), "error.tsx tiene que ser de cliente");
  assert.match(page, /return <ErrorScreen retry=\{retry\} \/>;/);
  assert.doesNotMatch(page, /error\.(message|stack|digest|name)|\{error\}/);
  assert.doesNotMatch(html, /Error:|stack|digest/i);
});
