#!/usr/bin/env node
/**
 * Verificación de accesibilidad y responsive del recorrido MVP (TAREA-13, B7 parte 1), en Chrome sin interfaz.
 * Uso: npm run build && node scripts/verificar-accesibilidad.mjs [archivo-de-resultado.json] [carpeta-de-capturas]
 *
 * Levanta `next start`, abre Chrome con el protocolo DevTools (sin dependencias), recorre el MVP con el teclado
 * (búsqueda, ficha, radar, detalle y regreso) y revisa cada estado en varios anchos. Guarda el resultado completo,
 * con las excepciones y su motivo. Sale con código 1 si alguna comprobación falla.
 * No reemplaza a axe, a Lighthouse ni a la revisión con un lector de pantalla real.
 * Variables: CHROME_PATH, VERIFY_A11Y_PORT.
 */
/* global WebSocket, Buffer -- globales de Node 22+, que la configuración de ESLint para .mjs no declara. */
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const PORT = process.env.VERIFY_A11Y_PORT ?? "3320";
const CDP_PORT = "9335";
const BASE = `http://127.0.0.1:${PORT}`;
const CHROME = process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe";
const RESULT_FILE = process.argv[2] ?? null;
const SHOTS = process.argv[3] ?? null;
const WIDTHS = [320, 360, 390, 768, 899, 900, 1024, 1440];
const MIN_TARGET = 24;

const results = [];
const record = (state, width, check, ok, detail = null) => results.push({ state, width, check, ok, detail });

const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", PORT, "-H", "127.0.0.1"], {
  stdio: "ignore",
});
const profile = join(tmpdir(), "perfil-verificar-accesibilidad");
rmSync(profile, { recursive: true, force: true });
const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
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

/** Funciones auxiliares que se definen una vez en cada página. */
const HELPERS = `(() => {
  const rgb = (s) => { const m = /rgba?\\(([^)]+)\\)/.exec(s); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  // Fondo efectivo: se componen las capas semitransparentes de los antecesores hasta llegar a una opaca.
  const bgOf = (e) => {
    const layers = [];
    for (let n = e; n; n = n.parentElement) {
      const c = rgb(getComputedStyle(n).backgroundColor);
      if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; }
    }
    let out = { r: 11, g: 22, b: 40, a: 1 };
    for (const c of layers.reverse()) out = { r: c.r * c.a + out.r * (1 - c.a), g: c.g * c.a + out.g * (1 - c.a), b: c.b * c.a + out.b * (1 - c.a), a: 1 };
    return out;
  };
  const visibleArea = (e, rect) => {
    const r = rect ?? e.getBoundingClientRect();
    let box = { l: Math.max(r.left, 0), t: Math.max(r.top, 0), rr: Math.min(r.right, innerWidth), b: Math.min(r.bottom, innerHeight) };
    for (let n = e.parentElement; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.overflowX !== "visible" || s.overflowY !== "visible") {
        const p = n.getBoundingClientRect();
        box = { l: Math.max(box.l, p.left), t: Math.max(box.t, p.top), rr: Math.min(box.rr, p.right), b: Math.min(box.b, p.bottom) };
      }
    }
    return Math.max(0, box.rr - box.l) * Math.max(0, box.b - box.t);
  };
  const name = (e) =>
    (e.getAttribute("aria-label") ?? "").trim() ||
    (e.getAttribute("aria-labelledby") ?? "").split(/\\s+/).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
  const focusables = () => [...document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex]")]
    .filter((e) => e.checkVisibility() && e.tabIndex >= 0);
  // Valores de cada indicador de foco posible, para compararlos uno por uno con su estado sin foco.
  const indicators = (e) => {
    const s = getComputedStyle(e);
    const r = e.querySelector("rect");
    return {
      outline: [s.outlineStyle, s.outlineWidth, s.outlineColor, s.outlineOffset].join("|"),
      shadow: s.boxShadow,
      border: [s.borderTopColor, s.borderTopWidth, s.borderRightColor, s.borderBottomColor, s.borderLeftColor].join("|"),
      stroke: r ? [getComputedStyle(r).stroke, getComputedStyle(r).strokeWidth].join("|") : "",
    };
  };
  /** Área visible de un anillo: la caja exterior menos la interior, después de los recortes. */
  const ringArea = (e, outer, inner) => visibleArea(e, outer) - visibleArea(e, inner);
  const grow = (r, d) => new DOMRect(r.left - d, r.top - d, r.width + 2 * d, r.height + 2 * d);
  window.__verif = { rgb, lum, ratio, bgOf, visibleArea, name, focusables, indicators, ringArea, grow };
  return true;
})()`;

/** Comprobaciones del DOM, del desborde y de los objetivos táctiles. Devuelve fallas y excepciones con detalle. */
const DOM_CHECKS = `(() => {
  const { name } = window.__verif;
  const out = {};
  const vw = innerWidth;
  out.overflow = document.documentElement.scrollWidth > vw + 1;
  out.wide = [...document.querySelectorAll("body *")]
    .filter((e) => e.getBoundingClientRect().right > vw + 1 && !e.closest("[role=region], section[aria-label], svg"))
    .slice(0, 5).map((e) => e.tagName + "." + String(e.className).split(" ")[0]);
  out.lang = document.documentElement.lang;
  const viewport = document.querySelector("meta[name=viewport]")?.content ?? "";
  out.viewportBlocksZoom = /user-scalable\\s*=\\s*(no|0)|maximum-scale\\s*=\\s*1(\\.0)?\\b/.test(viewport);
  out.h1 = document.querySelectorAll("h1").length;
  const levels = [...document.querySelectorAll("h1, h2, h3, h4, h5, h6")].map((h) => Number(h.tagName[1]));
  out.headingJumps = levels.filter((l, i) => i > 0 && l > (levels[i - 1] ?? 1) + 1).length;
  const accName = (e) => name(e) || (e.textContent ?? "").trim() || (e.getAttribute("title") ?? "").trim();
  out.unnamed = [...document.querySelectorAll("a[href], button")].filter((e) => !accName(e)).map((e) => e.outerHTML.slice(0, 80));
  out.unlabeled = [...document.querySelectorAll("input:not([type=hidden]), select, textarea")]
    .filter((e) => !(e.labels?.length || name(e))).map((e) => e.outerHTML.slice(0, 80));
  out.brokenRefs = [];
  for (const attr of ["aria-labelledby", "aria-describedby", "aria-controls"]) {
    for (const e of document.querySelectorAll("[" + attr + "]")) {
      for (const id of e.getAttribute(attr).split(/\\s+/)) if (id && !document.getElementById(id)) out.brokenRefs.push(attr + "=" + id);
    }
  }
  out.tables = [...document.querySelectorAll("table")].filter((t) => !t.querySelector("caption") || !t.querySelector("th[scope]")).map((t) => t.outerHTML.slice(0, 60));
  // Objetivos táctiles (WCAG 2.2, 2.5.8).
  const targets = [...document.querySelectorAll("a[href], button, input:not([type=hidden]), select, summary, [role=slider]")]
    .filter((e) => e.checkVisibility() && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0);
  const rects = targets.map((e) => e.getBoundingClientRect());
  const small = rects.map((r) => r.width < ${MIN_TARGET} || r.height < ${MIN_TARGET});
  const center = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  out.smallTargets = [];
  out.exceptions = [];
  targets.forEach((e, i) => {
    if (!small[i]) return;
    const r = rects[i];
    const label = (accName(e) || e.outerHTML).slice(0, 50) + " (" + Math.round(r.width) + "×" + Math.round(r.height) + ")";
    // En línea: dentro de una oración, con texto inmediatamente antes o después en el mismo bloque.
    const adjacentText = (node) => node && node.nodeType === 3 ? (node.textContent ?? "").trim() : "";
    const neighbours = adjacentText(e.previousSibling) + adjacentText(e.nextSibling);
    if (getComputedStyle(e).display === "inline" && e.closest("p, li, dd") && /\\p{L}{3}/u.test(neighbours)) {
      out.exceptions.push({ objetivo: label, motivo: "en línea", textoVecino: neighbours.slice(0, 40) });
      return;
    }
    // Equivalente: otro control visible y operable lleva al mismo destino y cumple el tamaño.
    const href = e.getAttribute("href");
    const eq = href === null ? -1 : targets.findIndex((o, j) =>
      j !== i && o.getAttribute("href") === href && !small[j] && o.getAttribute("aria-disabled") !== "true" &&
      getComputedStyle(o).pointerEvents !== "none" && o.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
    if (eq >= 0) {
      const q = rects[eq];
      out.exceptions.push({
        objetivo: label,
        motivo: "equivalente",
        caja: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
        equivalente: (accName(targets[eq]) || href).slice(0, 50),
        cajaEquivalente: [Math.round(q.left), Math.round(q.top), Math.round(q.width), Math.round(q.height)],
      });
      return;
    }
    // Separación: el círculo de 24 px no toca otro objetivo ni el círculo de otro objetivo chico.
    const c = center(r);
    // Distancia mínima: a otro objetivo grande se mide del centro al borde; a otro chico, entre centros.
    let nearest = Infinity;
    rects.forEach((o, j) => {
      if (j === i) return;
      const d = small[j]
        ? Math.hypot(center(o).x - c.x, center(o).y - c.y) / 2
        : Math.hypot(Math.max(o.left - c.x, 0, c.x - o.right), Math.max(o.top - c.y, 0, c.y - o.bottom));
      nearest = Math.min(nearest, d);
    });
    if (nearest < ${MIN_TARGET} / 2) out.smallTargets.push(label);
    else out.exceptions.push({
      objetivo: label,
      motivo: "separación suficiente",
      caja: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
      distanciaMinima: Math.round(nearest * 10) / 10,
    });
  });
  return out;
})()`;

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
  const CODES = { Tab: 9, Enter: 13, Escape: 27, ArrowRight: 39, ArrowDown: 40, End: 35 };
  const key = async (k, modifiers = 0, text = "") => {
    const base = { key: k, code: k, windowsVirtualKeyCode: CODES[k] ?? 0, modifiers };
    // Las teclas sin carácter (flechas, Tab) van como rawKeyDown, como las manda el navegador.
    await cdp("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", ...base, ...(text ? { text } : {}) });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", ...base });
  };
  const ENTER = String.fromCharCode(13);
  const waitLoad = async () => {
    for (let i = 0; i < 100 && !events.some((e) => e.method === "Page.loadEventFired"); i++) await sleep(100);
    events.length = 0;
    await sleep(800);
    await evaluate(HELPERS);
  };
  const setWidth = (width) =>
    cdp("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: width < 900 });
  const open = async (path, width) => {
    await setWidth(width);
    // Primero about:blank: navegar a la misma URL con el mismo ancla no recarga el documento.
    await cdp("Page.navigate", { url: "about:blank" });
    await sleep(100);
    events.length = 0;
    await cdp("Page.navigate", { url: BASE + path });
    await waitLoad();
  };
  const activeId = () => evaluate("document.activeElement?.id ?? ''");
  const location = () => evaluate("location.pathname + location.search + location.hash");

  await cdp("Page.enable");
  await cdp("Runtime.enable");
  await cdp("Emulation.setFocusEmulationEnabled", { enabled: true });

  // ---------- Recorrido con el teclado: cada navegación y su destino de foco, en cada ancho ----------
  const STATES = [["inicio", "/"]];
  for (const width of WIDTHS) {
    const typeAndEnter = async (q) => {
      await open("/", width);
      await evaluate("document.getElementById('buscar').focus(); 1");
      await cdp("Input.insertText", { text: q });
      await key("Enter", 0, ENTER);
      await waitLoad();
      return location();
    };
    const many = await typeAndEnter("demo");
    record(
      "búsqueda con varios resultados",
      width,
      "recorrido: el foco queda en el campo",
      (await activeId()) === "buscar",
      many,
    );
    const none = await typeAndEnter("zzz");
    record(
      "búsqueda sin resultados",
      width,
      "recorrido: el foco queda en el campo",
      (await activeId()) === "buscar",
      none,
    );
    const ficha = await typeAndEnter("beta");
    record(
      "ficha abierta",
      width,
      "recorrido: Enter abre la ficha y el foco va a su título",
      ficha === "/?simbolo=DEMOBETA#grafico-titulo" && (await activeId()) === "grafico-titulo",
      ficha,
    );
    await open("/", width);
    const link = await evaluate(
      "document.querySelector('[data-panel=radar] a[href*=senal]')?.getAttribute('href') ?? ''",
    );
    record("detalle de señal", width, "recorrido: hay una señal para abrir", link !== "", link);
    if (link === "") continue;
    await evaluate("document.querySelector('[data-panel=radar] a[href*=senal]').focus(); 1");
    await key("Enter", 0, ENTER);
    await waitLoad();
    const detail = await location();
    record(
      "detalle de señal",
      width,
      "recorrido: Enter abre el detalle y el foco va a su título",
      detail.includes("senal=") && (await activeId()) === "senal-titulo",
      detail,
    );
    await evaluate("document.querySelector('[data-cerrar-senal]').focus(); 1");
    await key("Enter", 0, ENTER);
    await waitLoad();
    const back = await location();
    record(
      "regreso al radar",
      width,
      "recorrido: Cerrar detalle vuelve y el foco va al título del radar",
      back === "/#radar-titulo" && (await activeId()) === "radar-titulo",
      back,
    );
    if (width === 1440) {
      STATES.push(
        ["búsqueda con varios resultados", many],
        ["búsqueda sin resultados", none],
        ["ficha abierta", ficha],
        ["detalle de señal", detail],
        ["regreso al radar", back],
      );
    }
  }
  if (STATES.length < 6)
    record(
      "recorrido",
      1440,
      "recorrido: se alcanzaron los 6 estados",
      false,
      STATES.map((s) => s[0]),
    );

  // ---------- Cada estado, en cada ancho ----------
  for (const [state, path] of STATES) {
    for (const width of WIDTHS) {
      await open(path, width);
      // Se abren los <details> para revisar también las tablas de adentro.
      await evaluate("document.querySelectorAll('details').forEach((d) => { d.open = true; }); 1");
      await sleep(150);
      const d = await evaluate(DOM_CHECKS);
      record(state, width, "sin desborde global", !d.overflow, d.overflow ? d.wide : null);
      record(state, width, "idioma y zoom permitido", d.lang.startsWith("es") && !d.viewportBlocksZoom, {
        lang: d.lang,
      });
      record(state, width, "un h1 y títulos sin saltos", d.h1 === 1 && d.headingJumps === 0, {
        h1: d.h1,
        saltos: d.headingJumps,
      });
      record(state, width, "nombres y etiquetas", d.unnamed.length === 0 && d.unlabeled.length === 0, [
        ...d.unnamed,
        ...d.unlabeled,
      ]);
      record(state, width, "referencias ARIA", d.brokenRefs.length === 0, d.brokenRefs);
      record(state, width, "tablas con caption y scope", d.tables.length === 0, d.tables);
      record(state, width, "objetivos táctiles (2.5.8)", d.smallTargets.length === 0, {
        fallas: d.smallTargets,
        excepciones: d.exceptions,
      });

      // Teclado: Tab recorre todo sin trampas, con foco visible; Shift+Tab vuelve paso a paso.
      const total = await evaluate(`(() => {
        // Sin foco en nada antes de medir el estilo base (la página puede haber enfocado el campo al cargar).
        document.activeElement?.blur?.();
        const els = window.__verif.focusables();
        els.forEach((e, i) => {
          e.dataset.verifIdx = String(i);
          const s = getComputedStyle(e);
          const r = e.querySelector("rect");
          e.dataset.verifBase = JSON.stringify(window.__verif.indicators(e));
        });
        document.body.tabIndex = -1;
        document.body.focus();
        document.body.removeAttribute("tabindex");
        window.scrollTo(0, 0);
        return els.length;
      })()`);
      const seen = [];
      const invisible = [];
      const indicatorCount = {};
      let trap = null;
      let ended = false;
      for (let i = 0; i < total + 30; i++) {
        await key("Tab");
        const info = await evaluate(`(() => {
          const { rgb, ratio, bgOf, visibleArea } = window.__verif;
          const e = document.activeElement;
          if (!e || e === document.body || e === document.documentElement) return null;
          const { indicators, ringArea, grow } = window.__verif;
          const s = getComputedStyle(e);
          const base = JSON.parse(e.dataset.verifBase ?? "{}");
          const now = indicators(e);
          const er = e.getBoundingClientRect();
          const outsideBg = bgOf(e.parentElement ?? e);
          const ownBg = bgOf(e);
          // Cada indicador cuenta solo si cambió él mismo con el foco, contrasta 3:1 con lo que tiene al lado y su
          // propia área (no la del contenido) se ve después de los recortes.
          // Contorno: con offset negativo se dibuja adentro y contrasta con el fondo del propio elemento.
          const ow = parseFloat(s.outlineWidth);
          const off = parseFloat(s.outlineOffset) || 0;
          const outlineColor = rgb(s.outlineColor);
          const outline = now.outline !== base.outline && s.outlineStyle !== "none" && ow >= 1 && outlineColor !== null &&
            ratio(outlineColor, off < 0 ? ownBg : outsideBg) >= 3 && ringArea(e, grow(er, off + ow), grow(er, off)) > 0;
          // Borde: el anillo del borde, contra el fondo de afuera.
          const bw = parseFloat(s.borderTopWidth);
          const borderColor = rgb(s.borderTopColor);
          const border = now.border !== base.border && bw >= 1 && borderColor !== null && ratio(borderColor, outsideBg) >= 3 &&
            ringArea(e, er, grow(er, -bw)) > 0;
          // Sombra: la primera sombra; si es interior, contra el fondo propio y dentro de la caja.
          const shadowColor = rgb(s.boxShadow);
          const inset = /inset/.test(s.boxShadow);
          const nums = (s.boxShadow.replace(/rgba?\\([^)]*\\)/, "").match(/-?[\\d.]+px/g) ?? []).map(parseFloat);
          // Geometría real de la sombra: desplazamiento (x, y), desenfoque y extensión. Sin alcance ni desplazamiento no
          // dibuja nada fuera (o dentro, si es interior) de la caja, y no cuenta como indicador.
          const [dx = 0, dy = 0, blur = 0, spread = 0] = nums;
          // La extensión puede ser negativa: la sombra se contrae (no se impone un alcance mínimo).
          const reach = blur + spread;
          const shifted = new DOMRect(er.left + dx, er.top + dy, er.width, er.height);
          // Caja ampliada (o contraída, con d negativo) sin medidas negativas.
          const sized = (r, d) => {
            const w = Math.max(0, r.width + 2 * d), h = Math.max(0, r.height + 2 * d);
            return new DOMRect(r.left + r.width / 2 - w / 2, r.top + r.height / 2 - h / 2, w, h);
          };
          const overlap = (a, b) => {
            const l = Math.max(a.left, b.left), t = Math.max(a.top, b.top);
            return new DOMRect(l, t, Math.max(0, Math.min(a.right, b.right) - l), Math.max(0, Math.min(a.bottom, b.bottom) - t));
          };
          // Exterior: lo que la sombra pinta fuera de la caja. Interior: lo que pinta dentro, menos el hueco central.
          const shadowArea = inset
            ? visibleArea(e, er) - visibleArea(e, overlap(er, sized(shifted, -reach)))
            : visibleArea(e, sized(shifted, reach)) - visibleArea(e, overlap(sized(shifted, reach), er));
          const shadow = now.shadow !== base.shadow && s.boxShadow !== "none" && shadowColor !== null &&
            ratio(shadowColor, inset ? ownBg : outsideBg) >= 3 && shadowArea > 0;
          // Trazo SVG: el anillo del trazo, contra el fondo y contra el relleno del propio tile.
          const r = e.querySelector("rect");
          const stroke = r ? rgb(getComputedStyle(r).stroke) : null;
          const fill = r ? rgb(getComputedStyle(r).fill) : null;
          const sw = r ? parseFloat(getComputedStyle(r).strokeWidth) : 0;
          const rr = r ? r.getBoundingClientRect() : er;
          const svg = r !== null && now.stroke !== base.stroke && stroke !== null && sw >= 1.5 && ratio(stroke, outsideBg) >= 3 &&
            (fill === null || ratio(stroke, fill) >= 3) && ringArea(e, grow(rr, sw / 2), grow(rr, -sw / 2)) > 0;
          const kinds = [outline && "contorno", border && "borde", shadow && "sombra", svg && "trazo"].filter(Boolean);
          // Lo que recibe foco sin estar en la lista inicial (por ejemplo, un contenedor con scroll) recibe su propio id.
          if (e.dataset.verifIdx === undefined) e.dataset.verifIdx = "x" + String(document.querySelectorAll("[data-verif-idx]").length);
          return { id: e.dataset.verifIdx, ok: kinds.length > 0, indicador: kinds, html: e.outerHTML.slice(0, 70) };
        })()`);
        if (info === null) {
          ended = true;
          break;
        }
        if (seen.includes(info.id)) {
          // Volver al primero es el fin del ciclo; volver a otro es una trampa.
          if (info.id !== seen[0]) trap = info.html;
          else ended = true;
          break;
        }
        seen.push(info.id);
        if (!info.ok) invisible.push(info.html);
        for (const k of info.indicador) indicatorCount[k] = (indicatorCount[k] ?? 0) + 1;
      }
      // Cobertura: cada elemento enfocable de la lista inicial se visitó, y el recorrido terminó (volvió al primero
      // o salió del documento), no se cortó por el límite de pasos.
      const missing = [];
      for (let k = 0; k < total; k++) if (!seen.includes(String(k))) missing.push(k);
      record(state, width, "Tab recorre todo, sin trampas y termina", trap === null && ended && missing.length === 0, {
        pasos: seen.length,
        total,
        trampa: trap,
        terminó: ended,
        sinVisitar: missing.slice(0, 10),
      });
      record(state, width, "foco visible (contraste y área) en cada elemento", invisible.length === 0, {
        fallas: invisible.slice(0, 8),
        indicadores: indicatorCount,
      });
      const skip = await evaluate(`(() => {
        const first = document.querySelector('[data-verif-idx="${seen[0] ?? ""}"]');
        const href = first?.getAttribute("href") ?? "";
        return { href, destino: href.startsWith("#") && document.getElementById(href.slice(1)) !== null };
      })()`);
      record(state, width, "primer Tab: saltar al contenido", skip.href === "#contenido" && skip.destino, skip);
      const wrong = [];
      for (let k = 1; k < seen.length; k++) {
        await evaluate(`document.querySelector('[data-verif-idx="${seen[k]}"]')?.focus(); 1`);
        await key("Tab", 8);
        const back = await evaluate("document.activeElement?.dataset?.verifIdx ?? ''");
        if (back !== seen[k - 1]) wrong.push({ desde: seen[k], esperado: seen[k - 1], volvió: back });
      }
      record(
        state,
        width,
        "Shift+Tab vuelve al anterior en cada paso",
        seen.length > 1 && wrong.length === 0,
        wrong.slice(0, 5),
      );

      // Regiones con scroll: con nombre, y el teclado las desplaza. Se recarga la página para que lo anterior (el
      // recorrido con Tab y Shift+Tab) no influya.
      await open(path, width);
      await evaluate("document.querySelectorAll('details').forEach((d) => { d.open = true; }); 1");
      await sleep(150);
      const scrollers = await evaluate(`(() => [...document.querySelectorAll("body *")].filter((e) => {
          if (!e.checkVisibility()) return false;
          const s = getComputedStyle(e);
          return /(auto|scroll)/.test(s.overflowX + s.overflowY) && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1);
        }).map((e, i) => { e.dataset.verifScroll = String(i); return { i, x: e.scrollWidth > e.clientWidth + 1, tabla: e.querySelector("table") !== null, nombre: window.__verif.name(e), html: e.outerHTML.slice(0, 60) }; }))()`);
      const badScroll = [];
      for (const sc of scrollers) {
        const sel = `[data-verif-scroll="${sc.i}"]`;
        // Se enfoca la región (Chrome vuelve enfocables los contenedores con scroll) o su primer elemento enfocable.
        await evaluate(
          `(() => { const s = document.querySelector('${sel}'); s.scrollLeft = 0; s.scrollTop = 0; s.focus(); if (document.activeElement !== s) s.querySelector("a[href], button, summary, [tabindex]")?.focus(); return 1; })()`,
        );
        const focused = await evaluate(`document.activeElement === document.querySelector('${sel}')`);
        // Enfocar desplaza la página hasta la región (puede ser animado): se espera antes de mandar las flechas, y
        // se reintenta una vez si las flechas llegaron durante ese desplazamiento.
        let moved = false;
        for (let attempt = 0; attempt < 2 && !moved; attempt++) {
          await sleep(400);
          for (let n = 0; n < 6; n++) await key(sc.x ? "ArrowRight" : "ArrowDown");
          await sleep(500);
          moved = await evaluate(
            `(() => { const s = document.querySelector('${sel}'); return s.scrollLeft + s.scrollTop > 0; })()`,
          );
        }
        // A 320 px, un contenedor con scroll horizontal que no es una tabla no tiene excepción de reflujo.
        if (width <= 320 && sc.x && !sc.tabla)
          badScroll.push({ region: sc.html, motivo: "scroll horizontal no tabular a 320 px" });
        if (!sc.nombre || !moved) {
          const after = await evaluate(
            `(() => { const s = document.querySelector('${sel}'); const a = document.activeElement; return { ancho: s.scrollWidth + "/" + s.clientWidth, alto: s.scrollHeight + "/" + s.clientHeight, foco: a.tagName + "." + String(a.className) + (a.getAttribute("aria-label") ? "[" + a.getAttribute("aria-label") + "]" : "") }; })()`,
          );
          badScroll.push({ region: sc.html, nombre: sc.nombre, enfocada: focused, seDesplazó: moved, ...after });
        }
      }
      record(state, width, "regiones con scroll: con nombre y desplazables con el teclado", badScroll.length === 0, {
        regiones: scrollers.map((sc) => ({
          nombre: sc.nombre,
          eje: sc.x ? "horizontal" : "vertical",
          justificación: sc.tabla
            ? "tabla de datos: contenido bidimensional, excepción de reflujo de WCAG 1.4.10"
            : width > 320
              ? "no tabular, a más de 320 px de ancho: fuera del alcance de WCAG 1.4.10"
              : "sin justificación",
        })),
        fallas: badScroll,
      });

      if (SHOTS && (width === 320 || width === 1440) && (state === "inicio" || state === "detalle de señal")) {
        mkdirSync(SHOTS, { recursive: true });
        await evaluate("window.scrollTo(0, 0); document.activeElement?.blur?.(); 1");
        const h = await evaluate("Math.min(document.documentElement.scrollHeight, 6000)");
        const { data } = await cdp("Page.captureScreenshot", {
          format: "png",
          captureBeyondViewport: true,
          clip: { x: 0, y: 0, width, height: h, scale: 1 },
        });
        const file = `${state.replace(/\s+/g, "-").normalize("NFD").replace(/[̀-ͯ]/g, "")}-${String(width)}.png`;
        writeFileSync(join(SHOTS, file), Buffer.from(data, "base64"));
      }
    }
  }

  // ---------- Texto al 200 % (aproximación de WCAG 1.4.4; el zoom real queda para la revisión manual) ----------
  for (const [state, path] of STATES) {
    await open(path, 1280);
    // Cinta en movimiento (TAREA-17): lo que sale por un costado vuelve por el otro, y quien necesita leerla la pausa
    // con su botón (WCAG 2.2.2). Se mide pausada (TAREA-19): así, lo que quedó fuera tiene que poder desplazarse y no
    // contar como recorte. Si la pausa no deja la cinta quieta y desplazable, el control falla.
    const cinta = await evaluate(`(() => {
      const button = document.querySelector('.ticker[data-cinta="activa"] .ticker-pausa');
      if (!button) return { enMovimiento: false };
      button.click();
      return { enMovimiento: true };
    })()`);
    if (cinta.enMovimiento) {
      await sleep(200);
      Object.assign(
        cinta,
        await evaluate(`(() => {
          const tape = document.querySelector(".ticker");
          const track = tape.querySelector(".ticker-track");
          return { pausada: tape.dataset.pausa === "si" && getComputedStyle(track).animationPlayState === "paused", overflowX: getComputedStyle(tape).overflowX };
        })()`),
      );
    }
    const t = await evaluate(`(() => {
      document.querySelectorAll("details").forEach((d) => { d.open = true; });
      // Tamaño de cada texto antes de ampliar, para declarar qué amplía la aproximación.
      const texts = [...document.querySelectorAll("body *")].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
      const before = texts.map((e) => parseFloat(getComputedStyle(e).fontSize));
      document.documentElement.style.fontSize = "200%";
      const notEnlarged = [...new Set(texts.filter((e, i) => parseFloat(getComputedStyle(e).fontSize) < (before[i] ?? 0) * 1.5)
        .map((e) => (e.closest("svg") ? "svg" : e.tagName.toLowerCase()) + (e.getAttribute("class") ? "." + String(e.getAttribute("class")).split(" ")[0] : "")))];
      const overflow = document.documentElement.scrollWidth > innerWidth + 1;
      // Texto recortado por cualquier contenedor que oculta lo que sobra (no por una región con scroll, que se
      // recorre con el teclado). Un title o un nombre accesible no alcanzan: el texto visible no se puede perder.
      const clipped = [...document.querySelectorAll("body *")].filter((e) => {
        if (!e.checkVisibility() || !(e.textContent ?? "").trim()) return false;
        // Texto solo para lectores de pantalla (.visually-hidden): está recortado a propósito.
        const s = getComputedStyle(e);
        const box = e.getBoundingClientRect();
        if (box.width <= 1 && box.height <= 1 && (s.clip === "rect(0px, 0px, 0px, 0px)" || s.position === "absolute")) return false;
        if (!/(hidden|clip)/.test(s.overflowX + s.overflowY) && s.textOverflow !== "ellipsis") return false;
        if (e.closest("svg")) return false;
        return e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1;
      }).map((e) => e.outerHTML.slice(0, 70));
      // Controles tapados: el centro de cada control visible tiene que ser el control o algo de adentro.
      // Controles tapados: cada control recibe el foco (como con el teclado; así aparece el enlace para saltar al
      // contenido) y el centro de su caja visible tiene que ser el control o algo de adentro.
      const covered = window.__verif.focusables().filter((e) => {
        e.focus();
        e.scrollIntoView({ block: "center", inline: "center" });
        // Un enlace en línea partido en dos renglones tiene una caja por renglón: se mide el primero, porque el
        // centro de la caja total puede caer entre renglones, sobre la celda.
        const q = e.getClientRects()[0] ?? e.getBoundingClientRect();
        // Un control enfocable sin tamaño no se puede ver ni tocar: es una falla.
        if (q.width === 0 || q.height === 0) return true;
        const at = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
        // Nada en ese punto, o un antecesor: el control no se puede alcanzar con el puntero.
        return at === null || (at !== e && !e.contains(at));
      }).map((e) => e.outerHTML.slice(0, 70));
      return {
        overflow,
        clipped: clipped.slice(0, 10),
        clippedCount: clipped.length,
        covered: covered.slice(0, 10),
        // Límite de la aproximación: estos textos no crecen con la fuente raíz (unidades fijas o del viewBox del SVG).
        noAmpliados: notEnlarged,
      };
    })()`);
    const cintaOk = !cinta.enMovimiento || (cinta.pausada === true && cinta.overflowX === "auto");
    record(
      state,
      1280,
      "texto al 200 %: sin desborde, recortes ni controles tapados",
      !t.overflow && t.clippedCount === 0 && t.covered.length === 0 && cintaOk,
      { ...t, cinta },
    );
  }

  ws.close();
} finally {
  stop();
}

const failed = results.filter((r) => !r.ok);
const summary = {};
for (const r of results) {
  summary[r.check] ??= { ok: 0, fallas: 0 };
  summary[r.check][r.ok ? "ok" : "fallas"]++;
}
const exceptions = results
  .filter((r) => r.check === "objetivos táctiles (2.5.8)" && r.detail?.excepciones?.length)
  .map((r) => ({ estado: r.state, ancho: r.width, excepciones: r.detail.excepciones }));
const report = {
  comprobaciones: results.length,
  fallas: failed.length,
  resumen: summary,
  detalleDeFallas: failed,
  excepciones2_5_8: exceptions,
  resultados: results,
};
if (RESULT_FILE) writeFileSync(RESULT_FILE, `${JSON.stringify(report, null, 2)}\n`);
console.log(
  JSON.stringify(
    { comprobaciones: report.comprobaciones, fallas: report.fallas, resumen: summary, detalleDeFallas: failed },
    null,
    2,
  ),
);
process.exit(failed.length === 0 ? 0 : 1);
