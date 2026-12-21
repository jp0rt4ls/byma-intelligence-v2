import { test } from "node:test";
import assert from "node:assert/strict";
import type { InstrumentMeta, MarketDataProvider, Quote } from "../../../src/domain/contracts.ts";
import { AS_OF, SEED, aggregate, allKeys, assertProvenance, at, hasTwoDecimals, last, provider } from "./helpers.ts";

const NULLABLE_IN_INDEX = ["bid", "ask", "bidSize", "askSize", "volume", "turnover"] as const;
const ALL_FIELDS = [
  "last",
  "bid",
  "ask",
  "bidSize",
  "askSize",
  "open",
  "high",
  "low",
  "prevClose",
  "volume",
  "turnover",
] as const;

const metaOf = (metas: InstrumentMeta[], instrumentId: string): InstrumentMeta => {
  const meta = metas.find((m) => m.instrumentId === instrumentId);
  assert.ok(meta, `sin meta para ${instrumentId}`);
  return meta;
};

/**
 * Verifica una cotización contra las barras de 1m del día de referencia `day` y del día hábil anterior `prevDay`
 * (null si `day` es el primer día del dataset).
 */
const checkQuote = async (
  p: MarketDataProvider,
  q: Quote,
  meta: InstrumentMeta,
  day: string,
  prevDay: string | null,
  asOfUtc: string,
): Promise<void> => {
  const label = `${q.key.instrumentId} @ ${asOfUtc}`;
  const dayBars = (await p.getBars(q.key, "1m", `${day}T00:00:00.000Z`, `${day}T23:59:59.999Z`)).bars;
  assert.ok(dayBars.length > 0, `${label}: el día ${day} no tiene barras`);
  const agg = aggregate(dayBars);

  assert.equal(q.last, last(dayBars).c, `${label}: last ≠ c de la última barra de 1m`);
  assert.equal(q.open, agg.o, `${label}: open`);
  assert.equal(q.high, agg.h, `${label}: high`);
  assert.equal(q.low, agg.l, `${label}: low`);
  assert.ok(q.low <= q.last && q.last <= q.high, `${label}: last fuera de [low, high]`);

  if (prevDay === null) {
    assert.equal(q.prevClose, null, `${label}: prevClose debe ser null el primer día`);
  } else {
    const prevBars = (await p.getBars(q.key, "1m", `${prevDay}T00:00:00.000Z`, `${prevDay}T23:59:59.999Z`)).bars;
    assert.equal(prevBars.length, 360);
    assert.equal(q.prevClose, last(prevBars).c, `${label}: prevClose`);
  }

  if (meta.assetClass === "index") {
    for (const f of NULLABLE_IN_INDEX) assert.equal(q[f], null, `${label}: ${f} debe ser null en index`);
  } else {
    for (const f of ALL_FIELDS) {
      if (f === "prevClose" && prevDay === null) continue;
      assert.notEqual(q[f], null, `${label}: ${f} no debe ser null`);
    }
    assert.ok(q.bid !== null && q.ask !== null && q.bidSize !== null && q.askSize !== null);
    assert.ok(q.bid > 0 && q.bid < q.ask, `${label}: se espera 0 < bid < ask`);
    assert.ok(hasTwoDecimals(q.bid) && hasTwoDecimals(q.ask), `${label}: bid/ask sin 2 decimales`);
    assert.ok(q.bid <= q.last && q.last <= q.ask, `${label}: bid/ask no rodean a last`);
    assert.ok(Number.isInteger(q.bidSize) && q.bidSize > 0, `${label}: bidSize`);
    assert.ok(Number.isInteger(q.askSize) && q.askSize > 0, `${label}: askSize`);
    assert.equal(q.volume, agg.v, `${label}: volume`);
    assert.ok(q.turnover !== null);
    assert.ok(hasTwoDecimals(q.turnover), `${label}: turnover sin 2 decimales`);
    const expected = dayBars.reduce((s, b) => s + b.v * b.c, 0);
    // Tolerancia de un centavo por el redondeo a 2 decimales.
    assert.ok(
      Math.abs(q.turnover - expected) <= 0.01 + 1e-9,
      `${label}: turnover ${String(q.turnover)} ≠ ${String(expected)}`,
    );
  }
  for (const f of ALL_FIELDS) {
    const v = q[f];
    if (v !== null && f !== "bidSize" && f !== "askSize" && f !== "volume" && f !== "turnover") {
      assert.ok(v > 0 && hasTwoDecimals(v), `${label}: ${f} = ${String(v)}`);
    }
  }
  assertProvenance(q.provenance, SEED, asOfUtc);
};

const quotesAt = async (asOfUtc: string, day: string, prevDay: string | null): Promise<void> => {
  const p = provider(SEED, asOfUtc);
  const keys = allKeys();
  const metas = await p.listInstruments({});
  const quotes = await p.getQuotes(keys);
  assert.equal(quotes.length, keys.length);
  for (const [i, key] of keys.entries()) {
    const q = at(quotes, i);
    assert.deepEqual(q.key, key, "una cotización por clave, en el mismo orden");
    await checkQuote(p, q, metaOf(metas, key.instrumentId), day, prevDay, asOfUtc);
  }
};

test("cotizaciones en día hábil: coherentes con la última barra de 1m del día", async () => {
  await quotesAt(AS_OF, "2026-10-20", "2026-10-19");
});

test("cotizaciones con asOfUtc en fin de semana usan el viernes", async () => {
  await quotesAt("2026-10-24T12:00:00.000Z", "2026-10-23", "2026-10-22");
  await quotesAt("2026-10-25T23:00:00.000Z", "2026-10-23", "2026-10-22");
});

test("cotizaciones antes de la primera barra completa del lunes usan el viernes", async () => {
  await quotesAt("2026-10-19T10:00:00.000Z", "2026-10-16", "2026-10-15");
  await quotesAt("2026-10-19T14:00:59.999Z", "2026-10-16", "2026-10-15");
  // Con la primera barra del lunes ya completa, D es el lunes y prevClose es el viernes.
  await quotesAt("2026-10-19T14:01:00.000Z", "2026-10-19", "2026-10-16");
});

test("cotizaciones al cierre: last coincide con el cierre de la barra 1D", async () => {
  const asOf = "2026-10-20T20:00:00.000Z";
  await quotesAt(asOf, "2026-10-20", "2026-10-19");
  const p = provider(SEED, asOf);
  const keys = allKeys();
  const quotes = await p.getQuotes(keys);
  for (const [i, key] of keys.entries()) {
    const daily = (await p.getBars(key, "1D", "2026-10-20T00:00:00.000Z", "2026-10-21T00:00:00.000Z")).bars;
    assert.equal(daily.length, 1);
    assert.equal(at(quotes, i).last, at(daily, 0).c);
  }
});

test("sin día de referencia: todos los campos de precio y volumen son null, con key y procedencia", async () => {
  for (const asOfUtc of ["2000-01-03T14:00:30Z", "2000-01-03T00:00:00Z", "2000-01-03T14:00:59.999Z"]) {
    const normalized = new Date(Date.parse(asOfUtc)).toISOString();
    const p = provider(SEED, asOfUtc);
    const keys = allKeys();
    const quotes = await p.getQuotes(keys);
    assert.equal(quotes.length, keys.length);
    for (const [i, key] of keys.entries()) {
      const q = at(quotes, i);
      assert.deepEqual(q.key, key);
      for (const f of ALL_FIELDS) assert.equal(q[f], null, `${key.instrumentId} @ ${asOfUtc}: ${f}`);
      assertProvenance(q.provenance, SEED, normalized);
      assert.deepEqual(Object.keys(q).sort(), [...ALL_FIELDS, "key", "provenance"].sort());
    }
  }
});

test("primer día del dataset: prevClose es null", async () => {
  await quotesAt("2000-01-03T15:00:00.000Z", "2000-01-03", null);
});

test("getQuotes con lista vacía devuelve lista vacía; acepta claves repetidas y en otro orden", async () => {
  const p = provider();
  assert.deepEqual(await p.getQuotes([]), []);
  const keys = allKeys();
  const reversed = [...keys].reverse();
  const all = await p.getQuotes(keys);
  const rev = await p.getQuotes(reversed);
  assert.deepEqual(rev, [...all].reverse());
  const k0 = at(keys, 0);
  const twice = await p.getQuotes([k0, k0]);
  assert.equal(twice.length, 2);
  assert.deepEqual(at(twice, 0), at(twice, 1));
});
