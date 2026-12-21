#!/usr/bin/env node
/**
 * Verificación local de cabeceras y CSP contra el build de producción.
 * Uso: npm run build && npm run verify:headers
 *
 * Levanta `next start` en un puerto local, pide varias rutas y falla (exit 1) si algo no cumple.
 * No hace pedidos a ningún host externo.
 */
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const PORT = process.env.VERIFY_PORT ?? "3100";
const BASE = `http://127.0.0.1:${PORT}`;

const REQUIRED_STATIC = {
  "strict-transport-security": /max-age=\d{7,}; includeSubDomains/,
  "x-content-type-options": /^nosniff$/,
  "x-frame-options": /^DENY$/,
  "referrer-policy": /^strict-origin-when-cross-origin$/,
  "permissions-policy": /camera=\(\)/,
  "cross-origin-opener-policy": /^same-origin$/,
  "cross-origin-resource-policy": /^same-origin$/,
};

const failures = [];
const passes = [];
const check = (ok, label) => (ok ? passes : failures).push(label);

const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", PORT, "-H", "127.0.0.1"], {
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, NODE_ENV: "production" },
});
let serverLog = "";
server.stdout.on("data", (d) => (serverLog += d));
server.stderr.on("data", (d) => (serverLog += d));

async function waitForServer() {
  for (let i = 0; i < 60; i++) {
    try {
      await fetch(BASE + "/");
      return;
    } catch {
      await sleep(500);
    }
  }
  throw new Error("El servidor no respondió en 30 s.\n" + serverLog);
}

function cspNonce(csp) {
  return /'nonce-([A-Za-z0-9+/=]+)'/.exec(csp ?? "")?.[1];
}

function checkStaticHeaders(res, path) {
  for (const [name, pattern] of Object.entries(REQUIRED_STATIC)) {
    check(pattern.test(res.headers.get(name) ?? ""), `${path}: ${name}`);
  }
  check(!res.headers.has("x-powered-by"), `${path}: sin X-Powered-By`);
}

async function checkPage(path, expectedStatus) {
  const res = await fetch(BASE + path);
  check(res.status === expectedStatus, `${path}: estado ${expectedStatus} (recibido ${res.status})`);
  checkStaticHeaders(res, path);

  const csp = res.headers.get("content-security-policy") ?? "";
  const scriptSrc = /script-src([^;]*)/.exec(csp)?.[1] ?? "";
  const styleSrc = /style-src([^;]*)/.exec(csp)?.[1] ?? "";
  check(csp.length > 0, `${path}: Content-Security-Policy presente`);
  check(!scriptSrc.includes("'unsafe-inline'") && !scriptSrc.includes("'unsafe-eval'"), `${path}: script-src estricto`);
  check(!styleSrc.includes("'unsafe-inline'"), `${path}: style-src sin 'unsafe-inline'`);
  check(/frame-ancestors 'none'/.test(csp) && /object-src 'none'/.test(csp), `${path}: frame-ancestors y object-src`);

  const nonce = cspNonce(csp);
  check(Boolean(nonce), `${path}: la CSP lleva nonce`);
  const html = await res.text();
  const scripts = [...html.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]);
  const unsigned = scripts.filter((tag) => !tag.includes(`nonce="${nonce}"`));
  check(
    scripts.length > 0 && unsigned.length === 0,
    `${path}: los ${scripts.length} <script> llevan el nonce de la CSP`,
  );
  return { nonce, html };
}

try {
  await waitForServer();

  const first = await checkPage("/", 200);
  const second = await checkPage("/", 200);
  check(first.nonce !== second.nonce, "/: el nonce cambia en cada pedido");
  await checkPage("/ruta-que-no-existe", 404);

  // Un archivo estático también lleva las cabeceras de next.config.ts.
  const asset = /\/_next\/static\/[^"']+\.js/.exec(first.html)?.[0];
  check(Boolean(asset), "se encontró un recurso estático para revisar");
  if (asset) {
    const res = await fetch(BASE + asset);
    check(res.ok, `${asset}: responde 200`);
    checkStaticHeaders(res, "recurso estático");
  }
} catch (error) {
  failures.push(String(error));
} finally {
  server.kill("SIGTERM");
}

for (const p of passes) console.log(`ok   ${p}`);
for (const f of failures) console.log(`FALLA ${f}`);
console.log(`\n${passes.length} controles aprobados, ${failures.length} fallas.`);
process.exit(failures.length ? 1 : 0);
