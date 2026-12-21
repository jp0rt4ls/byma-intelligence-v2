import { test } from "node:test";
import assert from "node:assert/strict";
import { SEED, assertProvenance, provider } from "./helpers.ts";

const TZ = "America/Argentina/Buenos_Aires";

const CASES: { date: string; open: boolean }[] = [
  { date: "2026-10-19", open: true }, // lunes
  { date: "2026-10-20", open: true }, // martes (hoy)
  { date: "2026-10-23", open: true }, // viernes
  { date: "2026-10-24", open: false }, // sábado
  { date: "2026-10-25", open: false }, // domingo
  { date: "2000-01-03", open: true }, // época, lunes
  { date: "2000-01-01", open: false }, // antes de la época, sábado
  { date: "2026-12-25", open: true }, // viernes futuro: sin feriados en B1
  { date: "2028-02-29", open: true }, // martes, año bisiesto
];

test("getSession: abierta de lunes a viernes, cerrada el fin de semana, horario nominal y timezone", async () => {
  const p = provider();
  for (const { date, open } of CASES) {
    const s = await p.getSession(date);
    assert.equal(s.open, open, `${date}: open`);
    assert.equal(s.opensAtUtc, `${date}T14:00:00.000Z`, `${date}: opensAtUtc`);
    assert.equal(s.closesAtUtc, `${date}T20:00:00.000Z`, `${date}: closesAtUtc`);
    assert.equal(s.timezone, TZ);
    assertProvenance(s.provenance);
    assert.deepEqual(Object.keys(s).sort(), ["closesAtUtc", "open", "opensAtUtc", "provenance", "timezone"]);
  }
});

test("getSession no depende de asOfUtc (salvo la procedencia)", async () => {
  const asOfs = ["2026-10-20T18:30:00.000Z", "2026-10-24T12:00:00.000Z", "2000-01-03T00:00:00.000Z"];
  for (const { date } of CASES) {
    const seen = new Set<string>();
    for (const asOf of asOfs) {
      const s = await provider(SEED, asOf).getSession(date);
      assertProvenance(s.provenance, SEED, asOf);
      seen.add(JSON.stringify([s.open, s.opensAtUtc, s.closesAtUtc, s.timezone]));
    }
    assert.equal(seen.size, 1, `${date}: la sesión cambia con asOfUtc`);
  }
});
