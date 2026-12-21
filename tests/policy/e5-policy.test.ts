/**
 * Política de E5 (TAREA-07), sin build:
 * - el código del adaptador DEMO, de los motores y de la terminal no nombra tickers, emisores, índices ni
 *   mercados reales, ni el apodo del dólar informal;
 * - el adaptador y los motores no nombran fuentes de datos reales ni tienen URLs;
 * - las series de referencia y los motores nuevos no usan aleatoriedad, reloj del sistema, red ni entorno;
 * - las series de referencia y los instrumentos nuevos se declaran sintéticos; los ADR van en el mercado
 *   EXTERIOR y sin fxVenue; solo acciones y CEDEARs tienen sector;
 * - (TAREA-09) el panel de ADR muestra la aclaración de costos y spread, y la terminal no rotula nada como
 *   arbitraje ni como oportunidad de compra o de venta.
 *
 * El atributo style ya lo controla ui-policy.test.ts sobre todo src/app, src/features y src/engines
 * (archivos versionados y nuevos sin ignorar), así que alcanza a los componentes de E5.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createDemoProvider, demoInstrumentKeys } from "../../src/adapters/demo/index.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs|css)$/;

const listFiles = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
        const full = join(dir, entry.name);
        return entry.isDirectory() ? listFiles(full) : [full];
      })
    : [];

const codeFiles = (...dirs: string[]): string[] =>
  dirs.flatMap((d) => listFiles(join(ROOT, d))).filter((f) => CODE_FILE.test(f));

const rel = (file: string): string => relative(ROOT, file).replace(/\\/g, "/");

/** Tickers, emisores, índices y mercados reales; el apodo del dólar informal. Palabra completa, sin mayúsculas. */
const REAL_WORDS = [
  "GGAL",
  "YPF",
  "YPFD",
  "PAM",
  "PAMP",
  "BMA",
  "CEPU",
  "TGS",
  "TGSU2",
  "LOMA",
  "CRESY",
  "CRES",
  "BBAR",
  "SUPV",
  "EDN",
  "TEO",
  "TECO2",
  "BNA",
  "EMBI",
  "NYSE",
  "Nasdaq",
  "Merval",
  "blue",
];
const REAL_WORD = new RegExp(`(?<![A-Za-z0-9_])(${REAL_WORDS.join("|")})(?![A-Za-z0-9_])`, "i");

/** Fuentes de datos reales (las del ZIP y otras habituales) y URLs. */
const REAL_SOURCES: { label: string; pattern: RegExp }[] = [
  { label: "dolarapi", pattern: /dolarapi/i },
  { label: "argentinadatos", pattern: /argentinadatos/i },
  { label: "bcra.gob", pattern: /bcra\.gob/i },
  { label: "yahoo", pattern: /yahoo/i },
  { label: "alphavantage", pattern: /alpha\s*vantage/i },
  { label: "polygon", pattern: /polygon/i },
  { label: "finnhub", pattern: /finnhub/i },
  { label: "URL http(s)", pattern: /https?:\/\//i },
];

const NEW_PURE_FILES = [
  "src/adapters/demo/reference.ts",
  "src/engines/fx.ts",
  "src/engines/adr.ts",
  "src/engines/sectors.ts",
  "src/engines/country-risk.ts",
];

const NONDETERMINISTIC: { label: string; pattern: RegExp }[] = [
  { label: "Math.random", pattern: /Math\s*\.\s*random/ },
  { label: "Date.now", pattern: /Date\s*\.\s*now/ },
  { label: "new Date() sin argumentos", pattern: /new\s+Date\s*\(\s*\)/ },
  { label: "fetch", pattern: /\bfetch\b/ },
  { label: "process.env", pattern: /process\s*\.\s*env/ },
];

const provider = (): ReturnType<typeof createDemoProvider> =>
  createDemoProvider({ seed: 42, asOfUtc: "2026-10-20T18:30:00Z" });

test("hay código para escanear en el adaptador DEMO, los motores y la terminal", () => {
  for (const dir of ["src/adapters/demo", "src/engines", "src/features"]) {
    assert.ok(codeFiles(dir).length > 0, `no hay código en ${dir}`);
  }
});

test("el adaptador DEMO, los motores y la terminal no nombran tickers, índices, mercados ni apodos reales", () => {
  const offenders: string[] = [];
  for (const file of codeFiles("src/adapters/demo", "src/engines", "src/features")) {
    const lines = readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, i) => {
      const m = REAL_WORD.exec(line);
      if (m) offenders.push(`${rel(file)}:${String(i + 1)}: «${m[1] ?? ""}»`);
    });
  }
  assert.deepEqual(offenders, [], `Nombres reales: ${offenders.join("; ")}`);
});

test("el adaptador DEMO y los motores no nombran fuentes de datos reales ni tienen URLs", () => {
  const offenders: string[] = [];
  for (const file of codeFiles("src/adapters/demo", "src/engines")) {
    const text = readFileSync(file, "utf8");
    for (const { label, pattern } of REAL_SOURCES) {
      if (pattern.test(text)) offenders.push(`${rel(file)}: ${label}`);
    }
  }
  assert.deepEqual(offenders, [], `Fuentes reales o URLs: ${offenders.join("; ")}`);
});

test("las series de referencia y los motores de E5 no usan aleatoriedad, reloj, red ni entorno", () => {
  const offenders: string[] = [];
  for (const file of NEW_PURE_FILES) {
    const full = join(ROOT, file);
    assert.ok(existsSync(full), `falta ${file}`);
    const text = readFileSync(full, "utf8");
    for (const { label, pattern } of NONDETERMINISTIC) {
      if (pattern.test(text)) offenders.push(`${file}: ${label}`);
    }
  }
  assert.deepEqual(offenders, [], `Usos prohibidos: ${offenders.join("; ")}`);
});

test("las series de referencia se declaran sintéticas", async () => {
  const series = await provider().listReferenceSeries();
  assert.deepEqual(
    series.map((s) => s.seriesId),
    ["fx_official", "fx_mep", "fx_ccl", "fx_informal", "country_risk"],
  );
  for (const s of series) {
    assert.ok(s.name.endsWith("(sintético)"), `${s.seriesId}: nombre sin "(sintético)" al final: ${s.name}`);
    assert.doesNotMatch(s.name, REAL_WORD, `${s.seriesId}: nombre con un término real: ${s.name}`);
  }
});

test("los ADR son sintéticos, van en el mercado EXTERIOR y no llevan fxVenue", async () => {
  const instruments = await provider().listInstruments({});
  const adrs = instruments.filter((i) => i.assetClass === "adr");
  assert.equal(adrs.length, 3, "se autorizaron tres ADR");
  const localIds = new Set(instruments.filter((i) => i.assetClass === "equity").map((i) => i.instrumentId));
  for (const inst of adrs) {
    assert.ok(inst.name.endsWith("(sintético)"), `nombre sin "(sintético)" al final: ${inst.name}`);
    assert.ok(inst.instrumentId.startsWith("demo-"), `instrumentId sin prefijo demo-: ${inst.instrumentId}`);
    assert.doesNotMatch(inst.name, REAL_WORD, `nombre con un término real: ${inst.name}`);
    assert.ok(inst.adr, `${inst.instrumentId}: sin metadatos adr`);
    assert.ok(localIds.has(inst.adr.localInstrumentId), `${inst.instrumentId}: la local no es una acción DEMO`);
  }

  const adrIds = new Set(adrs.map((a) => a.instrumentId));
  const adrKeys = demoInstrumentKeys().filter((k) => adrIds.has(k.instrumentId));
  assert.deepEqual(
    adrKeys.map((k) => k.symbol).sort(),
    ["DEMOALFAADR", "DEMOBETAADR", "DEMOGAMMAADR"],
    "símbolos de los ADR",
  );
  for (const key of adrKeys) {
    assert.ok(key.symbol.startsWith("DEMO"), `símbolo sin DEMO: ${key.symbol}`);
    assert.equal(key.market, "EXTERIOR", `${key.symbol}: market`);
    assert.equal(Object.hasOwn(key, "fxVenue"), false, `${key.symbol}: un ADR no lleva fxVenue`);
  }
  for (const key of demoInstrumentKeys()) {
    if (key.market === "EXTERIOR") assert.ok(adrIds.has(key.instrumentId), `${key.symbol}: EXTERIOR sin ser ADR`);
  }
});

test("solo las acciones y los CEDEARs tienen sector, y los sectores son DEMO", async () => {
  const instruments = await provider().listInstruments({});
  const withSector = instruments.filter((i) => i.sector !== undefined);
  assert.ok(withSector.length > 0, "ningún instrumento tiene sector");
  for (const inst of instruments) {
    if (inst.sector === undefined) continue;
    assert.ok(
      inst.assetClass === "equity" || inst.assetClass === "cedear",
      `${inst.instrumentId} (${inst.assetClass}) tiene sector`,
    );
    assert.ok(inst.sector.sectorId.startsWith("demo-"), `sectorId sin prefijo demo-: ${inst.sector.sectorId}`);
    assert.doesNotMatch(inst.sector.name, REAL_WORD, `sector con un término real: ${inst.sector.name}`);
  }
});

/** Lo que Etapa 1 prohíbe rotular (valor relativo: "nunca rotulado como arbitraje") y lo que leería como consejo. */
const OPERATION_WORDS = /arbitraj|oportunidad(es)? de (compra|venta)/i;

test("(TAREA-09) la terminal y los motores no hablan de arbitraje ni de oportunidades de compra o de venta", () => {
  const files = codeFiles("src/features/terminal", "src/engines", "src/app");
  assert.ok(files.length > 0);
  for (const file of files) {
    assert.doesNotMatch(readFileSync(file, "utf8"), OPERATION_WORDS, rel(file));
  }
});

test("(TAREA-09) el panel de ADR muestra la aclaración de costos y spread con el texto exacto", () => {
  const build = readFileSync(join(ROOT, "src/features/terminal/build.ts"), "utf8");
  assert.ok(
    build.includes(
      '"El CCL implícito no contempla costos de operación ni spread y no representa una oportunidad de operación."',
    ),
    "build.ts no tiene la aclaración exacta",
  );
  assert.match(build, /costsNote: ADR_COSTS_NOTE/, "el modelo del panel de ADR no lleva la aclaración");
  const panel = readFileSync(join(ROOT, "src/features/terminal/components/AdrPanel.tsx"), "utf8");
  assert.match(panel, /\{adrs\.costsNote\}/, "AdrPanel no muestra la aclaración");
});
