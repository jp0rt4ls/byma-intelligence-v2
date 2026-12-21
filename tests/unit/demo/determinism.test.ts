import { test } from "node:test";
import assert from "node:assert/strict";
import { demoInstrumentKeys } from "../../../src/adapters/demo/index.ts";
import type { MarketDataProvider, Resolution } from "../../../src/domain/contracts.ts";
import { AS_OF, SEED, allKeys, provider } from "./helpers.ts";

/** Rangos acotados por resolución, para que la prueba sea rápida. */
const RANGES: Record<Resolution, [string, string]> = {
  "1m": ["2026-10-19T00:00:00.000Z", AS_OF],
  "5m": ["2026-10-12T00:00:00.000Z", AS_OF],
  "1D": ["2025-01-01T00:00:00.000Z", AS_OF],
  "1W": ["2023-01-01T00:00:00.000Z", AS_OF],
};
const RESOLUTIONS: Resolution[] = ["1m", "5m", "1D", "1W"];
const SESSION_DATES = ["2026-10-19", "2026-10-20", "2026-10-24", "2026-10-25", "2000-01-03"];

const snapshot = async (p: MarketDataProvider): Promise<string> => {
  const keys = allKeys();
  const out: unknown[] = [];
  out.push(await p.listInstruments({}));
  out.push(await p.listInstruments({ assetClass: "equity" }));
  out.push(await p.getQuotes(keys));
  for (const key of keys) {
    for (const resolution of RESOLUTIONS) {
      const [from, to] = RANGES[resolution];
      out.push(await p.getBars(key, resolution, from, to));
    }
  }
  for (const date of SESSION_DATES) out.push(await p.getSession(date));
  return JSON.stringify(out);
};

test("misma seed y asOfUtc: salida idéntica en todos los métodos", async () => {
  const a = await snapshot(provider(SEED, AS_OF));
  const b = await snapshot(provider(SEED, AS_OF));
  assert.equal(a, b);
  // Una instancia repetida tampoco cambia entre llamadas.
  const p = provider(SEED, AS_OF);
  assert.equal(await snapshot(p), await snapshot(p));
});

test("asOfUtc sin milisegundos produce lo mismo que con milisegundos", async () => {
  assert.equal(await snapshot(provider(SEED, "2026-10-20T18:30:00Z")), await snapshot(provider(SEED, AS_OF)));
});

test("demoInstrumentKeys es estable y no depende de la semilla", async () => {
  assert.equal(JSON.stringify(demoInstrumentKeys()), JSON.stringify(demoInstrumentKeys()));
  const ids = (await provider(1).listInstruments({})).map((m) => m.instrumentId);
  assert.deepEqual(
    demoInstrumentKeys().map((k) => k.instrumentId),
    ids,
  );
});

test("otra seed: mismo universo de instrumentos y mismas barIds, pero otros precios y volúmenes", async () => {
  const a = provider(SEED);
  const b = provider(SEED + 1);
  assert.equal(JSON.stringify(await a.listInstruments({})), JSON.stringify(await b.listInstruments({})));

  const keys = allKeys();
  const qa = await a.getQuotes(keys);
  const qb = await b.getQuotes(keys);
  assert.equal(qa.length, qb.length);
  for (const [i, key] of keys.entries()) {
    const x = qa[i];
    const y = qb[i];
    assert.ok(x && y);
    assert.deepEqual(x.key, y.key);
    assert.notEqual(x.last, y.last, `last igual con otra seed en ${key.instrumentId}`);
    assert.notDeepEqual(x, y);
  }

  for (const key of keys) {
    for (const resolution of RESOLUTIONS) {
      const [from, to] = RANGES[resolution];
      const ra = await a.getBars(key, resolution, from, to);
      const rb = await b.getBars(key, resolution, from, to);
      assert.ok(ra.bars.length > 0);
      assert.deepEqual(
        ra.bars.map((x) => x.barId),
        rb.bars.map((x) => x.barId),
        `barIds distintas entre seeds en ${key.instrumentId} ${resolution}`,
      );
      const pa = JSON.stringify(ra.bars.map(({ o, h, l, c }) => [o, h, l, c]));
      const pb = JSON.stringify(rb.bars.map(({ o, h, l, c }) => [o, h, l, c]));
      assert.notEqual(pa, pb, `precios iguales con otra seed en ${key.instrumentId} ${resolution}`);
      assert.notEqual(ra.provenance.datasetVersion, rb.provenance.datasetVersion);
    }
  }
});

test("otra seed cambia los volúmenes de los instrumentos negociables", async () => {
  const a = provider(SEED);
  const b = provider(7);
  const metas = await a.listInstruments({});
  for (const key of allKeys()) {
    const meta = metas.find((m) => m.instrumentId === key.instrumentId);
    assert.ok(meta);
    if (meta.assetClass === "index") continue;
    const va = (await a.getBars(key, "1D", RANGES["1D"][0], AS_OF)).bars.map((x) => x.v);
    const vb = (await b.getBars(key, "1D", RANGES["1D"][0], AS_OF)).bars.map((x) => x.v);
    assert.notDeepEqual(va, vb, `volúmenes iguales con otra seed en ${key.instrumentId}`);
  }
});
