#!/usr/bin/env node
/**
 * Verificación de la TAREA-18 (sin huecos entre los paneles) en un navegador real, contra el build de producción.
 * Uso: npm run build && node scripts/verify-huecos.mjs
 *
 * Levanta `next start` en un puerto local y abre Chrome o Edge sin interfaz, con el protocolo de DevTools por el
 * WebSocket que trae Node (sin dependencias). Mide, con el texto normal y al 200 %:
 * - a 1440, 1200 y 900 px, con y sin búsqueda: instrumentos y gráfico de la misma altura, el panel de instrumentos sin
 *   contenido que se salga, la lista con alto útil, paneles de una fila de la misma altura y filas completas;
 * - a 320 px: sin scroll horizontal y sin contenido recortado; con el texto al 200 % solo se tolera el desborde del
 *   gráfico que ya tenía main, medido con `--linea-base` sobre su build;
 * - el recorrido con el teclado por la lista de instrumentos (Tab, Mayús+Tab, ↓, ↑, Fin e Inicio): cada paso lleva al
 *   instrumento esperado,
 *   que se ve entero dentro de la lista y de la pantalla, con su contorno de foco.
 * Falla (exit 1) si algo no cumple. No hace pedidos a ningún host externo.
 */
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const PORT = process.env.VERIFY_HUECOS_PORT ?? "3140";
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
  const profile = mkdtempSync(join(tmpdir(), "verify-huecos-"));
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

async function open({ width, height = 900, text = 16, path = "/" }) {
  await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
  // Tamaño de letra predeterminado del navegador: 32 px es el texto al 200 % (las fuentes de la terminal van en rem).
  await cdp.send("Page.setFontSizes", { fontSizes: { standard: text, fixed: Math.round((text * 13) / 16) } });
  const loaded = cdp.once("Page.loadEventFired");
  await cdp.send("Page.navigate", { url: `${BASE}${path}` });
  await loaded;
  await sleep(800);
}

/** Elementos que provocan scroll horizontal de la página, sin contar lo que recortan contenedores con scroll propio. */
const OVERFLOWING = `(() => {
  const root = document.documentElement;
  return [...document.body.querySelectorAll('*')]
    .filter((e) => e.getBoundingClientRect().right > root.clientWidth + 1 && !e.closest('.fondo, .ticker'))
    .filter((e) => {
      for (let p = e.parentElement; p && p !== document.body; p = p.parentElement)
        if (getComputedStyle(p).overflowX !== 'visible') return false;
      return true;
    })
    .filter((e, _, all) => !all.some((o) => o !== e && e.contains(o)))
    .map((e) => (e.closest('[data-panel="grafico"]') ? 'grafico:' : '') + e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className ? '.' + e.className.split(' ')[0] : ''));
})()`;

const LAYOUT = `(() => {
  const box = (e) => e.getBoundingClientRect();
  // Agrupa los hijos de un contenedor por fila (misma posición vertical) y devuelve, por fila, las alturas y el espacio
  // entre el último y el borde derecho (negativo si se pasa).
  const rows = (selector) => {
    const parent = document.querySelector(selector);
    if (!parent) return null;
    const right = box(parent).right - parseFloat(getComputedStyle(parent).paddingRight);
    const groups = new Map();
    for (const child of parent.children) {
      if (getComputedStyle(child).display === 'none') continue;
      const b = box(child);
      const key = Math.round(b.top);
      groups.set(key, [...(groups.get(key) ?? []), b]);
    }
    return [...groups.values()].map((g) => ({
      count: g.length,
      heights: g.map((b) => Math.round(b.height)),
      free: Math.round(right - Math.max(...g.map((b) => b.right))),
    }));
  };
  // Recortes: el contenedor desborda en alto o en ancho, o un descendiente se sale de su caja. No cuenta lo que queda
  // dentro de un contenedor con scroll propio (tablas, lista de instrumentos) ni lo que no se ve, como el contenido de
  // un <details> cerrado.
  const clipped = [];
  for (const e of document.querySelectorAll('.insight, .row-referencias > *, .row-panels > *, [data-panel="instrumentos"]')) {
    const name = e.getAttribute('data-insight') ?? e.getAttribute('data-panel') ?? e.className;
    if (e.scrollWidth > e.clientWidth + 1) clipped.push(name + ' (ancho)');
    if (e.scrollHeight > e.clientHeight + 1) clipped.push(name + ' (alto)');
    const b = box(e);
    for (const d of e.querySelectorAll('*')) {
      const r = box(d);
      if (r.width === 0 || r.height === 0 || !d.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true })) continue;
      let scrolled = false;
      for (let p = d.parentElement; p && p !== e; p = p.parentElement)
        if (getComputedStyle(p).overflowX !== 'visible' || getComputedStyle(p).overflowY !== 'visible') scrolled = true;
      if (scrolled) continue;
      if (r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1) {
        clipped.push(name + ' > ' + d.tagName.toLowerCase() + (typeof d.className === 'string' && d.className ? '.' + d.className.split(' ')[0] : ''));
        break;
      }
    }
  }
  const side = document.querySelector('[data-panel="instrumentos"]');
  const chart = document.querySelector('[data-panel="grafico"]');
  const list = side.querySelector('.side-list');
  const links = list ? [...list.querySelectorAll('a[data-symbol]')] : [];
  const root = document.documentElement;
  const after = document.querySelector('.row-main').nextElementSibling;
  const l = list ? box(list) : null;
  return {
    sideHeight: Math.round(box(side).height),
    chartHeight: Math.round(box(chart).height),
    sideOverflow: side.scrollHeight - side.clientHeight,
    sideBottom: box(side).bottom,
    nextTop: box(after).top,
    sameColumn: Math.abs(box(side).left - box(chart).left) < 2,
    contained: getComputedStyle(side).contain.includes('size'),
    links: links.length,
    empty: side.querySelector('[data-empty]') !== null,
    listHeight: l ? Math.round(l.height) : null,
    listOverflow: list ? list.scrollHeight - list.clientHeight : null,
    // Sin scroll propio, todos los enlaces quedan dentro de la lista.
    linksInside: links.every((a) => {
      const r = box(a);
      return r.top >= l.top - 1 && r.bottom <= l.bottom + 1;
    }),
    linkHeight: links[0] ? Math.round(box(links[0]).height) : null,
    panels: rows('.row-panels'),
    referencias: rows('.row-referencias'),
    insights: rows('.insights-grid'),
    pageScroll: root.scrollWidth,
    pageClient: root.clientWidth,
    clipped,
    overflowing: ${OVERFLOWING},
  };
})()`;

const near = (a, b) => Math.abs(a - b) <= 1;
const textLabel = (text) => (text === 16 ? "texto normal" : "texto al 200 %");

/** Filas sin hueco: el contenedor existe, el último panel de cada fila llega justo al borde derecho y, si se pide, todos miden lo mismo. */
function fullRows(rows, label, equalHeights) {
  check(rows !== null && rows.length > 0, `${label}: el contenedor existe y tiene paneles`);
  if (rows === null) return;
  for (const [i, row] of rows.entries()) {
    check(Math.abs(row.free) <= 2, `${label}, fila ${String(i + 1)}: llega al borde derecho (${String(row.free)} px)`);
    if (equalHeights && row.count > 1)
      check(
        row.heights.every((h) => near(h, row.heights[0] ?? h)),
        `${label}, fila ${String(i + 1)}: paneles de la misma altura (${row.heights.join(", ")})`,
      );
  }
}

/** Estados de la búsqueda: cuántos instrumentos tiene que mostrar la lista. */
const PATHS = [
  { search: "sin búsqueda", path: "/", expect: (s) => s.links === 10 && !s.empty, what: "10 instrumentos" },
  {
    search: "con búsqueda de varios resultados",
    path: "/?buscar=DEMOE",
    expect: (s) => s.links > 1 && s.links < 10 && !s.empty,
    what: "entre 2 y 9 instrumentos",
  },
  {
    search: "con búsqueda sin resultados",
    path: "/?buscar=ZZZ",
    expect: (s) => s.links === 0 && s.empty,
    what: "el aviso sin resultados",
  },
];

async function wide() {
  for (const width of [1440, 1200, 900])
    for (const text of [16, 32])
      for (const { search, path, expect, what } of PATHS) {
        await open({ width, text, path });
        const s = await evaluate(LAYOUT);
        const label = `${String(width)} px, ${textLabel(text)}, ${search}`;
        check(expect(s), `${label}: la lista muestra ${what} (${String(s.links)})`);
        check(!s.sameColumn, `${label}: instrumentos y gráfico en dos columnas`);
        check(s.sideOverflow <= 1, `${label}: nada se sale del panel de instrumentos (${String(s.sideOverflow)} px)`);
        if (text === 16) {
          check(s.contained, `${label}: instrumentos se ajusta a la altura del gráfico`);
          check(
            near(s.sideHeight, s.chartHeight),
            `${label}: instrumentos y gráfico miden lo mismo (${String(s.sideHeight)} y ${String(s.chartHeight)})`,
          );
          if (s.links > 1)
            check(
              s.listHeight >= 2 * s.linkHeight,
              `${label}: la lista muestra al menos dos instrumentos (${String(s.listHeight)} px)`,
            );
        } else {
          // Con el texto agrandado, la regla en em no se aplica: la lista se ve entera, sin scroll propio.
          check(!s.contained, `${label}: instrumentos no se ajusta al gráfico`);
          if (s.links > 0)
            check(
              s.listOverflow <= 1 && s.linksInside,
              `${label}: la lista se ve entera, sin scroll propio (${String(s.listOverflow)} px)`,
            );
        }
        check(s.sideBottom <= s.nextTop, `${label}: los instrumentos no se superponen con la fila siguiente`);
        fullRows(s.panels, `${label}, mapa y comparador`, true);
        fullRows(s.referencias, `${label}, referencias`, true);
        fullRows(s.insights, `${label}, lectura`, false);
        check(s.clipped.length === 0, `${label}: sin contenido recortado (${s.clipped.join(", ")})`);
        check(
          s.pageScroll <= s.pageClient,
          `${label}: la página no tiene scroll horizontal (${s.overflowing.join(", ")})`,
        );
      }
}

/**
 * Desborde a 320 px con el texto al 200 % que ya tenía main (542efdf), medido con `--linea-base` sobre su build: es el
 * único que se tolera, en ese estado, con los mismos elementos y sin agrandar el scroll de la página.
 */
const BASELINE_320_200 = {
  scrollWidth: 364,
  overflowing: [
    "grafico:h2",
    "grafico:span.tag",
    "grafico:span.chart-name",
    "grafico:p.chart-price",
    "grafico:span.sma-legend",
    "grafico:span.sma-legend",
  ],
};

async function narrow() {
  for (const text of [16, 32]) {
    await open({ width: 320, height: 700, text });
    const s = await evaluate(LAYOUT);
    const label = `320 px, ${textLabel(text)}`;
    check(s.clipped.length === 0, `${label}: sin contenido recortado (${s.clipped.join(", ")})`);
    fullRows(s.insights, `${label}, lectura`, false);
    if (text === 16)
      check(
        s.pageScroll <= s.pageClient,
        `${label}: la página no tiene scroll horizontal (${s.overflowing.join(", ")})`,
      );
    else {
      check(
        JSON.stringify(s.overflowing) === JSON.stringify(BASELINE_320_200.overflowing),
        `${label}: solo desborda lo que ya desbordaba en main (${s.overflowing.join(", ")})`,
      );
      check(
        s.pageScroll <= BASELINE_320_200.scrollWidth,
        `${label}: el scroll de la página no crece respecto de main (${String(s.pageScroll)} ≤ ${String(BASELINE_320_200.scrollWidth)})`,
      );
      notes.push(`${label}: el encabezado del gráfico desborda como en main (${String(s.pageScroll)} px)`);
    }
  }
}

async function press(key, code, keyCode, modifiers = 0) {
  for (const type of ["keyDown", "keyUp"])
    await cdp.send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: keyCode, modifiers });
  await sleep(120);
}

const tab = (shift = false) => press("Tab", "Tab", 9, shift ? 8 : 0);

/**
 * El enlace enfocado: su índice, si se ve entero y si tiene :focus-visible con un contorno que cae dentro de su caja,
 * así que se ve con él. "Entero" es dentro de la lista y de la pantalla, sin nada encima en sus cuatro esquinas. Con
 * el texto al 200 % hay instrumentos más altos que la pantalla: para esos, se exige que llenen la pantalla, porque no
 * pueden verse enteros.
 */
const FOCUS = `(() => {
  const a = document.activeElement;
  const list = document.querySelector('.side-list');
  const r = a.getBoundingClientRect();
  const l = list.getBoundingClientRect();
  const links = [...list.querySelectorAll('a[data-symbol]')];
  const style = getComputedStyle(a);
  const width = parseFloat(style.outlineWidth);
  const top = Math.max(r.top, l.top, 0);
  const bottom = Math.min(r.bottom, l.bottom, innerHeight);
  const inside = (x, y) => document.elementFromPoint(x, y)?.closest('a') === a;
  const tall = r.height > Math.min(l.height, innerHeight) + 1;
  const shown = tall ? bottom - top >= Math.min(l.bottom, innerHeight) - Math.max(l.top, 0) - 1 : top <= r.top + 1 && bottom >= r.bottom - 1;
  return {
    index: links.indexOf(a),
    count: links.length,
    tall,
    visible:
      shown && r.left >= l.left - 1 && r.right <= l.right + 1 && r.right <= innerWidth + 1 &&
      inside(r.left + 3, top + 3) && inside(r.right - 3, top + 3) &&
      inside(r.left + 3, bottom - 3) && inside(r.right - 3, bottom - 3),
    focusVisible: a.matches(':focus-visible'),
    outline: style.outlineStyle !== 'none' && width > 0 && parseFloat(style.outlineOffset) + width <= 0,
    where: [r.top, r.bottom, innerHeight, l.top, l.bottom].map(Math.round).join('/'),
  };
})()`;

async function keyboard() {
  for (const text of [16, 32]) {
    await open({ width: 1440, text });
    const label = `teclado, ${textLabel(text)}`;
    await evaluate("document.querySelector('#buscar').focus()");
    let f = await evaluate(FOCUS);
    for (let i = 0; i < 10 && f.index === -1; i++) {
      await tab();
      f = await evaluate(FOCUS);
    }
    check(f.index === 0, `${label}: con Tab desde la búsqueda se llega al primer instrumento`);
    const count = f.count;
    const bad = [];
    // Cada paso tiene que llevar al índice esperado, con el enlace entero a la vista y su contorno.
    const step = async (how, expected) => {
      f = await evaluate(FOCUS);
      if (f.index !== expected) bad.push(`${how}: índice ${String(f.index)} en vez de ${String(expected)}`);
      else if (!f.visible || !f.focusVisible || !f.outline)
        bad.push(
          `${how} → ${String(f.index)} no se ve entero (${f.where}, ${String(f.focusVisible)}, ${String(f.outline)})`,
        );
    };
    await step("inicio", 0);
    for (let i = 1; i < count; i++) {
      await tab();
      await step("Tab", i);
    }
    for (let i = count - 2; i >= 0; i--) {
      await tab(true);
      await step("Mayús+Tab", i);
    }
    for (let i = 1; i < count; i++) {
      await press("ArrowDown", "ArrowDown", 40);
      await step("↓", i);
    }
    for (let i = count - 2; i >= 0; i--) {
      await press("ArrowUp", "ArrowUp", 38);
      await step("↑", i);
    }
    await press("End", "End", 35);
    await step("Fin", count - 1);
    await press("Home", "Home", 36);
    await step("Inicio", 0);
    check(count === 10, `${label}: la lista tiene los 10 instrumentos (${String(count)})`);
    check(
      bad.length === 0,
      `${label}: Tab, Mayús+Tab, ↓, ↑, Fin e Inicio llevan a cada instrumento, entero y con su contorno (${bad.join("; ")})`,
    );
    await press("End", "End", 35);
    await tab();
    f = await evaluate(FOCUS);
    check(f.index === -1, `${label}: después del último, Tab sale de la lista`);
  }
}

/** `--linea-base`: imprime el desborde a 320 px con el texto al 200 %, para medirlo sobre el build de otra rama. */
async function baseline() {
  await open({ width: 320, height: 700, text: 32 });
  const overflowing = await evaluate(OVERFLOWING);
  const scrollWidth = await evaluate("document.documentElement.scrollWidth");
  console.log(JSON.stringify({ scrollWidth, overflowing }, null, 2));
}

// ---------- Ejecución ----------

const onlyBaseline = process.argv.includes("--linea-base");
let server;
let browser;
try {
  server = await startServer();
  browser = await startBrowser();
  cdp = await connect(browser.wsUrl);
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  // Sin interfaz, la página no tiene el foco de la ventana: así el foco se comporta como en una ventana activa.
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  console.log(`Navegador: ${browser.path}`);
  for (const scenario of onlyBaseline ? [baseline] : [wide, narrow, keyboard]) {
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
