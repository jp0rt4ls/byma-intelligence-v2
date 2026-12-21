#!/usr/bin/env node
/**
 * Atajos del buscador en Chrome (TAREA-14, decisión E de Juan): «/» con Shift, como Shift+7 en un teclado en español.
 * Uso: npm run build && node scripts/verificar-atajo.mjs [archivo-de-resultado.json]
 *
 * Levanta `next start` y manda teclas reales con el protocolo DevTools (Input.dispatchKeyEvent), sin dependencias.
 * Comprueba que «/» con o sin Shift lleva el foco al buscador sin escribir la barra, que Ctrl, Alt y Meta lo bloquean,
 * que con el atajo apagado no hace nada y que Ctrl+K sigue igual. Cada caso comprueba además que la página recibió la
 * tecla con esos modificadores. Sale con código 1 si algún caso falla.
 * Variables: CHROME_PATH, VERIFY_KEYS_PORT.
 */
/* global WebSocket -- global de Node 22+, que la configuración de ESLint para .mjs no declara. */
import { spawn, execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const RESULT_FILE = process.argv[2] ?? null;
const PORT = process.env.VERIFY_KEYS_PORT ?? "3340";
const CDP_PORT = "9337";
const BASE = `http://127.0.0.1:${PORT}`;
const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
// Modificadores del protocolo DevTools: Alt 1, Ctrl 2, Meta 4, Shift 8.
const ALT = 1;
const CTRL = 2;
const META = 4;
const SHIFT = 8;
const SLASH = { key: "/", code: "Digit7", windowsVirtualKeyCode: 55, text: "/" };
const K = { key: "k", code: "KeyK", windowsVirtualKeyCode: 75, text: "k" };
const CASES = [
  ["/ con Shift (Shift+7 en un teclado en español)", SLASH, SHIFT, true, true],
  ["/ sin modificadores", SLASH, 0, true, true],
  ["Ctrl+/ no lo activa", SLASH, CTRL, true, false],
  ["Alt+/ no lo activa", SLASH, ALT, true, false],
  ["Meta+/ no lo activa", SLASH, META, true, false],
  ["Shift+Ctrl+/ no lo activa", SLASH, SHIFT | CTRL, true, false],
  ["/ con Shift y el atajo apagado no lo activa", SLASH, SHIFT, false, false],
  ["Ctrl+K lo activa", K, CTRL, true, true],
  ["Ctrl+Shift+K no lo activa", K, CTRL | SHIFT, true, false],
];

const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", PORT, "-H", "127.0.0.1"], {
  stdio: "ignore",
});
const profile = join(tmpdir(), "perfil-verificar-atajo");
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
  const open = async (path) => {
    await cdp("Page.navigate", { url: "about:blank" });
    await sleep(100);
    events.length = 0;
    await cdp("Page.navigate", { url: BASE + path });
    for (let i = 0; i < 100 && !events.some((e) => e.method === "Page.loadEventFired"); i++) await sleep(100);
    await sleep(800);
  };
  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });

  for (const [name, key, modifiers, enabled, expected] of CASES) {
    await open("/");
    await evaluate(`localStorage.setItem("terminal.atajoBarra", "${enabled ? "1" : "0"}"); 1`);
    await open("/");
    // Punto de partida: el foco fuera de cualquier campo, en el título del radar.
    // Registra los modificadores con que la página recibe la tecla, para comprobar que llegaron.
    await evaluate(
      `window.addEventListener("keydown", (e) => { window.__tecla = { key: e.key, shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey }; }, { capture: true }); 1`,
    );
    await evaluate(
      `(() => { const h = document.getElementById("radar-titulo"); h.tabIndex = -1; h.focus(); return document.activeElement === h; })()`,
    );
    // Un carácter con Ctrl, Alt o Meta no escribe texto: se manda como rawKeyDown, igual que Chrome.
    const writes = (modifiers & (CTRL | ALT | META)) === 0;
    await cdp("Input.dispatchKeyEvent", {
      type: writes ? "keyDown" : "rawKeyDown",
      modifiers,
      key: key.key,
      code: key.code,
      windowsVirtualKeyCode: key.windowsVirtualKeyCode,
      ...(writes ? { text: key.text } : {}),
    });
    await cdp("Input.dispatchKeyEvent", {
      type: "keyUp",
      modifiers,
      key: key.key,
      code: key.code,
      windowsVirtualKeyCode: key.windowsVirtualKeyCode,
    });
    await sleep(150);
    const state = await evaluate(
      `(() => { const f = document.getElementById("buscar"); return { enFoco: document.activeElement === f, valor: f.value, recibida: window.__tecla ?? null }; })()`,
    );
    // Si el atajo actúa, la barra no se escribe en el campo.
    const r = state.recibida;
    const received =
      r !== null &&
      r.key === key.key &&
      r.shift === Boolean(modifiers & SHIFT) &&
      r.ctrl === Boolean(modifiers & CTRL) &&
      r.alt === Boolean(modifiers & ALT) &&
      r.meta === Boolean(modifiers & META);
    const ok = received && state.enFoco === expected && (!expected || !state.valor.includes(key.text));
    results.push({ caso: name, esperado: expected ? "foco en el buscador" : "sin cambio", ...state, ok });
  }
  ws.close();
} finally {
  stop();
}

const failures = results.filter((r) => !r.ok).length;
const report = { casos: results.length, fallas: failures, detalle: results };
if (RESULT_FILE) writeFileSync(RESULT_FILE, `${JSON.stringify(report, null, 2)}\n`);
console.log(JSON.stringify(report, null, 2));
process.exit(failures === 0 ? 0 : 1);
