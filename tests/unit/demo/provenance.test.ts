import { test } from "node:test";
import assert from "node:assert/strict";
import { createDemoProvider } from "../../../src/adapters/demo/index.ts";
import type { DataProvenance, Resolution } from "../../../src/domain/contracts.ts";
import { allKeys, assertProvenance, at } from "./helpers.ts";

const RESOLUTIONS: Resolution[] = ["1m", "5m", "1D", "1W"];

const collect = async (seed: number, asOfUtc: string): Promise<DataProvenance[]> => {
  const p = createDemoProvider({ seed, asOfUtc });
  const keys = allKeys();
  const out: DataProvenance[] = [];
  for (const q of await p.getQuotes(keys)) out.push(q.provenance);
  for (const resolution of RESOLUTIONS) {
    // Incluye un rango vacío: la procedencia también debe estar completa.
    out.push(
      (await p.getBars(at(keys, 0), resolution, "2026-10-01T00:00:00.000Z", "2026-10-20T00:00:00.000Z")).provenance,
    );
    out.push(
      (await p.getBars(at(keys, 0), resolution, "2026-10-17T00:00:00.000Z", "2026-10-17T00:00:00.000Z")).provenance,
    );
  }
  for (const date of ["2026-10-20", "2026-10-24"]) out.push((await p.getSession(date)).provenance);
  return out;
};

test("procedencia completa y sin licenseId en barras, cotizaciones y sesión", async () => {
  for (const seed of [0, 42, 4294967295]) {
    const all = await collect(seed, "2026-10-20T18:30:00.000Z");
    assert.ok(all.length > 0);
    for (const p of all) assertProvenance(p, seed, "2026-10-20T18:30:00.000Z");
  }
});

test("datasetVersion es 1.1.0+seed.<seed>", async () => {
  const all = await collect(42, "2026-10-20T18:30:00.000Z");
  for (const p of all) assert.equal(p.datasetVersion, "1.1.0+seed.42");
  const max = await collect(4294967295, "2026-10-20T18:30:00.000Z");
  for (const p of max) assert.equal(p.datasetVersion, "1.1.0+seed.4294967295");
});

test("asOfUtc se normaliza al formato común con milisegundos", async () => {
  const all = await collect(7, "2026-10-20T18:30:00Z");
  for (const p of all) assertProvenance(p, 7, "2026-10-20T18:30:00.000Z");
});
