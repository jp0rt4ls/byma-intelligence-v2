/**
 * Política de la interfaz (TAREA-05), sin build:
 * - el código de src/app, src/features y src/engines no usa estilos en línea, HTML crudo, red,
 *   eval, aleatoriedad ni el reloj del sistema, URLs externas ni scripts propios;
 * - solo src/features/terminal/data.ts importa el adaptador, y es código exclusivo del servidor;
 * - ningún Client Component importa data.ts ni server-only.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { posix } from "node:path";

const SCANNED_DIRS = /^src\/(app|features|engines)\//;
const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
const DATA_FILE = "src/features/terminal/data.ts";

const scannedFiles = (): string[] =>
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
    .split("\n")
    .map((f) => f.trim())
    .filter((f) => SCANNED_DIRS.test(f) && CODE_FILE.test(f) && existsSync(f));

/** Patrones prohibidos en todo archivo escaneado, comentarios incluidos. */
const FORBIDDEN: { label: string; pattern: RegExp }[] = [
  { label: "style={ (estilo en línea, bloqueado por la CSP)", pattern: /\bstyle\s*=\s*\{/ },
  { label: "dangerouslySetInnerHTML", pattern: /dangerouslySetInnerHTML/ },
  { label: "fetch(", pattern: /\bfetch\s*\(/ },
  { label: "XMLHttpRequest", pattern: /XMLHttpRequest/ },
  { label: "WebSocket", pattern: /WebSocket/ },
  { label: "EventSource", pattern: /EventSource/ },
  { label: "eval(", pattern: /\beval\s*\(/ },
  { label: "new Function", pattern: /new\s+Function\b/ },
  { label: "Math.random", pattern: /Math\s*\.\s*random/ },
  { label: "Date.now(", pattern: /Date\s*\.\s*now\s*\(/ },
  { label: "new Date() sin argumentos", pattern: /new\s+Date\s*\(\s*\)/ },
  { label: "http:// o https://", pattern: /https?:\/\//i },
  { label: "next/script", pattern: /["']next\/script["']/ },
  { label: "<script", pattern: /<script\b/i },
];

/** Imports (estáticos, dinámicos o re-exports) de un archivo. */
const importSpecifiers = (text: string): string[] =>
  [
    ...text.matchAll(/\b(?:import|export)\b[^"';]*?\bfrom\s*["']([^"']+)["']/g),
    ...text.matchAll(/\bimport\s*["']([^"']+)["']/g),
    ...text.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g),
  ].map((m) => m[1] ?? "");

const isAdapterImport = (spec: string): boolean => spec.startsWith("@/adapters") || /(^|\/)adapters\//.test(spec);
/** El import apunta a data.ts, por alias (`@/features/terminal/data`) o por ruta relativa. */
const isDataImport = (file: string, spec: string): boolean => {
  const target = spec.startsWith("@/")
    ? `src/${spec.slice(2)}`
    : spec.startsWith(".")
      ? posix.join(posix.dirname(file), spec)
      : spec;
  return target.replace(/\.ts$/, "") === DATA_FILE.replace(/\.ts$/, "");
};
const isClientComponent = (text: string): boolean =>
  /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*["']use client["']/.test(text);

test("hay código para escanear en src/app y src/features", () => {
  const files = scannedFiles();
  assert.ok(
    files.some((f) => f.startsWith("src/app/")),
    "no hay archivos en src/app",
  );
  assert.ok(
    files.some((f) => f.startsWith("src/features/")),
    "no hay archivos en src/features",
  );
});

test("src/app, src/features y src/engines no usan patrones prohibidos", () => {
  const offenders: string[] = [];
  for (const file of scannedFiles()) {
    const text = readFileSync(file, "utf8");
    for (const { label, pattern } of FORBIDDEN) {
      if (pattern.test(text)) offenders.push(`${file}: ${label}`);
    }
  }
  assert.deepEqual(offenders, [], `Usos prohibidos: ${offenders.join("; ")}`);
});

test(`solo ${DATA_FILE} importa el adaptador`, () => {
  const offenders: string[] = [];
  for (const file of scannedFiles()) {
    if (file === DATA_FILE) continue;
    const specs = importSpecifiers(readFileSync(file, "utf8")).filter(isAdapterImport);
    for (const spec of specs) offenders.push(`${file} importa ${spec}`);
  }
  assert.deepEqual(offenders, []);
});

test(`${DATA_FILE} existe y empieza con import "server-only"`, () => {
  assert.ok(existsSync(DATA_FILE), `falta ${DATA_FILE}`);
  const text = readFileSync(DATA_FILE, "utf8");
  const firstStatement = text
    .replace(new RegExp(`^${String.fromCharCode(0xfeff)}`), "")
    .replace(/^(\s*(\/\/[^\n]*|\/\*[\s\S]*?\*\/))*\s*/, "")
    .split("\n")[0]
    ?.trim();
  assert.match(firstStatement ?? "", /^import\s+["']server-only["'];?$/);
});

test('ningún archivo con "use client" importa data.ts ni server-only', () => {
  const offenders: string[] = [];
  for (const file of scannedFiles()) {
    const text = readFileSync(file, "utf8");
    if (!isClientComponent(text)) continue;
    for (const spec of importSpecifiers(text)) {
      if (isDataImport(file, spec) || spec === "server-only") offenders.push(`${file} importa ${spec}`);
    }
  }
  assert.deepEqual(offenders, []);
});
