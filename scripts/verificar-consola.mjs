#!/usr/bin/env node
/**
 * Consola del navegador en el recorrido MVP (TAREA-15, versionado en la TAREA-19 como parte de D-5), en Chrome sin
 * interfaz y sin dependencias.
 *
 *   npm run build && node scripts/verificar-consola.mjs [archivo-de-resultado.json]
 *
 * Carga los 6 estados de verificar-axe.mjs en 5 anchos, con los <details> abiertos, y después interactúa a 1440 px:
 * recorre la página con Tab, abre y cierra el buscador con Ctrl+K y Escape, y pausa y reanuda la cinta. Registra
 * console.error, console.warn y console.assert, las excepciones y las entradas de nivel error o advertencia del
 * registro del navegador. Al final provoca a propósito un console.error y una excepción: si no los detecta, el control
 * no sirve y falla. Sale con código 1 si hay algún mensaje o si falla el control. Variables: CHROME_PATH,
 * VERIFY_CONSOLA_PORT.
 */
/* global WebSocket -- global de Node 22+, que la configuración de ESLint para .mjs no declara. */
import { spawn, execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const RESULT_FILE = process.argv[2] ?? null;
const PORT = process.env.VERIFY_CONSOLA_PORT ?? "3340";
const CDP_PORT = "9346";
const BASE = `http://127.0.0.1:${PORT}`;
const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const WIDTHS = [320, 390, 768, 1024, 1440];

const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", PORT, "-H", "127.0.0.1"], {
  stdio: "ignore",
});
const profile = join(tmpdir(), "perfil-verificar-consola");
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
let controlResult = { consoleError: false, excepcion: false };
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
  await cdp("Log.enable");
  // Sin interfaz, la página no tiene el foco de la ventana y :focus no se aplicaría a un foco del script.
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });

  /** Mensajes de consola, excepciones y entradas del registro con nivel error o advertencia, desde `from`. */
  const messages = (from) =>
    events.slice(from).flatMap((e) => {
      if (e.method === "Runtime.consoleAPICalled" && ["error", "warning", "assert"].includes(e.params.type))
        return [
          {
            canal: `console.${e.params.type}`,
            texto: e.params.args.map((a) => a.value ?? a.description ?? "").join(" "),
          },
        ];
      if (e.method === "Runtime.exceptionThrown")
        return [
          {
            canal: "excepción",
            texto: e.params.exceptionDetails.exception?.description ?? e.params.exceptionDetails.text,
          },
        ];
      if (e.method === "Log.entryAdded" && ["error", "warning"].includes(e.params.entry.level))
        return [
          {
            canal: `registro (${e.params.entry.level})`,
            texto: `${e.params.entry.text} ${e.params.entry.url ?? ""}`.trim(),
          },
        ];
      return [];
    });
  const key = async (k, code, vk, modifiers = 0) => {
    for (const type of ["keyDown", "keyUp"])
      await cdp("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers });
    await sleep(60);
  };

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
      await sleep(400);
      // `open` vacía la lista de eventos antes de navegar: lo de la carga también cuenta.
      results.push({ state, width, url: path, mensajes: messages(0) });
    }
  }

  // Interacción a 1440 px: Tab por toda la página, Ctrl+K y Escape, y la cinta pausada y reanudada con su botón.
  await open("/", 1440);
  for (let i = 0; i < 80; i++) await key("Tab", "Tab", 9);
  await key("k", "KeyK", 75, 2);
  await key("Escape", "Escape", 27);
  const paused = await evaluate(
    "(() => { const b = document.querySelector('.ticker-pausa'); if (!b || getComputedStyle(b).display === 'none') return false; b.click(); return true; })()",
  );
  await sleep(300);
  if (paused) await evaluate("document.querySelector('.ticker-pausa').click(); 1");
  await sleep(300);
  results.push({
    state: "interacción (Tab, Ctrl+K, Escape y pausa de la cinta)",
    width: 1440,
    url: "/",
    cintaPausada: paused,
    mensajes: messages(0),
  });

  // Control: un console.error y una excepción provocados a propósito tienen que aparecer.
  const before = events.length;
  await evaluate(
    "console.error('control de verificar-consola'); setTimeout(() => { throw new Error('control de verificar-consola'); }, 0); 1",
  );
  await sleep(500);
  const control = messages(before);
  controlResult = {
    consoleError: control.some((m) => m.canal === "console.error" && m.texto.includes("control de verificar-consola")),
    excepcion: control.some((m) => m.canal === "excepción" && m.texto.includes("control de verificar-consola")),
  };
  ws.close();
} finally {
  stop();
}

const total = results.reduce((n, r) => n + r.mensajes.length, 0);
const ok = total === 0 && controlResult.consoleError && controlResult.excepcion;
const report = {
  metodo: {
    script: "scripts/verificar-consola.mjs",
    navegador: "Chrome sin interfaz, protocolo DevTools",
    canales: [
      "Runtime.consoleAPICalled de tipo error, warning o assert",
      "Runtime.exceptionThrown",
      "Log.entryAdded de nivel error o warning",
    ],
    interaccion:
      "Carga de cada URL y apertura de los <details>; a 1440 px, 80 Tab, Ctrl+K, Escape y la cinta pausada y reanudada",
    control: "Al final se provocan un console.error y una excepción; los dos tienen que detectarse",
  },
  casos: results.length,
  mensajes: total,
  control: controlResult,
  detalle: results,
};
if (RESULT_FILE)
  writeFileSync(
    RESULT_FILE,
    `${JSON.stringify(report, null, 2)}
`,
  );
console.log(JSON.stringify({ casos: report.casos, mensajes: total, control: controlResult }, null, 2));
process.exit(ok ? 0 : 1);
