/**
 * Política de formato (D-6, B2: "un solo formateador es-AR con pruebas"), sin build:
 * - src/lib/format.ts es el único archivo de src con Intl.NumberFormat, Intl.DateTimeFormat o toLocale…String;
 * - la franja "DEMO · DATOS SINTÉTICOS" sale de una sola constante, que usan la terminal y la pantalla de error.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const FORMAT = "src/lib/format.ts";

function codeFiles(dir: string): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true, recursive: true })
    .filter((e) => e.isFile() && /\.(ts|tsx|mjs|js)$/.test(e.name))
    .map((e) => relative(ROOT, join(e.parentPath, e.name)).split(sep).join("/"));
}

const FILES = codeFiles("src");
const FORMATTERS = /\bIntl\s*\.\s*(NumberFormat|DateTimeFormat)\b|\.toLocale(String|DateString|TimeString)\s*\(/;

test("el escaneo de src no pasa vacío y encuentra el módulo de formato", () => {
  assert.ok(FILES.length > 50, String(FILES.length));
  assert.ok(FILES.includes(FORMAT));
  assert.match(readFileSync(join(ROOT, FORMAT), "utf8"), FORMATTERS);
});

test("solo src/lib/format.ts arma formatos de números y fechas", () => {
  const offenders = FILES.filter((f) => f !== FORMAT && FORMATTERS.test(readFileSync(join(ROOT, f), "utf8")));
  assert.deepEqual(offenders, [], `formateadores fuera de ${FORMAT}:\n${offenders.join("\n")}`);
});

test('la franja "DATOS SINTÉTICOS" se escribe una sola vez y la usan la terminal y la pantalla de error', () => {
  const literal = "DATOS SINTÉTICOS · No es tiempo real";
  const withLiteral = FILES.filter((f) => readFileSync(join(ROOT, f), "utf8").includes(literal));
  assert.deepEqual(withLiteral, ["src/features/terminal/labels.ts"]);
  for (const f of ["src/features/terminal/components/Terminal.tsx", "src/features/terminal/components/ErrorScreen.ts"])
    assert.match(readFileSync(join(ROOT, f), "utf8"), /\bDEMO_NOTICE\b/, f);
});
