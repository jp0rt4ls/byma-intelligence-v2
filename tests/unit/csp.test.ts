import { test } from "node:test";
import assert from "node:assert/strict";
import { NONCE_BYTES, buildCsp, createNonce } from "../../src/lib/security/csp.ts";

const directive = (csp: string, name: string): string[] => {
  const found = csp
    .split(";")
    .map((d) => d.trim().split(/\s+/))
    .find((parts) => parts[0] === name);
  assert.ok(found, `falta la directiva ${name}`);
  return found.slice(1);
};

test("producción: script-src y style-src sin 'unsafe-inline' ni 'unsafe-eval', con el nonce", () => {
  const nonce = createNonce();
  const csp = buildCsp({ nonce, isDev: false });
  for (const name of ["script-src", "style-src"]) {
    const values = directive(csp, name);
    assert.ok(values.includes(`'nonce-${nonce}'`), `${name} sin nonce`);
    assert.ok(!values.includes("'unsafe-inline'"), `${name} permite 'unsafe-inline'`);
    assert.ok(!values.includes("'unsafe-eval'"), `${name} permite 'unsafe-eval'`);
  }
  assert.ok(csp.includes("upgrade-insecure-requests"));
});

test("producción: bloquea objetos, frames ajenos y bases externas", () => {
  const csp = buildCsp({ nonce: createNonce(), isDev: false });
  assert.deepEqual(directive(csp, "object-src"), ["'none'"]);
  assert.deepEqual(directive(csp, "frame-ancestors"), ["'none'"]);
  assert.deepEqual(directive(csp, "base-uri"), ["'self'"]);
  assert.deepEqual(directive(csp, "default-src"), ["'self'"]);
});

test("producción: ningún origen externo en la política", () => {
  const csp = buildCsp({ nonce: createNonce(), isDev: false });
  assert.ok(!/https?:\/\//.test(csp), "la CSP no debe habilitar dominios externos");
});

test("desarrollo: agrega 'unsafe-eval' solo en script-src", () => {
  const csp = buildCsp({ nonce: createNonce(), isDev: true });
  assert.ok(directive(csp, "script-src").includes("'unsafe-eval'"));
  assert.ok(!directive(csp, "style-src").includes("'unsafe-eval'"));
});

test("el nonce es distinto en cada pedido y trae 16 bytes aleatorios (128 bits)", () => {
  const nonces = new Set(Array.from({ length: 1000 }, () => createNonce()));
  assert.equal(nonces.size, 1000);
  // Se decodifica el base64 y se cuentan bytes, no caracteres.
  for (const n of nonces) assert.equal(atob(n).length, NONCE_BYTES);
});

test("rechaza un nonce con caracteres que podrían romper la cabecera", () => {
  assert.throws(() => buildCsp({ nonce: "abc'; script-src *", isDev: false }));
  assert.throws(() => buildCsp({ nonce: "corto", isDev: false }));
});
