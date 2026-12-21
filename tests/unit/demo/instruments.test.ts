import { test } from "node:test";
import assert from "node:assert/strict";
import { demoInstrumentKeys } from "../../../src/adapters/demo/index.ts";
import type { AssetClass, InstrumentMeta } from "../../../src/domain/contracts.ts";
import { ISO_UTC_MS, at, provider } from "./helpers.ts";

const ALL_CLASSES: AssetClass[] = [
  "equity",
  "cedear",
  "sovereign_bond",
  "lecap",
  "boncap",
  "corporate_bond",
  "repo",
  "option",
  "index",
  "adr",
];
const BOND_CLASSES: AssetClass[] = ["sovereign_bond", "lecap", "boncap", "corporate_bond"];
const REQUIRED_CLASSES: AssetClass[] = ["equity", "cedear", "sovereign_bond", "index"];

/** TAREA-07 (D1): los 10 locales de B1 y solo los tres ADR autorizados. */
const ADR_IDS = ["demo-alfa-adr", "demo-beta-adr", "demo-gamma-adr"];
const SECTORS: Readonly<Record<string, string>> = {
  "demo-alfa": "demo-finanzas",
  "demo-beta": "demo-energia",
  "demo-gamma": "demo-energia",
  "demo-delta-cedear": "demo-tecnologia",
  "demo-epsilon-cedear": "demo-tecnologia",
};

test("10 instrumentos locales y 3 ADR, con las clases mínimas e identificadores únicos", async () => {
  const metas = await provider().listInstruments({});
  assert.equal(metas.length, 13);
  assert.deepEqual(
    metas.slice(10).map((m) => m.instrumentId),
    ADR_IDS,
  );
  assert.ok(metas.slice(0, 10).every((m) => m.assetClass !== "adr"));
  const classes = new Set(metas.map((m) => m.assetClass));
  for (const c of REQUIRED_CLASSES) assert.ok(classes.has(c), `falta la clase ${c}`);
  assert.equal(new Set(metas.map((m) => m.instrumentId)).size, metas.length, "instrumentId repetido");
});

test("nombres e identificadores sintéticos", async () => {
  const metas = await provider().listInstruments({});
  for (const m of metas) {
    assert.ok(m.instrumentId.startsWith("demo-"), `instrumentId ${m.instrumentId}`);
    assert.ok(m.name.endsWith("(sintético)"), `name ${m.name}`);
    assert.ok(ALL_CLASSES.includes(m.assetClass));
    assert.ok(m.metadataVersion.length > 0);
    assert.match(m.validFromUtc, ISO_UTC_MS, `${m.instrumentId}: validFromUtc`);
  }
  const keys = demoInstrumentKeys();
  assert.equal(new Set(keys.map((k) => k.symbol)).size, keys.length, "symbol repetido");
  for (const k of keys) assert.ok(k.symbol.startsWith("DEMO"), `symbol ${k.symbol}`);
});

test("campos de clase solo en su clase; subyacentes ficticios", async () => {
  const metas = await provider().listInstruments({});
  for (const m of metas) {
    const isBond = BOND_CLASSES.includes(m.assetClass);
    assert.equal("bond" in m, isBond, `${m.instrumentId} (${m.assetClass}): bond`);
    assert.equal("cedear" in m, m.assetClass === "cedear", `${m.instrumentId} (${m.assetClass}): cedear`);
    assert.equal("option" in m, m.assetClass === "option", `${m.instrumentId} (${m.assetClass}): option`);
    assert.equal("adr" in m, m.assetClass === "adr", `${m.instrumentId} (${m.assetClass}): adr`);
    // Sector: solo en las cinco acciones y CEDEARs autorizados, con nombre sintético.
    assert.equal(m.sector?.sectorId, SECTORS[m.instrumentId], `${m.instrumentId}: sector`);
    if (m.sector) {
      assert.ok(m.assetClass === "equity" || m.assetClass === "cedear");
      assert.ok(m.sector.name.endsWith("(sintético)"), m.sector.name);
    }
    if (m.adr) {
      assert.ok(
        metas.some((local) => local.instrumentId === m.adr?.localInstrumentId && local.assetClass === "equity"),
      );
      assert.ok(Number.isInteger(m.adr.ratio) && m.adr.ratio > 0);
      assert.match(m.adr.ratioAsOfUtc, ISO_UTC_MS);
    }
    if (m.bond) {
      assert.match(m.bond.maturity, /^\d{4}-\d{2}-\d{2}/);
      for (const row of m.bond.amortization) assert.match(row.dateUtc, ISO_UTC_MS);
    }
    if (m.cedear) {
      assert.ok(m.cedear.underlying.startsWith("DEMO"), `subyacente ${m.cedear.underlying}`);
      assert.ok(m.cedear.ratio > 0);
      assert.match(m.cedear.ratioAsOfUtc, ISO_UTC_MS);
    }
    if (m.option) {
      assert.ok(m.option.underlying.startsWith("DEMO"), `subyacente ${m.option.underlying}`);
      assert.ok(m.option.strike > 0);
      assert.match(m.option.expiryUtc, ISO_UTC_MS);
    }
  }
});

test("listInstruments filtra por clase y {} devuelve todos", async () => {
  const p = provider();
  const all = await p.listInstruments({});
  const union: InstrumentMeta[] = [];
  for (const assetClass of ALL_CLASSES) {
    const subset = await p.listInstruments({ assetClass });
    for (const m of subset) assert.equal(m.assetClass, assetClass);
    assert.equal(subset.length, all.filter((m) => m.assetClass === assetClass).length, assetClass);
    union.push(...subset);
  }
  assert.equal(union.length, all.length);
  assert.deepEqual(new Set(union.map((m) => m.instrumentId)), new Set(all.map((m) => m.instrumentId)));
});

test("demoInstrumentKeys: una clave por instrumento, mismo orden; BYMA los locales y EXTERIOR los ADR", async () => {
  const all = await provider().listInstruments({});
  const keys = demoInstrumentKeys();
  assert.equal(keys.length, all.length);
  for (const [i, k] of keys.entries()) {
    assert.equal(k.instrumentId, at(all, i).instrumentId);
    const isAdr = at(all, i).assetClass === "adr";
    assert.equal(k.market, isAdr ? "EXTERIOR" : "BYMA");
    if (isAdr) {
      assert.equal(k.tradingCurrency, "USD");
      assert.equal("fxVenue" in k, false, `${k.instrumentId}: un ADR no lleva fxVenue`);
    }
    assert.ok(["ARS", "USD", "EUR", "OTHER"].includes(k.tradingCurrency));
    assert.ok(["CI", "24H", "48H", "OTHER"].includes(k.settlement));
    if (at(all, i).assetClass === "index") {
      assert.equal(k.settlement, "OTHER", `${k.instrumentId}: el índice no se liquida`);
    }
  }
});

test("la clave del índice tiene settlement OTHER y es aceptada por getBars y getQuotes", async () => {
  const p = provider();
  const indexes = await p.listInstruments({ assetClass: "index" });
  assert.ok(indexes.length > 0);
  for (const meta of indexes) {
    const key = demoInstrumentKeys().find((k) => k.instrumentId === meta.instrumentId);
    assert.ok(key);
    assert.equal(key.settlement, "OTHER");
    const [q] = await p.getQuotes([key]);
    assert.ok(q);
    assert.deepEqual(q.key, key);
    const { bars } = await p.getBars(key, "1D", "2026-10-01T00:00:00.000Z", "2026-10-20T00:00:00.000Z");
    assert.ok(bars.length > 0);
    // Con otro settlement la clave ya no coincide.
    await assert.rejects(p.getQuotes([{ ...key, settlement: "CI" }]), RangeError);
  }
});
