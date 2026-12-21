import { test } from "node:test";
import assert from "node:assert/strict";
import { readServerConfig } from "../../src/lib/config/env.ts";

test("sin DATA_MODE el modo es DEMO", () => {
  assert.deepEqual(readServerConfig({}), { dataMode: "DEMO" });
});

test("DATA_MODE=DEMO es válido", () => {
  assert.deepEqual(readServerConfig({ DATA_MODE: "DEMO" }), { dataMode: "DEMO" });
});

test("cualquier otro modo detiene el arranque", () => {
  for (const mode of ["DELAYED", "INSTITUTIONAL", "demo", ""]) {
    assert.throws(() => readServerConfig({ DATA_MODE: mode }), /no está permitido/);
  }
});
