#!/usr/bin/env node
/**
 * axe-core sobre el recorrido MVP (TAREA-14, decisión D1 de Juan), en Chrome sin interfaz y sin dependencias.
 * axe-core no está en package.json: se descarga aparte con versión fija y se pasa su ruta.
 *
 *   npm pack axe-core@4.14.0 && tar -xzf axe-core-4.14.0.tgz   (fuera del repositorio)
 *   npm run build && node scripts/verificar-axe.mjs <ruta/a/axe.min.js> [archivo-de-resultado.json]
 *
 * Inyecta axe con el protocolo DevTools en cada estado y ancho, con los <details> abiertos, y corre las reglas WCAG
 * 2.0, 2.1 y 2.2 (A y AA) y las buenas prácticas. Sale con código 1 si hay hallazgos serios o críticos (criterio de
 * B7 de Etapa 1). Variables: CHROME_PATH, VERIFY_AXE_PORT.
 */
/* global WebSocket -- global de Node 22+, que la configuración de ESLint para .mjs no declara. */
import { spawn, execFileSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const AXE_PATH = process.argv[2];
if (!AXE_PATH) {
  console.error("Falta la ruta de axe.min.js.");
  process.exit(2);
}
const RESULT_FILE = process.argv[3] ?? null;
const AXE_SOURCE = readFileSync(AXE_PATH, "utf8");
const PORT = process.env.VERIFY_AXE_PORT ?? "3330";
const CDP_PORT = "9336";
const BASE = `http://127.0.0.1:${PORT}`;
const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const WIDTHS = [320, 390, 768, 1024, 1440];
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", PORT, "-H", "127.0.0.1"], {
  stdio: "ignore",
});
const profile = join(tmpdir(), "perfil-verificar-axe");
rmSync(profile, { recursive: true, force: true });
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    `--remote-debugging-port=${CDP_PORT}`,
    `--user-data-dir=${profile}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);
const stop = () => {
  for (const p of [server, chrome]) {
    try {
      if (process.platform === "win32")
        execFileSync("taskkill", ["/PID", String(p.pid), "/T", "/F"], { stdio: "ignore" });
      else p.kill("SIGTERM");
    } catch {
      // Ya terminó.
    }
  }
};

const results = [];
let version = "";
try {
  for (let i = 0; i < 120; i++) {
    try {
      await fetch(`${BASE}/`);
      break;
    } catch {
      await sleep(500);
    }
  }
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    await sleep(200);
    try {
      target = (await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json()).find((t) => t.type === "page");
    } catch {
      // Chrome todavía no responde.
    }
  }
  if (!target) throw new Error("Chrome no respondió");
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let seq = 0;
  const pending = new Map();
  const events = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id)(m);
      pending.delete(m.id);
    } else if (m.method) events.push(m);
  });
  const cdp = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const n = ++seq;
      pending.set(n, (m) => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)));
      ws.send(JSON.stringify({ id: n, method, params }));
    });
  const evaluate = async (expression) =>
    (await cdp("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;
  const open = async (path, width) => {
    await cdp("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 900 });
    // Primero about:blank: navegar a la misma URL con el mismo ancla no recarga el documento.
    await cdp("Page.navigate", { url: "about:blank" });
    await sleep(100);
    events.length = 0;
    await cdp("Page.navigate", { url: BASE + path });
    for (let i = 0; i < 100 && !events.some((e) => e.method === "Page.loadEventFired"); i++) await sleep(100);
    await sleep(800);
  };
  await cdp("Page.enable");
  await cdp("Runtime.enable");

  await open("/", 1440);
  const signal = await evaluate("document.querySelector('[data-panel=radar] tr[data-senal]')?.dataset.senal ?? ''");
  const STATES = [
    ["inicio", "/"],
    ["búsqueda con varios resultados", "/?buscar=demo&ir=1"],
    ["búsqueda sin resultados", "/?buscar=zzz&ir=1"],
    ["ficha abierta", "/?simbolo=DEMOBETA#grafico-titulo"],
    ["detalle de señal", `/?senal=${signal}#senal-titulo`],
    ["regreso al radar", "/#radar-titulo"],
  ];
  for (const [state, path] of STATES) {
    for (const width of WIDTHS) {
      await open(path, width);
      await evaluate("document.querySelectorAll('details').forEach((d) => { d.open = true; }); 1");
      // La evaluación por el protocolo DevTools no pasa por la CSP de la página.
      await cdp("Runtime.evaluate", { expression: AXE_SOURCE });
      const r =
        await evaluate(`axe.run(document, { runOnly: { type: "tag", values: ${JSON.stringify(TAGS)} }, resultTypes: ["violations", "incomplete"] }).then((r) => ({
        version: r.testEngine.version,
        violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")) })),
        incomplete: r.incomplete.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length })),
        passes: r.passes.length,
      }))`);
      version = r.version;
      results.push({ state, width, ...r });
    }
  }
  ws.close();
} finally {
  stop();
}

const serious = results.flatMap((r) =>
  r.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => ({ state: r.state, width: r.width, ...v })),
);
const byRule = {};
for (const r of results)
  for (const v of r.violations) byRule[`${v.id} (${v.impact})`] = (byRule[`${v.id} (${v.impact})`] ?? 0) + 1;
const report = {
  herramienta: `axe-core ${version}`,
  etiquetas: TAGS,
  estadosPorAncho: results.length,
  hallazgosSeriosOCriticos: serious.length,
  hallazgosPorRegla: byRule,
  detalle: results,
};
if (RESULT_FILE) writeFileSync(RESULT_FILE, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  JSON.stringify(
    {
      herramienta: report.herramienta,
      estadosPorAncho: results.length,
      hallazgosSeriosOCriticos: serious.length,
      hallazgosPorRegla: byRule,
    },
    null,
    2,
  ),
);
process.exit(serious.length === 0 ? 0 : 1);
