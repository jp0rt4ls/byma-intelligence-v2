/**
 * Política del adaptador DEMO (TAREA-03, B1):
 * - el código de src/adapters/demo/ no usa aleatoriedad del sistema, reloj del sistema, red ni archivos;
 * - todo instrumento es ficticio: symbol con prefijo DEMO, nombre con "(sintético)", sin tickers ni emisores reales;
 * - el proveedor es DEMO, sin tiempo real, y toda procedencia es sintética y sin licencia.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import type { DataProvenance } from "../../src/domain/contracts.ts";
import { createDemoProvider, demoInstrumentKeys } from "../../src/adapters/demo/index.ts";

const DEMO_DIR = fileURLToPath(new URL("../../src/adapters/demo/", import.meta.url));

const listFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(full) : [full];
  });

const NODE_IO_MODULES = "fs|fs/promises|http|https|http2|net|tls|dgram|child_process|worker_threads";

/** Patrones prohibidos en cualquier archivo de src/adapters/demo/, comentarios y README incluidos. */
const FORBIDDEN: { label: string; pattern: RegExp }[] = [
  { label: "Math.random", pattern: /Math\s*\.\s*random/ },
  { label: "Date.now", pattern: /Date\s*\.\s*now/ },
  { label: "new Date() sin argumentos", pattern: /new\s+Date\s*\(\s*\)/ },
  { label: "Date() como función (hora actual)", pattern: /(?<![\w.$]|new\s)Date\s*\(\s*\)/ },
  { label: "performance.now", pattern: /performance\s*\.\s*now/ },
  { label: "process.hrtime", pattern: /process\s*\.\s*hrtime/ },
  { label: "aleatoriedad criptográfica", pattern: /getRandomValues|randomUUID|randomBytes|randomInt/ },
  { label: "fetch(", pattern: /fetch\s*\(/ },
  { label: "XMLHttpRequest / WebSocket", pattern: /XMLHttpRequest|WebSocket/ },
  { label: "http://", pattern: /http:\/\//i },
  { label: "https://", pattern: /https:\/\//i },
  { label: "eval / Function", pattern: /\beval\s*\(|new\s+Function\s*\(/ },
  {
    label: "módulo de E/S de Node (fs, http, https, net…)",
    pattern: new RegExp(`["'\`](node:)?(${NODE_IO_MODULES})["'\`]`),
  },
];

/** Tickers y emisores reales (BYMA y EE. UU.) que no pueden aparecer en el universo DEMO. */
const REAL_TICKERS = new Set([
  "GGAL",
  "YPF",
  "YPFD",
  "PAMP",
  "BMA",
  "BBAR",
  "SUPV",
  "ALUA",
  "TXAR",
  "TECO2",
  "TGSU2",
  "TGNO4",
  "CEPU",
  "EDN",
  "CRES",
  "LOMA",
  "COME",
  "MIRG",
  "BYMA",
  "VALO",
  "TRAN",
  "CVH",
  "HARG",
  "AL30",
  "AL29",
  "AL35",
  "AE38",
  "AL41",
  "GD29",
  "GD30",
  "GD35",
  "GD38",
  "GD41",
  "GD46",
  "MERV",
  "MERVAL",
  "AAPL",
  "MSFT",
  "GOOGL",
  "GOOG",
  "AMZN",
  "META",
  "TSLA",
  "NVDA",
  "KO",
  "MELI",
  "SPY",
  "QQQ",
  "DIA",
  "JPM",
  "WMT",
  "DIS",
  "NFLX",
  "BABA",
  "VIST",
  "GLOB",
]);
const REAL_NAMES =
  /\b(galicia|ypf|pampa|macro|bbva|supervielle|aluar|ternium|telecom|transportadora|central puerto|edenor|cresud|loma negra|mirgor|mercadolibre|merval|apple|microsoft|alphabet|google|amazon|tesla|nvidia|coca[- ]?cola|meta platforms|bonar|globant|vista energy)\b/i;

const assertProvenance = (p: DataProvenance, where: string): void => {
  assert.equal(p.mode, "DEMO", `${where}: mode`);
  assert.equal(p.synthetic, true, `${where}: synthetic`);
  assert.equal(Object.hasOwn(p, "licenseId"), false, `${where}: licenseId no debe existir`);
};

const provider = (): ReturnType<typeof createDemoProvider> =>
  createDemoProvider({ seed: 42, asOfUtc: "2026-10-20T18:30:00Z" });

test("src/adapters/demo/ tiene código TypeScript (el escaneo no pasa vacío)", () => {
  const tsFiles = listFiles(DEMO_DIR).filter((f) => f.endsWith(".ts"));
  assert.ok(tsFiles.length > 0, "No hay archivos .ts en src/adapters/demo/");
});

test("src/adapters/demo/ no usa aleatoriedad ni reloj del sistema, red, archivos ni eval", () => {
  const offenders: string[] = [];
  for (const file of listFiles(DEMO_DIR)) {
    const text = readFileSync(file, "utf8");
    for (const { label, pattern } of FORBIDDEN) {
      if (pattern.test(text)) offenders.push(`${relative(DEMO_DIR, file)}: ${label}`);
    }
  }
  assert.deepEqual(offenders, [], `Usos prohibidos: ${offenders.join("; ")}`);
});

test("todo symbol de demoInstrumentKeys() empieza con DEMO y no es un ticker real", () => {
  const keys = demoInstrumentKeys();
  assert.ok(keys.length > 0, "demoInstrumentKeys() vacío");
  for (const key of keys) {
    assert.ok(key.symbol.startsWith("DEMO"), `symbol sin prefijo DEMO: ${key.symbol}`);
    assert.ok(key.instrumentId.startsWith("demo-"), `instrumentId sin prefijo demo-: ${key.instrumentId}`);
    const rest = key.symbol
      .slice(4)
      .replace(/[^A-Z0-9]/gi, "")
      .toUpperCase();
    assert.ok(!REAL_TICKERS.has(rest), `symbol que replica un ticker real: ${key.symbol}`);
  }
});

test("todo instrumento se declara sintético y no nombra emisores reales", async () => {
  const instruments = await provider().listInstruments({});
  assert.ok(instruments.length > 0, "listInstruments({}) vacío");
  for (const inst of instruments) {
    assert.ok(inst.name.includes("(sintético)"), `name sin "(sintético)": ${inst.name}`);
    assert.doesNotMatch(inst.name, REAL_NAMES, `name con emisor real: ${inst.name}`);
    const underlying = inst.cedear?.underlying ?? inst.option?.underlying;
    if (underlying !== undefined) {
      assert.ok(underlying.startsWith("DEMO"), `subyacente sin prefijo DEMO: ${underlying}`);
    }
  }
});

test("el proveedor es DEMO, sin tiempo real, y su procedencia es sintética y sin licencia", async () => {
  const p = provider();
  assert.equal(p.mode, "DEMO");
  assert.equal(p.capabilities().realtime, false);

  const [key] = demoInstrumentKeys();
  assert.ok(key, "sin claves");

  const { provenance: barsProv } = await p.getBars(key, "1D", "2026-10-01T00:00:00Z", "2026-10-20T00:00:00Z");
  assertProvenance(barsProv, "getBars");

  for (const quote of await p.getQuotes(demoInstrumentKeys())) {
    assertProvenance(quote.provenance, `getQuotes ${quote.key.symbol}`);
  }

  const session = await p.getSession("2026-10-20");
  assertProvenance(session.provenance, "getSession");
});
