/**
 * Política DEMO y licencias (documento de Etapa 1, regla 2):
 * el código no contiene URLs ni hosts de BYMA, ni archivos .env versionados.
 * La documentación sí puede nombrar a BYMA; esta prueba revisa solo código y configuración.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const trackedFiles = (): string[] =>
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" })
    .split("\n")
    .filter((f) => f && existsSync(f));

const CODE_FILE = /\.(ts|tsx|js|mjs|cjs|json|ya?ml|css)$/;
const EXCLUDED = new Set(["package-lock.json", "tests/policy/demo-policy.test.ts"]);
const FORBIDDEN_HOSTS = [/bymadata\.com\.ar/i, /byma\.com\.ar/i, /vanoms-be-core/i];

test("el código no referencia hosts ni endpoints de BYMA", () => {
  const offenders: string[] = [];
  for (const file of trackedFiles()) {
    if (!CODE_FILE.test(file) || EXCLUDED.has(file)) continue;
    const text = readFileSync(file, "utf8");
    for (const pattern of FORBIDDEN_HOSTS) {
      if (pattern.test(text)) offenders.push(`${file} (${pattern.source})`);
    }
  }
  assert.deepEqual(offenders, [], `Referencias prohibidas: ${offenders.join(", ")}`);
});

test("no hay archivos .env versionados, salvo la plantilla", () => {
  const envFiles = trackedFiles().filter((f) => /(^|\/)\.env/.test(f) && !f.endsWith(".env.example"));
  assert.deepEqual(envFiles, []);
});

test("la plantilla .env.example no contiene valores secretos", () => {
  const lines = readFileSync(".env.example", "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.startsWith("#"));
  for (const line of lines) {
    assert.match(line, /^DATA_MODE=DEMO$/, `Variable no esperada en .env.example: ${line}`);
  }
});
