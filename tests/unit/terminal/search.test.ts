/**
 * Buscador global (TAREA-11, historia B4 de Etapa 1): `ir=1` como intención transitoria, resolución de la
 * búsqueda y coherencia del modelo con la ficha abierta.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoProvider, demoInstrumentKeys } from "../../../src/adapters/demo/index.ts";
import { buildTerminalModel } from "../../../src/features/terminal/build.ts";
import { TERMINAL_AS_OF_UTC, TERMINAL_SEED } from "../../../src/features/terminal/config.ts";
import { hrefFor, parseParams, resolveSearch, type SearchParamsInput } from "../../../src/features/terminal/params.ts";
import type { TerminalModel } from "../../../src/features/terminal/types.ts";

const provider = createDemoProvider({ seed: TERMINAL_SEED, asOfUtc: TERMINAL_AS_OF_UTC });
const keys = demoInstrumentKeys().filter((k) => k.market === "BYMA");
const adrKeys = demoInstrumentKeys().filter((k) => k.market === "EXTERIOR");
const SYMBOLS = keys.map((k) => k.symbol);
const INDEX = "DEMOINDICE";

function load(search: SearchParamsInput): Promise<TerminalModel> {
  return buildTerminalModel(provider, keys, parseParams(search, SYMBOLS, INDEX), adrKeys);
}

let rowsCache: TerminalModel["rows"] | null = null;
async function rows(): Promise<TerminalModel["rows"]> {
  rowsCache ??= (await load({})).rows;
  return rowsCache;
}

test("ir: «1» (con espacios) pide abrir; otro valor avisa; repetido usa el primero y avisa", () => {
  assert.equal(parseParams({}, SYMBOLS, INDEX).open, false);
  assert.equal(parseParams({ ir: "1" }, SYMBOLS, INDEX).open, true);
  assert.equal(parseParams({ ir: " 1 " }, SYMBOLS, INDEX).open, true);
  const bad = parseParams({ ir: "2" }, SYMBOLS, INDEX);
  assert.equal(bad.open, false);
  assert.ok(
    bad.notices.some((n) => n.includes("«2» de ir no es válido")),
    bad.notices.join(" | "),
  );
  const repeated = parseParams({ ir: ["1", "0"] }, SYMBOLS, INDEX);
  assert.equal(repeated.open, true);
  assert.ok(
    repeated.notices.some((n) => n.includes("«ir» se repitió")),
    repeated.notices.join(" | "),
  );
});

test("ir es transitorio: no está en los parámetros y hrefFor nunca lo genera", () => {
  const parsed = parseParams({ ir: "1", buscar: "beta", rango: "1M" }, SYMBOLS, INDEX);
  assert.ok(!("open" in parsed.params));
  for (const href of [hrefFor(parsed.params), hrefFor(parsed.params, { symbol: "DEMOGAMMA" })]) {
    assert.ok(!href.includes("ir="), href);
  }
});

test("resolución: vacía o con espacios no hace nada; sin ir tampoco", async () => {
  const r = await rows();
  for (const buscar of ["", "   "]) {
    const { params } = parseParams({ buscar, ir: "1" }, SYMBOLS, INDEX);
    const res = resolveSearch(params, true, r);
    assert.equal(res.outcome, null, JSON.stringify(buscar));
    assert.equal(res.params, params);
  }
  const { params } = parseParams({ buscar: "beta" }, SYMBOLS, INDEX);
  assert.equal(resolveSearch(params, false, r).outcome, null);
});

test("resolución: símbolo exacto (sin mayúsculas) gana entre varias coincidencias; único resultado; tildes", async () => {
  const r = await rows();
  const res = (buscar: string) => resolveSearch(parseParams({ buscar }, SYMBOLS, INDEX).params, true, r);
  // «demoalfa» coincide con DEMOALFA y DEMOALFAC1500: el exacto gana.
  assert.deepEqual(res("demoalfa").outcome, { kind: "opened", query: "demoalfa", symbol: "DEMOALFA" });
  assert.deepEqual(res("beta").outcome, { kind: "opened", query: "beta", symbol: "DEMOBETA" });
  // Por nombre y sin tilde: «epsilon» encuentra «CEDEAR Demo Épsilon».
  assert.deepEqual(res("epsilon").outcome, { kind: "opened", query: "epsilon", symbol: "DEMOEPSIC" });
  assert.deepEqual(res("ÉPSILON").outcome, { kind: "opened", query: "ÉPSILON", symbol: "DEMOEPSIC" });
  assert.deepEqual(res("demo").outcome, { kind: "multiple", query: "demo", count: 10 });
  assert.deepEqual(res("zzz").outcome, { kind: "none", query: "zzz" });
});

test("resolución: devuelve parámetros nuevos sin mutar los recibidos", async () => {
  const { params } = parseParams({ buscar: "beta", simbolo: "DEMOGAMMA" }, SYMBOLS, INDEX);
  const before = JSON.stringify(params);
  const res = resolveSearch(params, true, await rows());
  assert.equal(JSON.stringify(params), before);
  assert.equal(res.params.symbol, "DEMOBETA");
  assert.equal(res.params.query, "");
  assert.notEqual(res.params, params);
});

test("modelo: la ficha abierta es la misma en el gráfico, la lectura, el comparador y los parámetros", async () => {
  const m = await load({ buscar: "beta", ir: "1", rango: "1M", moneda: "usd", tipo: "velas", medias: "0" });
  assert.deepEqual(m.search, { kind: "opened", query: "beta", symbol: "DEMOBETA" });
  assert.equal(m.params.symbol, "DEMOBETA");
  assert.equal(m.params.query, "");
  assert.equal(m.selected.symbol, "DEMOBETA");
  assert.equal(m.chart.symbol, "DEMOBETA");
  assert.equal(m.insights.symbol, "DEMOBETA");
  // Comparador predeterminado: usa la ficha abierta.
  assert.ok(m.comparator.series.some((s) => s.symbol === "DEMOBETA"));
  // El resto de los controles se conserva.
  assert.equal(m.params.range, "1M");
  assert.equal(m.params.currency, "usd");
  assert.equal(m.params.type, "velas");
  assert.equal(m.params.sma, false);
  // La lista no queda filtrada.
  assert.equal(m.panelRows.length, 10);
  assert.equal(hrefFor(m.params), "/?simbolo=DEMOBETA&rango=1M&tipo=velas&medias=0&moneda=usd");
});

test("modelo: con comparar=ninguna explícito, se conserva al abrir", async () => {
  const m = await load({ buscar: "gamma", ir: "1", comparar: "ninguna" });
  assert.equal(m.selected.symbol, "DEMOGAMMA");
  assert.equal(m.params.compareNone, true);
  assert.equal(hrefFor(m.params), "/?simbolo=DEMOGAMMA&comparar=ninguna");
});

test("modelo: varios resultados o ninguno conservan la ficha y filtran la lista", async () => {
  const many = await load({ buscar: "demo", ir: "1", simbolo: "DEMOGAMMA" });
  assert.deepEqual(many.search, { kind: "multiple", query: "demo", count: 10 });
  assert.equal(many.selected.symbol, "DEMOGAMMA");
  assert.equal(many.params.query, "demo");
  const none = await load({ buscar: "zzz", ir: "1" });
  assert.deepEqual(none.search, { kind: "none", query: "zzz" });
  assert.equal(none.selected.symbol, "DEMOALFA");
  assert.equal(none.panelRows.length, 0);
  // Sin ir, como antes (decisión 0009): filtra sin cambiar la selección.
  const plain = await load({ buscar: "beta", simbolo: "DEMOGAMMA" });
  assert.equal(plain.search, null);
  assert.equal(plain.selected.symbol, "DEMOGAMMA");
});
