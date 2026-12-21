#!/usr/bin/env node
/**
 * Verificación de la cinta automática (TAREA-17 y TAREA-19) en un navegador real, contra el build de producción.
 * Uso: npm run build && node scripts/verify-cinta.mjs
 *
 * Levanta `next start` en un puerto local y abre Chrome o Edge sin interfaz, con el protocolo de DevTools por el
 * WebSocket que trae Node (sin dependencias). Mide el bucle, la pausa con el botón (mouse y toque), el mouse, el clic
 * en un enlace y el teclado, la lectura con la cinta detenida, y el reflujo sin movimiento, sin JavaScript y con texto al 200 %. Falla (exit 1) si algo
 * no cumple. No hace pedidos a ningún host externo. El navegador se elige con CHROME_PATH o se busca en las rutas
 * habituales.
 */
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const PORT = process.env.VERIFY_CINTA_PORT ?? "3130";
const BASE = `http://127.0.0.1:${PORT}`;

const failures = [];
const passes = [];
/** Lo que se observa fuera del alcance de la tarea: se informa sin fallar. */
const notes = [];
const check = (ok, label) => (ok ? passes : failures).push(label);

// ---------- Servidor y navegador ----------

const BROWSERS = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter((p) => p !== undefined && p !== "");

function stopTree(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32" && child.pid !== undefined) {
    try {
      execFileSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } catch {
      // Ya terminó.
    }
  } else child.kill("SIGKILL");
}

async function startServer() {
  if (!existsSync(".next/BUILD_ID")) throw new Error("No existe .next/BUILD_ID. Corré npm run build antes.");
  const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", PORT, "-H", "127.0.0.1"], {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NODE_ENV: "production" },
  });
  for (let i = 0; i < 120; i++) {
    try {
      await fetch(`${BASE}/`);
      return server;
    } catch {
      await sleep(500);
    }
  }
  stopTree(server);
  throw new Error("next start no respondió en 60 s.");
}

async function startBrowser() {
  const path = BROWSERS.find((p) => existsSync(p));
  if (path === undefined) throw new Error("No se encontró Chrome ni Edge. Indicá la ruta con CHROME_PATH.");
  const profile = mkdtempSync(join(tmpdir(), "verify-cinta-"));
  const browser = spawn(
    path,
    [
      "--headless=new",
      "--remote-debugging-port=0",
      `--user-data-dir=${profile}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "about:blank",
    ],
    { stdio: "ignore" },
  );
  const portFile = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  if (!existsSync(portFile)) throw new Error(`El navegador no abrió el puerto de DevTools: ${path}`);
  const port = readFileSync(portFile, "utf8").split("\n")[0];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = targets.find((t) => t.type === "page");
  if (!page) throw new Error("El navegador no tiene una pestaña.");
  return { browser, profile, path, wsUrl: page.webSocketDebuggerUrl };
}

/** Cliente mínimo del protocolo de DevTools. */
async function connect(wsUrl) {
  // WebSocket viene con Node 22 o posterior (`.nvmrc`).
  const ws = new globalThis.WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.onmessage = (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) p?.reject(new Error(`${msg.error.message} (${String(msg.error.code)})`));
      else p?.resolve(msg.result);
    } else for (const l of listeners) l(msg);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      id += 1;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const once = (method) =>
    new Promise((resolve) => {
      const l = (msg) => {
        if (msg.method === method) {
          listeners.delete(l);
          resolve(msg.params);
        }
      };
      listeners.add(l);
    });
  return { send, once, close: () => ws.close() };
}

// ---------- Página ----------

let cdp;

async function evaluate(expression) {
  const { result, exceptionDetails } = await cdp.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (exceptionDetails) throw new Error(`Error al evaluar: ${exceptionDetails.text} ${expression.slice(0, 80)}`);
  return result.value;
}

/** Abre la terminal con el tamaño, la preferencia de movimiento, JavaScript y el tamaño de letra pedidos. */
async function open({ width, height = 900, reduce = false, js = true, text = 16 }) {
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  await cdp.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-reduced-motion", value: reduce ? "reduce" : "no-preference" }],
  });
  await cdp.send("Emulation.setScriptExecutionDisabled", { value: !js });
  // Tamaño de letra predeterminado del navegador: 32 px es el texto al 200 % (las fuentes de la terminal van en rem).
  await cdp.send("Page.setFontSizes", { fontSizes: { standard: text, fixed: Math.round((text * 13) / 16) } });
  const loaded = cdp.once("Page.loadEventFired");
  await cdp.send("Page.navigate", { url: `${BASE}/` });
  await loaded;
  await sleep(1200);
}

const STATE = `(() => {
  const t = document.querySelector('.ticker');
  const track = t.querySelector('.ticker-track');
  const [items, copy] = track.querySelectorAll('ul');
  const anim = track.getAnimations()[0];
  const button = t.querySelector('.ticker-pausa');
  const root = document.documentElement;
  return {
    cinta: t.getAttribute('data-cinta'),
    pausa: t.getAttribute('data-pausa'),
    animations: track.getAnimations().length,
    playState: anim ? anim.playState : null,
    time: anim ? Number(anim.currentTime) : null,
    itemsWidth: items.getBoundingClientRect().width,
    copyWidth: copy.getBoundingClientRect().width,
    trackWidth: track.getBoundingClientRect().width,
    copyDisplay: getComputedStyle(copy).display,
    buttonDisplay: getComputedStyle(button).display,
    ariaPressed: button.getAttribute('aria-pressed'),
    // El botón se ve: en su centro no hay otro elemento encima (la pista animada lo tapaba a 320 px).
    buttonOnTop: (() => {
      const r = button.getBoundingClientRect();
      if (r.width === 0) return false;
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.ticker-pausa') === button;
    })(),
    overflowX: getComputedStyle(t).overflowX,
    tabindex: t.getAttribute('tabindex'),
    tapeScroll: t.scrollWidth,
    tapeClient: t.clientWidth,
    scrollLeft: t.scrollLeft,
    pageScroll: root.scrollWidth,
    pageClient: root.clientWidth,
    tapeRight: t.getBoundingClientRect().right,
    // Los elementos más profundos que se salen por la derecha sin que los recorte un contenedor con scroll propio
    // (como las tablas): son los que provocan el scroll de la página.
    overflowing: [...document.body.querySelectorAll('*')]
      .filter((e) => e.getBoundingClientRect().right > root.clientWidth + 1 && !e.closest('.fondo, .ticker-track'))
      .filter((e) => {
        for (let p = e.parentElement; p && p !== document.body; p = p.parentElement)
          if (getComputedStyle(p).overflowX !== 'visible') return false;
        return true;
      })
      .filter((e, _, all) => !all.some((o) => o !== e && e.contains(o)))
      .map((e) => (e.closest('.ticker') ? 'ticker:' : e.closest('[data-panel="grafico"]') ? 'grafico:' : '') + e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : '')),
  };
})()`;

const state = () => evaluate(STATE);

/** Avance de la animación, en ms, durante `ms` milisegundos. */
async function advance(ms = 800) {
  const a = (await state()).time;
  await sleep(ms);
  const b = (await state()).time;
  return a === null || b === null ? null : b - a;
}

async function center(selector) {
  return evaluate(`(() => {
    const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
}

async function moveMouse(x, y) {
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
}

async function click(selector) {
  const { x, y } = await center(selector);
  await moveMouse(x, y);
  for (const type of ["mousePressed", "mouseReleased"])
    await cdp.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
}

async function arrowRight() {
  for (const type of ["keyDown", "keyUp"])
    await cdp.send("Input.dispatchKeyEvent", {
      type,
      key: "ArrowRight",
      code: "ArrowRight",
      windowsVirtualKeyCode: 39,
    });
  await sleep(80);
}

async function tab(shift = false) {
  const modifiers = shift ? 8 : 0;
  for (const type of ["keyDown", "keyUp"])
    await cdp.send("Input.dispatchKeyEvent", { type, key: "Tab", code: "Tab", windowsVirtualKeyCode: 9, modifiers });
  await sleep(150);
}

const FOCUS = `(() => {
  const t = document.querySelector('.ticker');
  const a = document.activeElement;
  const r = a.getBoundingClientRect();
  const tr = t.getBoundingClientRect();
  return {
    inTape: t.contains(a),
    isButton: a.classList.contains('ticker-pausa'),
    inCopy: a.closest('.ticker-copia') !== null,
    symbol: a.closest('[data-symbol]')?.getAttribute('data-symbol') ?? null,
    visible: r.left >= tr.left - 1 && r.right <= tr.right + 1,
  };
})()`;

const near = (a, b, tolerance = 0.5) => Math.abs(a - b) <= tolerance;
const noPageScroll = (s) => s.pageScroll <= s.pageClient;

// ---------- Escenarios ----------

async function inMotion() {
  await open({ width: 1440 });
  const s = await state();
  check(s.cinta === "activa", `1440 px: la cinta se activa (data-cinta=${String(s.cinta)})`);
  check(s.playState === "running", `1440 px: la animación corre (${String(s.playState)})`);
  check((await advance()) > 400, "1440 px: la animación avanza");
  check(near(s.itemsWidth, s.copyWidth), `1440 px: la copia mide lo mismo (${s.itemsWidth} y ${s.copyWidth})`);
  check(
    near(s.trackWidth, s.itemsWidth + s.copyWidth),
    `1440 px: correr la pista un 50 % equivale a un juego de ítems (${s.trackWidth} = 2 × ${s.itemsWidth})`,
  );
  check(s.overflowX === "hidden" && s.copyDisplay !== "none", "1440 px: sin barra de scroll y con la copia visible");
  check(noPageScroll(s), `1440 px: la página no tiene scroll horizontal (${s.pageScroll} > ${s.pageClient})`);
  check(s.buttonOnTop, "1440 px: el botón de pausa se ve, por encima de los ítems");
}

async function pauseWithMouseAndButton() {
  await open({ width: 1440 });
  // La pista es más ancha que la pantalla: se apunta al centro de la cinta visible, sobre los ítems.
  const tape = await center(".ticker");
  await moveMouse(tape.x - 100, tape.y);
  await sleep(300);
  check((await state()).playState === "paused", "mouse encima: la animación se pausa");
  check((await advance()) === 0, "mouse encima: no avanza");
  await moveMouse(5, 880);
  await sleep(300);
  check((await state()).playState === "running", "mouse afuera: la animación sigue");

  await click(".ticker-pausa");
  await moveMouse(5, 880);
  await sleep(300);
  let s = await state();
  check(s.ariaPressed === "true" && s.pausa === "si", `botón: aria-pressed=${String(s.ariaPressed)} al pausar`);
  check(s.playState === "paused" && (await advance()) === 0, "botón: la animación queda en pausa");
  await click(".ticker-pausa");
  await moveMouse(5, 880);
  await sleep(300);
  s = await state();
  check(s.ariaPressed === "false" && s.pausa === null, `botón: aria-pressed=${String(s.ariaPressed)} al reanudar`);
  check(s.playState === "running" && (await advance()) > 400, "botón: la animación sigue");
}

/**
 * Centro de un enlace real que se ve entero dentro de la cinta. Las referencias van primero y ocupan más que la
 * pantalla: si todavía no se ve ningún enlace, adelanta la animación hasta el primero (al ritmo de la cinta, 45 px/s).
 */
const VISIBLE_LINK = `(() => {
  const t = document.querySelector('.ticker').getBoundingClientRect();
  const links = [...document.querySelectorAll('.ticker-track > ul:not(.ticker-copia) a')];
  const first = links[0].getBoundingClientRect();
  if (first.left > t.left + 8) {
    const anim = document.querySelector('.ticker-track').getAnimations()[0];
    anim.currentTime = Number(anim.currentTime) + ((first.left - t.left - 100) / 45) * 1000;
  }
  for (const a of links) {
    const r = a.getBoundingClientRect();
    if (r.left > t.left + 8 && r.right < t.right - 60) return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }
  return null;
})()`;

const SEARCH_FOCUS = "document.querySelector('input[type=search]').focus()";

/**
 * WCAG 2.2.2 pide poder dejar la cinta quieta mientras se usa el resto de la página: la pausa del botón no depende del
 * foco ni del mouse. También se prueba con toques en una pantalla angosta y con el foco que deja un clic en un enlace.
 */
async function pauseStaysAndLinkClick() {
  await open({ width: 1440 });
  await click(".ticker-pausa");
  await moveMouse(5, 880);
  await evaluate(SEARCH_FOCUS);
  await sleep(300);
  let s = await state();
  check(
    s.pausa === "si" && s.playState === "paused" && (await advance()) === 0,
    "botón: la cinta sigue quieta mientras se usa otra parte de la página",
  );
  await click(".ticker-pausa");
  await moveMouse(5, 880);

  // Mouse sobre un enlace: el foco llega al apretar el botón, sin :focus-visible. Se aprieta sobre el enlace y se
  // suelta afuera, para que no navegue: aun sin el mouse encima, la cinta queda en pausa mientras el enlace tenga foco.
  const link = await evaluate(VISIBLE_LINK);
  check(link !== null, "mouse en enlace: hay un enlace real visible");
  if (link !== null) {
    await moveMouse(link.x, link.y);
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...link, button: "left", clickCount: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 880, button: "left", buttons: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 5, y: 880, button: "left", clickCount: 1 });
    await sleep(300);
    const f = await evaluate(`(() => {
      const a = document.activeElement;
      return { link: a.tagName === 'A' && a.closest('.ticker-track') !== null, visible: a.matches(':focus-visible') };
    })()`);
    s = await state();
    check(
      f.link && !f.visible,
      `mouse en enlace: el foco queda en el enlace, sin :focus-visible (${String(f.visible)})`,
    );
    check(
      s.playState === "paused" && (await advance()) === 0,
      "mouse en enlace: la cinta queda en pausa sin el mouse encima",
    );
    await evaluate(SEARCH_FOCUS);
    await sleep(300);
    check((await state()).playState === "running", "mouse en enlace: al dejar el enlace, la cinta sigue");
  }

  // Pantalla táctil angosta: tocar el botón la pausa, sigue quieta al tocar otra parte y otro toque la reanuda.
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await open({ width: 390, height: 844 });
  const tapAt = async (selector) => {
    const { x, y } = await center(selector);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await sleep(300);
  };
  await tapAt(".ticker-pausa");
  await tapAt("h1");
  s = await state();
  check(
    s.ariaPressed === "true" && s.playState === "paused" && (await advance()) === 0,
    "toque: el botón la pausa y sigue quieta al tocar otra parte",
  );
  await tapAt(".ticker-pausa");
  s = await state();
  check(s.ariaPressed === "false" && s.playState === "running", "toque: otro toque en el botón la reanuda");
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
}

/**
 * Leer la cinta detenida (TAREA-19): con el foco en la propia cinta o pausada con el botón, lo que quedó fuera se
 * alcanza con las flechas o la rueda, sin que la pista salte. Al reanudarla o al salir, vuelve al comienzo.
 */
async function readWhileStopped() {
  await open({ width: 1440 });
  await evaluate("document.querySelector('.ticker').focus()");
  await sleep(300);
  let s = await state();
  const pausedAt = s.time;
  check(s.playState === "paused" && s.overflowX === "auto", "foco en la cinta: se pausa y se puede desplazar");
  for (let i = 0; i < 6; i++) await arrowRight();
  await sleep(400);
  s = await state();
  check(s.scrollLeft > 0, `foco en la cinta: las flechas la desplazan (scrollLeft ${s.scrollLeft})`);
  check(s.time === pausedAt, "foco en la cinta: la pista no salta al desplazarla");
  await evaluate("document.activeElement.blur()");
  await sleep(300);
  s = await state();
  check(s.scrollLeft === 0 && s.playState === "running", "foco en la cinta: al salir, vuelve al comienzo y sigue");

  await click(".ticker-pausa");
  await moveMouse(5, 880);
  await evaluate("document.activeElement.blur()");
  await sleep(300);
  s = await state();
  check(s.pausa === "si" && s.overflowX === "auto", `botón: pausada, se puede desplazar (overflow-x ${s.overflowX})`);
  const tape = await center(".ticker");
  await cdp.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: tape.x, y: tape.y, deltaX: 400, deltaY: 0 });
  await sleep(500);
  s = await state();
  check(s.scrollLeft > 0, `botón: pausada, la rueda la desplaza (scrollLeft ${s.scrollLeft})`);
  await click(".ticker-pausa");
  await moveMouse(5, 880);
  await sleep(300);
  s = await state();
  check(s.pausa === null && s.scrollLeft === 0, `botón: al reanudar, vuelve al comienzo (scrollLeft ${s.scrollLeft})`);
  check(s.overflowX === "hidden" && s.playState === "running", "botón: al reanudar, sigue sin barra de scroll");
}

async function keyboard() {
  await open({ width: 1440 });
  await evaluate("document.querySelector('.ticker').focus()");
  await tab();
  check((await evaluate(FOCUS)).isButton, "teclado: después de la cinta, el foco va al botón de pausa");

  const visited = [];
  for (let i = 0; i < 7; i++) {
    await tab();
    visited.push(await evaluate(FOCUS));
  }
  check(
    visited.every((f) => f.inTape && !f.inCopy && f.symbol !== null),
    "teclado: recorre solo los enlaces reales, nunca los de la copia",
  );
  let s = await state();
  const f = await evaluate(FOCUS);
  check(s.animations === 0 && s.overflowX === "auto", "teclado: con el foco en un enlace la cinta queda quieta");
  check(f.visible && s.scrollLeft > 0, `teclado: el enlace ${String(f.symbol)} se ve (scrollLeft ${s.scrollLeft})`);

  for (let i = 0; i < 7; i++) await tab(true);
  check((await evaluate(FOCUS)).isButton, "teclado: con Mayús+Tab vuelve al botón");
  await sleep(300);
  s = await state();
  check(s.scrollLeft === 0, `teclado: al volver al botón, el scroll vuelve a 0 (${s.scrollLeft})`);
  check(s.playState === "running" && (await advance()) > 400, "teclado: al volver al botón, la cinta sigue");

  for (let i = 0; i < 11; i++) await tab();
  check(!(await evaluate(FOCUS)).inTape, "teclado: después del último enlace, el foco sale de la cinta");
  await sleep(300);
  s = await state();
  check(s.scrollLeft === 0 && s.playState === "running", "teclado: al salir, la cinta vuelve al comienzo y sigue");
}

async function still() {
  await open({ width: 1440, reduce: true });
  const s = await state();
  check(s.cinta === null && s.animations === 0, "movimiento reducido: la cinta no se activa ni se anima");
  check(s.copyDisplay === "none" && s.buttonDisplay === "none", "movimiento reducido: sin copia ni botón");
  check(
    s.overflowX === "auto" && s.tabindex === "0" && s.tapeScroll > s.tapeClient,
    "movimiento reducido a 1440 px: scroll horizontal propio y enfocable, como antes",
  );
  check(noPageScroll(s), "movimiento reducido a 1440 px: la página no tiene scroll horizontal");
}

/**
 * Reflujo a 320 px (WCAG 1.4.10): la cinta no provoca scroll horizontal de la página en ningún estado. Desde la
 * TAREA-19, a 320 px (20em) la cinta no se mueve aunque el movimiento esté permitido: los ítems pasan a varias líneas,
 * sin scroll propio. Con texto al 200 %, el encabezado del gráfico ya desbordaba en main (542efdf), fuera del alcance
 * de la TAREA-17: ese desborde, y solo ese (dentro de [data-panel="grafico"]), se informa sin fallar.
 */
async function reflow() {
  // A 321 px la cinta todavía se mueve: el corte está en 320.
  await open({ width: 321, height: 700 });
  const moving = await state();
  check(moving.cinta === "activa" && moving.buttonOnTop, "321 px: la cinta se mueve y el botón de pausa se ve");
  for (const [label, options] of [
    ["con movimiento permitido", {}],
    ["con movimiento permitido y texto al 200 %", { text: 32 }],
    ["con movimiento reducido", { reduce: true }],
    ["con movimiento reducido y texto al 200 %", { reduce: true, text: 32 }],
    ["sin JavaScript", { js: false }],
    ["sin JavaScript y con texto al 200 %", { js: false, text: 32 }],
  ]) {
    await open({ width: 320, height: 700, ...options });
    const s = options.js === false ? await measureWithoutJs() : await state();
    const fromTape = s.overflowing.filter((e) => e.startsWith("ticker:"));
    check(
      s.tapeRight <= s.pageClient + 1 && fromTape.length === 0,
      `320 px ${label}: la cinta no se sale de la pantalla${fromTape.length === 0 ? "" : ` (${fromTape.join(", ")})`}`,
    );
    check(s.cinta === null && s.animations === 0, `320 px ${label}: la cinta no se mueve`);
    check(s.tapeScroll <= s.tapeClient + 1, `320 px ${label}: los ítems pasan a varias líneas dentro de la cinta`);
    if (options.text === undefined)
      check(
        noPageScroll(s),
        `320 px ${label}: la página no tiene scroll horizontal${noPageScroll(s) ? "" : ` (${s.overflowing.join(", ")})`}`,
      );
    else if (!noPageScroll(s)) {
      // Solo se tolera el desborde ya medido en main: el del panel del gráfico. Cualquier otro falla.
      const elsewhere = s.overflowing.filter((e) => !e.startsWith("grafico:"));
      check(
        elsewhere.length === 0,
        `320 px ${label}: fuera de la cinta, solo desborda el panel del gráfico${elsewhere.length === 0 ? "" : ` (${elsewhere.slice(0, 8).join(", ")})`}`,
      );
      notes.push(`320 px ${label}: el panel del gráfico desborda, como en main: ${s.overflowing.join(", ")}`);
    }
  }
}

/**
 * Sin JavaScript: la página ya cargó sin correr sus scripts (no hubo hidratación). Se vuelve a habilitar la ejecución
 * solo para medir con Runtime.evaluate, y se comprueba que la cinta siga sin activarse.
 */
async function measureWithoutJs() {
  await cdp.send("Emulation.setScriptExecutionDisabled", { value: false });
  const s = await state();
  await cdp.send("Emulation.setScriptExecutionDisabled", { value: true });
  if (s.cinta !== null) throw new Error("Sin JavaScript la cinta no debería activarse.");
  return s;
}

// ---------- Ejecución ----------

let server;
let browser;
try {
  server = await startServer();
  browser = await startBrowser();
  cdp = await connect(browser.wsUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  // Sin interfaz, la página no tiene el foco de la ventana y :focus no se aplicaría a un foco del script.
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  console.log(`Navegador: ${browser.path}`);
  for (const scenario of [
    inMotion,
    pauseWithMouseAndButton,
    pauseStaysAndLinkClick,
    readWhileStopped,
    keyboard,
    still,
    reflow,
  ]) {
    try {
      await scenario();
    } catch (error) {
      check(false, `${scenario.name}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
} catch (error) {
  check(false, error instanceof Error ? error.message : String(error));
} finally {
  cdp?.close();
  if (browser) {
    stopTree(browser.browser);
    await sleep(500);
    rmSync(browser.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  if (server) stopTree(server);
}

for (const label of passes) console.log(`  ✔ ${label}`);
for (const label of failures) console.log(`  ✖ ${label}`);
for (const label of notes) console.log(`  ℹ ${label}`);
console.log(`\n${String(passes.length)} controles aprobados, ${String(failures.length)} fallas.`);
process.exit(failures.length === 0 ? 0 : 1);
