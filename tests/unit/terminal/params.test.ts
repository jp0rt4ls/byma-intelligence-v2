import { test } from "node:test";
import assert from "node:assert/strict";
import {
  COMPARE_NONE,
  DEFAULT_PARAMS,
  filterRows,
  hrefFor,
  parseParams,
} from "../../../src/features/terminal/params.ts";
import type { TerminalParams } from "../../../src/features/terminal/types.ts";

const SYMBOLS = ["DEMOALFA", "DEMOBETA", "DEMOGAMMA", "DEMODELTAC", "DEMOETA36D", "DEMOINDICE"];
const INDEX = "DEMOINDICE";

test("sin parámetros: predeterminados y sin avisos", () => {
  const { params, notices } = parseParams({}, SYMBOLS, INDEX);
  assert.deepEqual(params, { ...DEFAULT_PARAMS });
  assert.deepEqual(params, {
    symbol: "DEMOALFA",
    range: "1A",
    type: "area",
    sma: true,
    query: "",
    compare: [],
    compareNone: false,
    currency: "ars",
  });
  assert.deepEqual(notices, []);
});

test("valores válidos se aceptan", () => {
  const { params, notices } = parseParams(
    {
      simbolo: "DEMOBETA",
      rango: "5A",
      tipo: "velas",
      medias: "0",
      buscar: "  gam ",
      comparar: "DEMOGAMMA,DEMOETA36D",
      moneda: "usd",
    },
    SYMBOLS,
    INDEX,
  );
  assert.deepEqual(notices, []);
  assert.deepEqual(params, {
    symbol: "DEMOBETA",
    range: "5A",
    type: "velas",
    sma: false,
    query: "gam",
    compare: ["DEMOGAMMA", "DEMOETA36D"],
    compareNone: false,
    currency: "usd",
  });
});

test("valores inválidos: no lanza, usa el predeterminado y avisa", () => {
  const { params, notices } = parseParams(
    { simbolo: "NOEXISTE", rango: "7X", tipo: "torta", medias: "quizas" },
    SYMBOLS,
    INDEX,
  );
  assert.deepEqual(params, { ...DEFAULT_PARAMS });
  assert.equal(notices.length, 4);
  for (const n of notices) assert.equal(typeof n, "string");
});

test("un valor crudo largo no se repite entero en el aviso", () => {
  const long = "X".repeat(500);
  const { notices } = parseParams({ simbolo: long, rango: long }, SYMBOLS, INDEX);
  assert.equal(notices.length, 2);
  for (const n of notices) {
    assert.ok(!n.includes("X".repeat(41)), n);
    assert.ok(n.length < 200, n);
  }
});

test("parámetro repetido: se usa el primero", () => {
  const { params, notices } = parseParams({ rango: ["3M", "5A"] }, SYMBOLS, INDEX);
  assert.equal(params.range, "3M");
  assert.equal(notices.length, 1);
});

test("buscar se recorta a 40 caracteres", () => {
  const { params } = parseParams({ buscar: "a".repeat(100) }, SYMBOLS, INDEX);
  assert.equal(params.query.length, 40);
});

test("comparar: más de 3, índice, repetidos e inválidos se ignoran con aviso", () => {
  const more = parseParams({ comparar: "DEMOALFA,DEMOBETA,DEMOGAMMA,DEMODELTAC" }, SYMBOLS, INDEX);
  assert.deepEqual(more.params.compare, ["DEMOALFA", "DEMOBETA", "DEMOGAMMA"]);
  assert.equal(more.notices.length, 1);

  const mixed = parseParams({ comparar: "DEMOINDICE,DEMOALFA,demoalfa,NADA" }, SYMBOLS, INDEX);
  assert.deepEqual(mixed.params.compare, ["DEMOALFA"]);
  assert.equal(mixed.notices.length, 3);
});

test("hrefFor: predeterminado es /, orden fijo y vuelta", () => {
  assert.equal(hrefFor({ ...DEFAULT_PARAMS }), "/");
  const p: TerminalParams = {
    symbol: "DEMOBETA",
    range: "1M",
    type: "linea",
    sma: false,
    query: "año ñ",
    compare: ["DEMOGAMMA", "DEMOALFA"],
    compareNone: false,
    currency: "usd",
  };
  const href = hrefFor(p);
  assert.ok(href.startsWith("/?simbolo=DEMOBETA&rango=1M&tipo=linea&medias=0&buscar="), href);
  const search = Object.fromEntries(new URLSearchParams(href.slice(2)));
  assert.deepEqual(parseParams(search, SYMBOLS, INDEX), { params: p, notices: [], open: false, signal: null });
  assert.equal(
    hrefFor(p, { symbol: "DEMOALFA", range: "1A", type: "area", sma: true, query: "", compare: [], currency: "ars" }),
    "/",
  );
  assert.ok(href.endsWith("&moneda=usd"), href);
  assert.equal(hrefFor({ ...DEFAULT_PARAMS }, { range: "5A" }), "/?rango=5A");
});

test("filterRows: sin distinguir mayúsculas ni tildes", () => {
  const rows = [
    { symbol: "DEMOALFA", name: "Alfa Energía (sintético)" },
    { symbol: "DEMOBETA", name: "Beta Bancos (sintético)" },
  ];
  assert.deepEqual(
    filterRows(rows, "ENERGIA").map((r) => r.symbol),
    ["DEMOALFA"],
  );
  assert.deepEqual(
    filterRows(rows, "demob").map((r) => r.symbol),
    ["DEMOBETA"],
  );
  assert.equal(filterRows(rows, "").length, 2);
  assert.equal(filterRows(rows, "zzz").length, 0);
});

// Regresión de AUDITORIA-05, observación 1: quitar la última especie del comparador.
test("comparar=ninguna: selección vacía explícita, distinta del predeterminado", () => {
  const none = parseParams({ comparar: COMPARE_NONE }, SYMBOLS, INDEX);
  assert.deepEqual(none.notices, []);
  assert.deepEqual(none.params.compare, []);
  assert.equal(none.params.compareNone, true);
  assert.equal(hrefFor(none.params), "/?comparar=ninguna");

  // Sin parámetro: vacío pero no explícito (el comparador usa el seleccionado).
  assert.equal(parseParams({}, SYMBOLS, INDEX).params.compareNone, false);
  assert.equal(parseParams({ comparar: "" }, SYMBOLS, INDEX).params.compareNone, false);

  // Mayúsculas indistintas; una especie válida tiene prioridad sobre «ninguna».
  assert.equal(parseParams({ comparar: "NINGUNA" }, SYMBOLS, INDEX).params.compareNone, true);
  const mixed = parseParams({ comparar: "ninguna,DEMOBETA" }, SYMBOLS, INDEX);
  assert.deepEqual(mixed.params.compare, ["DEMOBETA"]);
  assert.equal(mixed.params.compareNone, false);
});

test("hrefFor: quitar la última especie lleva a comparar=ninguna y se conserva en otros enlaces", () => {
  const one = parseParams({ comparar: "DEMOBETA", rango: "5A" }, SYMBOLS, INDEX).params;
  const removed = hrefFor(one, { compare: [], compareNone: true });
  assert.equal(removed, "/?rango=5A&comparar=ninguna");
  const back = parseParams(Object.fromEntries(new URLSearchParams(removed.slice(2))), SYMBOLS, INDEX).params;
  assert.equal(back.compareNone, true);
  assert.equal(hrefFor(back, { symbol: "DEMOGAMMA" }), "/?simbolo=DEMOGAMMA&rango=5A&comparar=ninguna");
  // Sumar una especie desde «ninguna» vuelve a una lista normal.
  assert.equal(hrefFor(back, { compare: ["DEMOGAMMA"], compareNone: false }), "/?rango=5A&comparar=DEMOGAMMA");
});

test("moneda: ars y usd, sin distinguir mayúsculas; inválida se ignora con aviso", () => {
  assert.equal(parseParams({}, SYMBOLS, INDEX).params.currency, "ars");
  assert.equal(parseParams({ moneda: "usd" }, SYMBOLS, INDEX).params.currency, "usd");
  const upper = parseParams({ moneda: "  USD " }, SYMBOLS, INDEX);
  assert.equal(upper.params.currency, "usd");
  assert.deepEqual(upper.notices, []);
  assert.equal(parseParams({ moneda: "ARS" }, SYMBOLS, INDEX).params.currency, "ars");
  const bad = parseParams({ moneda: "eur" }, SYMBOLS, INDEX);
  assert.equal(bad.params.currency, "ars");
  assert.deepEqual(bad.notices, ["La moneda «eur» no existe; se muestra en la moneda de negociación."]);
  const long = parseParams({ moneda: "x".repeat(60) }, SYMBOLS, INDEX);
  assert.ok(long.notices[0]?.includes(`«${"x".repeat(40)}…»`), long.notices[0]);
});

test("hrefFor: moneda=usd solo con usd y se conserva en todos los enlaces", () => {
  assert.equal(hrefFor({ ...DEFAULT_PARAMS }, { currency: "ars" }), "/");
  assert.equal(hrefFor({ ...DEFAULT_PARAMS }, { currency: "usd" }), "/?moneda=usd");
  const usd = parseParams({ moneda: "usd", rango: "5A" }, SYMBOLS, INDEX).params;
  assert.equal(hrefFor(usd, { symbol: "DEMOBETA" }), "/?simbolo=DEMOBETA&rango=5A&moneda=usd");
  const back = parseParams(Object.fromEntries(new URLSearchParams("rango=5A&moneda=usd")), SYMBOLS, INDEX);
  assert.deepEqual(back, { params: usd, notices: [], open: false, signal: null });
  assert.equal(hrefFor(usd, { currency: "ars" }), "/?rango=5A");
});
