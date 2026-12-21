/**
 * Preservación de los 10 instrumentos originales (TAREA-07, precisión 1).
 *
 * Las huellas se fijaron sobre `main` (9a94595) antes de ampliar el proveedor. Las ampliaciones solo pueden
 * agregar `sector` a los metadatos autorizados y cambiar `datasetVersion` en la procedencia: la huella
 * se calcula sin esos dos campos, y cada cambio permitido se prueba aparte.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { createDemoProvider, demoInstrumentKeys } from "../../../src/adapters/demo/index.ts";
import type { DataProvenance, InstrumentMeta, Resolution } from "../../../src/domain/contracts.ts";
import { AS_OF, SEED } from "./helpers.ts";

/** Los 10 instrumentos de B1, en su orden. */
export const ORIGINAL_IDS: readonly string[] = [
  "demo-alfa",
  "demo-beta",
  "demo-gamma",
  "demo-delta-cedear",
  "demo-epsilon-cedear",
  "demo-bono-zeta",
  "demo-bono-eta",
  "demo-on-theta",
  "demo-opcion-kappa",
  "demo-indice-panel",
];

const hash = (value: unknown): string => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Procedencia sin `datasetVersion`, el único campo que puede cambiar. */
const stable = (p: DataProvenance): Record<string, unknown> => {
  const copy: Record<string, unknown> = { ...p };
  delete copy["datasetVersion"];
  return copy;
};

/** Metadatos sin `sector`, el único campo que pueden agregar. */
const withoutSector = (meta: InstrumentMeta): Record<string, unknown> => {
  const copy: Record<string, unknown> = { ...meta };
  delete copy["sector"];
  return copy;
};

const RANGES: readonly (readonly [Resolution, string, string])[] = [
  ["1m", "2026-10-20T14:00:00.000Z", "2026-10-20T20:00:00.000Z"],
  ["5m", "2026-10-13T14:00:00.000Z", "2026-10-20T20:00:00.000Z"],
  ["1D", "2025-01-01T00:00:00.000Z", "2026-10-20T20:00:00.000Z"],
  ["1W", "2021-01-01T00:00:00.000Z", "2026-10-20T20:00:00.000Z"],
];

async function fingerprint(seed: number): Promise<Record<string, string>> {
  const p = createDemoProvider({ seed, asOfUtc: AS_OF });
  const keys = demoInstrumentKeys().filter((k) => ORIGINAL_IDS.includes(k.instrumentId));
  assert.deepEqual(
    keys.map((k) => k.instrumentId),
    ORIGINAL_IDS,
  );
  const metas = (await p.listInstruments({})).filter((m) => ORIGINAL_IDS.includes(m.instrumentId));
  const quotes = await p.getQuotes(keys);
  const parts: Record<string, string> = {
    keys: hash(keys),
    metas: hash(metas.map(withoutSector)),
    quotes: hash(quotes.map((q) => ({ ...q, provenance: stable(q.provenance) }))),
  };
  for (const [resolution, from, to] of RANGES) {
    const all: unknown[] = [];
    for (const key of keys) {
      const { bars, provenance } = await p.getBars(key, resolution, from, to);
      all.push(bars, stable(provenance));
    }
    parts[`bars${resolution}`] = hash(all);
  }
  return parts;
}

const EXPECTED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "42": {
    // Huella SHA-256 de los instrumentos DEMO, no es una clave.
    keys: "ef44c2368c1e503298db9a1a9c310a13f2dc1eee8087cf87c35683f551fde496", // gitleaks:allow
    metas: "6c0b7e3184ccd9391e6135e61309d4749692974e95b91223cc71aab9b4626779",
    quotes: "4f35df7db5f68e63b9b896b4b32a722aa8caa581e1cfac6f8c284a73aa2cc7d1",
    bars1m: "807b69b0b271cc9fe6832e28c2d103c54530d9d1e3d315f79c965ba496848a89",
    bars5m: "5fd4cadd8fc18533fe30cb624f372748fc357e64585b1907d24dd2940936a36f",
    bars1D: "81c83ed0dcd19f17b95bb091018e725786baee88ca91a869faf133e8d4c242b4",
    bars1W: "1b61aaf3de173b8e39ae3ab76d8c76d96c97efbf52135ace3b4133f1f81b80ee",
  },
  "7": {
    // Huella SHA-256 de los instrumentos DEMO, no es una clave.
    keys: "ef44c2368c1e503298db9a1a9c310a13f2dc1eee8087cf87c35683f551fde496", // gitleaks:allow
    metas: "6c0b7e3184ccd9391e6135e61309d4749692974e95b91223cc71aab9b4626779",
    quotes: "845400a3cfb3975918fe400d42079468d3bc7691dded7d016758864f3bfebd16",
    bars1m: "f263e3cc927f502f0060c8e325ba7c491db3fa76bd79512a21ff054877273e8e",
    bars5m: "4fea3396e49b801367f65f9a4df8fb7d9331e123a7b22ac917e913f8f728900b",
    bars1D: "f9f9c46d212ce871fab4891cc3c01faa70b18c12bc04e946b2ebc8ce0fa2173f",
    bars1W: "dd5a048850c375565dbafaf9aba82b33d83afaa4a112f0ed62c1e476f0833698",
  },
};

for (const seed of [SEED, 7]) {
  test(`huella de los 10 instrumentos originales, semilla ${String(seed)}`, async () => {
    const actual = await fingerprint(seed);
    assert.deepEqual(actual, EXPECTED[String(seed)]);
  });
}

test("cambios permitidos: la procedencia solo cambia de versión y los metadatos solo agregan sector", async () => {
  const p = createDemoProvider({ seed: SEED, asOfUtc: AS_OF });
  const keys = demoInstrumentKeys().filter((k) => ORIGINAL_IDS.includes(k.instrumentId));
  for (const q of await p.getQuotes(keys)) assert.equal(q.provenance.datasetVersion, "1.1.0+seed.42");
  const metas = (await p.listInstruments({})).filter((m) => ORIGINAL_IDS.includes(m.instrumentId));
  const withSector = metas.filter((m) => m.sector !== undefined).map((m) => m.instrumentId);
  assert.deepEqual(withSector, ["demo-alfa", "demo-beta", "demo-gamma", "demo-delta-cedear", "demo-epsilon-cedear"]);
  // Fuera de `sector`, ningún metadato agregó campos: la huella `metas` cubre los valores.
  for (const m of metas) {
    const fields = Object.keys(m).filter((f) => f !== "sector");
    assert.ok(!fields.includes("adr"), `${m.instrumentId}: adr`);
  }
});
