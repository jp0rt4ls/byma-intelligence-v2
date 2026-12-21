/**
 * Pruebas de interfaz de la terminal DEMO (TAREA-05; adaptan UI-01 a UI-10 del borrador).
 *
 * Corren contra `next start` sobre el build de producción: `npm run build && npm run test:ui`.
 * Leen el HTML con un analizador mínimo propio y se apoyan solo en las marcas de HTML acordadas
 * (data-panel, data-symbol, data-range, data-type, data-chart-table, data-notices, data-empty,
 * data-insight, data-series, data-chip, aria-current…), no en textos de diseño.
 * Los valores esperados salen del proveedor DEMO con la misma semilla y la misma hora que la página.
 */
import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { InstrumentKey, Quote } from "../../src/domain/contracts.ts";
import { createDemoProvider, demoInstrumentKeys } from "../../src/adapters/demo/index.ts";
import { DEFAULT_SYMBOL, TERMINAL_AS_OF_UTC, TERMINAL_SEED } from "../../src/features/terminal/config.ts";
import { startServer, type PageResponse, type UiServer } from "./server.ts";

// ---------------------------------------------------------------------------------------------
// Analizador mínimo de HTML (React escapa " & < > ' en atributos y texto, así que alcanza).
// ---------------------------------------------------------------------------------------------

interface Tag {
  name: string;
  attrs: Map<string, string>;
  /** Índice del "<" de apertura. */
  start: number;
  /** Índice siguiente al ">" de apertura. */
  end: number;
  selfClosing: boolean;
}

const OPEN_TAG = /<([a-zA-Z][\w-]*)((?:\s+[^\s=>/]+(?:="[^"]*")?)*)\s*(\/?)>/g;
const ATTR = /([^\s=]+)(?:="([^"]*)")?/g;

const parseAttrs = (raw: string): Map<string, string> => {
  const attrs = new Map<string, string>();
  for (const m of raw.matchAll(ATTR)) attrs.set((m[1] ?? "").toLowerCase(), m[2] ?? "");
  return attrs;
};

/** Etiquetas de apertura de un fragmento, en orden. Con `name`, solo las de ese elemento. */
const openTags = (html: string, name?: string): Tag[] =>
  [...html.matchAll(OPEN_TAG)]
    .map((m) => ({
      name: (m[1] ?? "").toLowerCase(),
      attrs: parseAttrs(m[2] ?? ""),
      start: m.index,
      end: m.index + m[0].length,
      selfClosing: m[3] === "/",
    }))
    .filter((t) => name === undefined || t.name === name);

/** El elemento completo (apertura, contenido y cierre) que empieza en `tag`. */
const outerHtml = (html: string, tag: Tag): string => {
  if (tag.selfClosing) return html.slice(tag.start, tag.end);
  const re = new RegExp(`<(/?)${tag.name}\\b[^>]*?(/?)>`, "gi");
  re.lastIndex = tag.end;
  let depth = 1;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[1] === "/") depth--;
    else if (m[2] !== "/") depth++;
    if (depth === 0) return html.slice(tag.start, m.index + m[0].length);
  }
  assert.fail(`<${tag.name}> sin cierre en el HTML`);
};

const hasAttr = (tag: Tag, attr: string, value?: string): boolean =>
  tag.attrs.has(attr) && (value === undefined || tag.attrs.get(attr) === value);

/** Todos los elementos con ese atributo (y valor, si se da). */
const findAll = (html: string, attr: string, value?: string, name?: string): string[] =>
  openTags(html, name)
    .filter((t) => hasAttr(t, attr, value))
    .map((t) => outerHtml(html, t));

/** El primer elemento con ese atributo; falla con un mensaje claro si no está. */
const findOne = (html: string, attr: string, value?: string, name?: string): string => {
  const found = findAll(html, attr, value, name)[0];
  assert.ok(
    found !== undefined,
    `No se encontró ${name ? `<${name}> ` : ""}con ${attr}${value === undefined ? "" : `="${value}"`}`,
  );
  return found;
};

const panel = (html: string, id: string): string => findOne(html, "data-panel", id);

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  middot: "·",
};

/** Espacios duros (Intl usa U+00A0 y U+202F) como espacio común. */
const HARD_SPACES = new RegExp(`[${String.fromCharCode(0xa0, 0x202f)}]`, "g");
const normalizeSpaces = (s: string): string => s.replace(HARD_SPACES, " ").replace(/\s+/g, " ").trim();

/** Texto visible de un fragmento: sin scripts, estilos, comentarios ni etiquetas. */
const textOf = (fragment: string): string =>
  normalizeSpaces(
    fragment
      .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
      .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
      .replace(/&([a-z]+);/gi, (whole, name: string) => ENTITIES[name.toLowerCase()] ?? whole),
  );

/** Textos de los enlaces de un fragmento, con su etiqueta de apertura. */
const links = (fragment: string): { tag: Tag; text: string }[] =>
  openTags(fragment, "a").map((tag) => ({ tag, text: textOf(outerHtml(fragment, tag)) }));

// ---------------------------------------------------------------------------------------------
// Datos esperados (proveedor DEMO) y servidor
// ---------------------------------------------------------------------------------------------

const price = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const RANGES = ["1D", "1S", "1M", "3M", "1A", "5A"] as const;
const TYPES = ["area", "linea", "velas"] as const;
const PROVENANCE_NOTICE = "DEMO · DATOS SINTÉTICOS · No es tiempo real";
const DATASET_VERSION = `1.1.0+seed.${String(TERMINAL_SEED)}`;

const INVALID_PATHS = [
  "/?rango=xx",
  `/?tipo=${encodeURIComponent("<script>")}`,
  "/?simbolo=NOEXISTE",
  "/?comparar=A,B,C,D",
  "/?rango=",
  "/?moneda=xx",
];

/** URL con el gráfico pedido en USD CCL (TAREA-07). */
const USD_PATHS = [
  "/?moneda=usd",
  "/?moneda=usd&rango=5A",
  "/?moneda=usd&rango=1D",
  "/?simbolo=DEMOETA36D&moneda=usd",
  // El índice convertido (TAREA-09).
  "/?simbolo=DEMOINDICE&moneda=usd",
  "/?simbolo=DEMOINDICE&moneda=usd&rango=5A",
  "/?simbolo=DEMOINDICE&moneda=usd&rango=1D",
];

/** Todas las URL que se revisan en las pruebas transversales (procedencia y CSP). */
const ALL_PATHS = [
  "/",
  "/?simbolo=DEMOINDICE",
  "/?simbolo=DEMOBETA",
  ...RANGES.map((r) => `/?rango=${r}`),
  ...TYPES.map((t) => `/?tipo=${t}`),
  "/?medias=0",
  "/?buscar=beta",
  "/?buscar=zzz",
  // Buscador con Enter (TAREA-11): varios resultados y ninguno; el resultado único redirige (prueba 42).
  "/?buscar=demo&ir=1",
  "/?buscar=zzz&ir=1",
  "/?comparar=DEMOBETA,DEMOGAMMA",
  "/?comparar=ninguna",
  ...USD_PATHS,
  ...INVALID_PATHS,
];

let server: UiServer | undefined;
let keys: InstrumentKey[] = [];
let quotes: Quote[] = [];
const cache = new Map<string, Promise<PageResponse>>();

/** Respuesta de una ruta (se pide una sola vez por corrida, salvo en la prueba de determinismo). */
const page = (path: string): Promise<PageResponse> => {
  let res = cache.get(path);
  if (!res) {
    assert.ok(server, "El servidor no arrancó");
    res = server.get(path);
    cache.set(path, res);
  }
  return res;
};

/** HTML de una ruta que tiene que responder 200. */
const html200 = async (path: string): Promise<string> => {
  const res = await page(path);
  assert.equal(res.status, 200, `${path}: estado ${String(res.status)}`);
  return res.html;
};

/** Dos GET de la misma ruta dan el mismo HTML salvo nonces e ids de React (no usa la caché). */
const assertDeterministic = async (path: string): Promise<void> => {
  assert.ok(server, "El servidor no arrancó");
  const normalize = (res: PageResponse): string => {
    const nonce = /'nonce-([A-Za-z0-9+/=]+)'/.exec(res.headers.get("content-security-policy") ?? "")?.[1];
    let html = res.html;
    if (nonce) html = html.split(nonce).join("NONCE");
    return html
      .replace(/nonce="[^"]*"/g, 'nonce="NONCE"')
      .replace(/_R_[A-Za-z0-9]*_/g, "_R_ID_")
      .replace(/«[rR][^»]*»/g, "«r»");
  };
  const a = normalize(await server.get(path));
  const b = normalize(await server.get(path));
  if (a !== b) {
    let i = 0;
    while (i < a.length && a[i] === b[i]) i++;
    assert.fail(
      `${path}: el HTML difiere desde el carácter ${String(i)}:\n  1: …${a.slice(Math.max(0, i - 80), i + 80)}…\n  2: …${b.slice(Math.max(0, i - 80), i + 80)}…`,
    );
  }
};

/** Texto de cada elemento con data-fecha del fragmento. */
const dateLabels = (fragment: string): string[] => findAll(fragment, "data-fecha").map(textOf);

/** href de un enlace con las entidades de HTML resueltas. */
const hrefOf = (tag: Tag): string => (tag.attrs.get("href") ?? "").replace(/&amp;/g, "&");

/** Parámetros de búsqueda de un href relativo. */
const queryOf = (href: string): URLSearchParams => new URL(href, "http://localhost").searchParams;

/** "0,00" como número suelto (no "10,00" ni "0,001"); una variación "0,00 %" no cuenta como valor. */
const ZERO_VALUE = /(?<![\d.,])0,00(?![\d]|\s?%)/;

const LAST_CLOSE = "cierre del 19/10/2026";
const FORBIDDEN_CLOSE = "cierre del 20/10/2026";
const REFERENCE_IDS = ["fx_ccl", "fx_mep", "country_risk", "index_usd"] as const;
const FX_SERIES = ["fx_official", "fx_mep", "fx_ccl", "fx_informal"] as const;
const SECTORS = ["demo-finanzas", "demo-energia", "demo-tecnologia"] as const;
const ADRS: Record<string, string> = {
  DEMOALFAADR: "DEMOALFA",
  DEMOBETAADR: "DEMOBETA",
  DEMOGAMMAADR: "DEMOGAMMA",
};
const ADR_READINGS = ["Local por encima del promedio", "Local por debajo del promedio", "En línea"];
/** Textos exactos de la TAREA-09. */
const DEMO_FUNCTION = "Función DEMO: sin fuente real autorizada";
const ADR_COSTS =
  "El CCL implícito no contempla costos de operación ni spread y no representa una oportunidad de operación.";
const INDEX_USD = "Índice DEMO convertido a USD mediante CCL sintético";
/** El gráfico lleva el rótulo del índice convertido solo con el índice seleccionado y en USD. */
const INDEX_USD_CHART_PATHS = new Set(USD_PATHS.filter((p) => p.includes("simbolo=DEMOINDICE")));
const RECOMMENDATION = /\b(cara|caro|barata|barato|comprar|vender|compre|venda)\b/i;
/** URL en las que se revisan las fechas (precisión 2 de TAREA-07). */
const DATE_PATHS = ["/", "/?simbolo=DEMOBETA", "/?simbolo=DEMOINDICE", ...USD_PATHS];

before(async () => {
  keys = demoInstrumentKeys().filter((k) => k.market === "BYMA");
  quotes = await createDemoProvider({ seed: TERMINAL_SEED, asOfUtc: TERMINAL_AS_OF_UTC }).getQuotes(keys);
  server = await startServer();
});

after(async () => {
  await server?.stop();
});

// ---------------------------------------------------------------------------------------------
// Casos
// ---------------------------------------------------------------------------------------------

describe("terminal DEMO sobre next start", () => {
  test("1. GET / responde 200 y la cinta tiene un data-symbol por instrumento, en el orden del proveedor", async () => {
    const tape = panel(await html200("/"), "cinta");
    const symbols = openTags(tape, "li")
      .map((t) => t.attrs.get("data-symbol"))
      .filter((s) => s !== undefined);
    assert.equal(keys.length, 10, "el universo DEMO tiene 10 instrumentos");
    assert.deepEqual(
      symbols,
      keys.map((k) => k.symbol),
    );
    for (const s of symbols) assert.ok(s.startsWith("DEMO"), `símbolo sin prefijo DEMO: ${s}`);
  });

  test("2. el último precio de cada instrumento en la cinta coincide con el proveedor", async () => {
    const tape = panel(await html200("/"), "cinta");
    keys.forEach((key, i) => {
      const last = quotes[i]?.last;
      assert.ok(typeof last === "number", `${key.symbol}: el proveedor no dio last`);
      const item = textOf(findOne(tape, "data-symbol", key.symbol, "li"));
      const expected = normalizeSpaces(price.format(last));
      assert.ok(item.includes(expected), `${key.symbol}: se esperaba ${expected} en «${item}»`);
    });
  });

  test("3. índice: responde 200, el gráfico no muestra volumen 0 y la lectura dice «No aplica» en beta y volumen", async () => {
    const html = await html200("/?simbolo=DEMOINDICE");
    const chart = panel(html, "grafico");
    const table = findOne(chart, "data-chart-table", undefined, "table");
    const zeros = [...openTags(table, "td"), ...openTags(table, "th")]
      .map((t) => textOf(outerHtml(table, t)))
      .filter((text) => /^0(,0+)?$/.test(text));
    assert.deepEqual(zeros, [], "la tabla del índice muestra un volumen 0 como dato");
    const insights = panel(html, "lectura");
    for (const id of ["beta", "volumen"]) {
      const card = textOf(findOne(insights, "data-insight", id, "article"));
      assert.ok(card.includes("No aplica"), `lectura ${id} del índice sin «No aplica»: «${card}»`);
    }
  });

  test("4. selección: DEMOBETA queda marcado en el panel y en el gráfico", async () => {
    const html = await html200("/?simbolo=DEMOBETA");
    const nav = panel(html, "instrumentos");
    const current = openTags(nav, "a").filter((t) => hasAttr(t, "aria-current", "true"));
    assert.deepEqual(
      current.map((t) => t.attrs.get("data-symbol")),
      ["DEMOBETA"],
    );
    const chartTag = openTags(html).find((t) => hasAttr(t, "data-panel", "grafico"));
    assert.equal(chartTag?.attrs.get("data-symbol"), "DEMOBETA");
  });

  for (const range of RANGES) {
    test(`5. rango ${range}: data-range, enlace activo y filas en la tabla`, async () => {
      const html = await html200(`/?rango=${range}`);
      const chartTag = openTags(html).find((t) => hasAttr(t, "data-panel", "grafico"));
      assert.equal(chartTag?.attrs.get("data-range"), range);
      const nav = findOne(html, "aria-label", "Rango", "nav");
      const active = links(nav).filter((l) => hasAttr(l.tag, "aria-current", "true"));
      assert.deepEqual(
        active.map((l) => l.text),
        [range],
      );
      const table = findOne(html, "data-chart-table", undefined, "table");
      const tbody = outerHtml(table, openTags(table, "tbody")[0] ?? assert.fail("tabla sin <tbody>"));
      const rows = openTags(tbody, "tr").length;
      assert.ok(rows > 0, `${range}: tabla sin filas`);
      if (range === "1D") assert.ok(rows <= 72, `1D: ${String(rows)} filas (máximo 72)`);
      if (range === "1A") assert.ok(rows === 252 || rows === 253, `1A: ${String(rows)} filas (se esperaban 252 o 253)`);
    });
  }

  for (const type of TYPES) {
    test(`6. tipo ${type}: data-type correcto`, async () => {
      const html = await html200(`/?tipo=${type}`);
      const chartTag = openTags(html).find((t) => hasAttr(t, "data-panel", "grafico"));
      assert.equal(chartTag?.attrs.get("data-type"), type);
    });
  }

  test("7. búsqueda: «beta» filtra el panel y «zzz» muestra el estado vacío", async () => {
    const nav = panel(await html200("/?buscar=beta"), "instrumentos");
    const listed = openTags(nav, "a").map((t) => t.attrs.get("data-symbol"));
    assert.ok(listed.includes("DEMOBETA"), "falta DEMOBETA");
    assert.ok(!listed.includes("DEMOGAMMA"), "DEMOGAMMA no debería aparecer");

    const empty = panel(await html200("/?buscar=zzz"), "instrumentos");
    const message = findOne(empty, "data-empty");
    assert.ok(textOf(message).includes("Ninguna especie coincide"), `estado vacío: «${textOf(message)}»`);
    assert.ok(
      links(message).some((l) => l.text.includes("Quitar búsqueda")),
      "falta el enlace «Quitar búsqueda»",
    );
    assert.ok(!openTags(empty, "a").some((t) => t.attrs.has("data-symbol")), "el panel vacío lista instrumentos");
  });

  for (const path of INVALID_PATHS) {
    test(`8. parámetros inválidos ${path}: 200, avisos y «Quitar parámetros»`, async () => {
      const html = await html200(path);
      const notices = findOne(html, "data-notices");
      assert.ok(openTags(notices, "li").length > 0, "avisos sin <li>");
      assert.ok(
        links(notices).some((l) => l.tag.attrs.get("href") === "/" && l.text.includes("Quitar parámetros")),
        "falta el enlace «Quitar parámetros» hacia /",
      );
      assert.ok(!html.includes("<script>"), "el valor crudo <script> aparece sin escapar");
    });
  }

  test("8b. sin parámetros no hay avisos", async () => {
    assert.equal(findAll(await html200("/"), "data-notices").length, 0);
  });

  for (const path of ALL_PATHS) {
    test(`9. procedencia visible en ${path}`, async () => {
      const html = await html200(path);
      const header = openTags(html, "header")[0];
      assert.ok(header, "falta <header>");
      assert.ok(textOf(outerHtml(html, header)).includes(PROVENANCE_NOTICE), "el encabezado no muestra el aviso DEMO");
      const provenance = panel(html, "procedencia");
      assert.ok(
        openTags(provenance, "time").some((t) => t.attrs.get("datetime") === TERMINAL_AS_OF_UTC),
        `falta <time datetime="${TERMINAL_AS_OF_UTC}">`,
      );
      const text = textOf(provenance);
      assert.ok(text.includes(DATASET_VERSION), `falta ${DATASET_VERSION}`);
      assert.ok(text.includes("No aplica: datos sintéticos"), "falta «No aplica: datos sintéticos»");
      assert.ok(!/sin demora/i.test(html), "aparece «sin demora»");
    });
  }

  test("10. mapa de calor: explica la ponderación por monto operado y no incluye el índice", async () => {
    const heat = panel(await html200("/"), "mapa-calor");
    assert.ok(textOf(heat).includes("monto operado"), "falta la nota de ponderación por monto operado");
    assert.ok(
      openTags(heat, "a").some((t) => t.attrs.has("data-symbol")),
      "el mapa no tiene tiles",
    );
    assert.equal(findAll(heat, "data-symbol", "DEMOINDICE", "a").length, 0, "el índice aparece como tile");
  });

  test("11. comparador: series del índice y de las dos especies, fichas marcadas", async () => {
    const comparator = panel(await html200("/?comparar=DEMOBETA,DEMOGAMMA"), "comparador");
    const series = openTags(comparator, "path")
      .map((t) => t.attrs.get("data-series"))
      .filter((s) => s !== undefined);
    for (const s of ["DEMOINDICE", "DEMOBETA", "DEMOGAMMA"]) assert.ok(series.includes(s), `falta la serie ${s}`);
    const chips = openTags(comparator, "a").filter((t) => t.attrs.has("data-chip"));
    const chosen = chips.filter((t) => hasAttr(t, "aria-current", "true")).map((t) => t.attrs.get("data-chip"));
    assert.deepEqual([...chosen].sort(), ["DEMOBETA", "DEMOGAMMA"]);
  });

  test("12. estructura accesible", async () => {
    const html = await html200("/");
    assert.equal(openTags(html, "h1").length, 1, "debe haber un solo <h1>");
    assert.ok(
      openTags(html, "html").some((t) => t.attrs.get("lang") === "es-AR"),
      'falta <html lang="es-AR">',
    );
    assert.ok(
      openTags(html, "main").some((t) => t.attrs.get("id") === "contenido"),
      'falta <main id="contenido">',
    );
    assert.ok(
      openTags(html, "a").some((t) => t.attrs.get("href") === "#contenido"),
      'falta el enlace "Saltar al contenido"',
    );
    const table = findOne(html, "data-chart-table", undefined, "table");
    assert.ok(openTags(table, "caption").length === 1, "la tabla del gráfico no tiene <caption>");
    assert.ok(
      openTags(table, "th").some((t) => t.attrs.has("scope")),
      "la tabla del gráfico no tiene encabezados con scope",
    );
    const svg = openTags(panel(html, "grafico"), "svg").find((t) => t.attrs.get("role") === "img");
    assert.ok(svg?.attrs.get("aria-label"), 'el gráfico no tiene <svg role="img" aria-label>');
  });

  test("13. determinismo: dos GET /?rango=1A dan el mismo HTML salvo nonces e ids de React", async () => {
    await assertDeterministic("/?rango=1A");
  });

  for (const path of ALL_PATHS) {
    test(`14. CSP en el HTML de ${path}: sin style=, todo script y style con nonce, sin otros orígenes`, async () => {
      const res = await page(path);
      const nonce = /'nonce-([A-Za-z0-9+/=]+)'/.exec(res.headers.get("content-security-policy") ?? "")?.[1];
      assert.ok(nonce, "la CSP no trae nonce");
      assert.ok(!res.html.includes(' style="'), 'hay un atributo style=" en el HTML');
      const tags = openTags(res.html).filter((t) => t.name === "script" || t.name === "style");
      assert.ok(tags.length > 0, "no hay <script> (¿cambió el HTML de Next?)");
      const unsigned = tags.filter((t) => t.attrs.get("nonce") !== nonce).map((t) => res.html.slice(t.start, t.end));
      assert.deepEqual(unsigned, [], "<script> o <style> sin el nonce de la cabecera");
      const external = openTags(res.html)
        .flatMap((t) => [t.attrs.get("src"), t.attrs.get("href")])
        .filter((v): v is string => v !== undefined && /^(https?:)?\/\//i.test(v.trim()));
      assert.deepEqual(external, [], "recursos o enlaces de otro origen");
    });
  }

  // Regresiones de AUDITORIA-05.

  test("15. comparador: quitar la última especie deja solo el índice (observación 1)", async () => {
    for (const start of ["/?comparar=DEMOBETA", "/"]) {
      const comparator = panel(await html200(start), "comparador");
      const chosen = openTags(comparator, "a").filter(
        (t) => t.attrs.has("data-chip") && hasAttr(t, "aria-current", "true"),
      );
      assert.equal(chosen.length, 1, `${start}: tiene que haber una sola ficha elegida`);
      const href = (chosen[0]?.attrs.get("href") ?? "").replace(/&amp;/g, "&");
      assert.ok(href.includes("comparar=ninguna"), `${start}: el enlace para quitar es ${href}`);

      const after = panel(await html200(href), "comparador");
      const series = openTags(after, "path")
        .map((t) => t.attrs.get("data-series"))
        .filter((s) => s !== undefined);
      assert.deepEqual(series, ["DEMOINDICE"], `${href}: quedaron series de especies`);
      assert.equal(
        openTags(after, "a").filter((t) => t.attrs.has("data-chip") && hasAttr(t, "aria-current", "true")).length,
        0,
        `${href}: una ficha sigue marcada como elegida`,
      );
    }
    // Los demás enlaces conservan la elección vacía.
    const html = await html200("/?comparar=ninguna");
    const row = findOne(panel(html, "instrumentos"), "data-symbol", "DEMOBETA", "a");
    assert.ok(row.includes("comparar=ninguna"), "la fila del panel pierde comparar=ninguna");
    const hidden = openTags(panel(html, "instrumentos"), "input").find((t) => t.attrs.get("name") === "comparar");
    assert.equal(hidden?.attrs.get("value"), "ninguna", "la búsqueda pierde comparar=ninguna");
  });

  test("16. cinta y panel muestran la unidad de cada precio (observación 2)", async () => {
    const html = await html200("/");
    const expected: Record<string, string> = {
      DEMOALFA: "ARS",
      DEMOETA36D: "USD MEP",
      DEMOTHETA28: "USD CCL",
      DEMOINDICE: "puntos",
    };
    for (const [symbol, unit] of Object.entries(expected)) {
      const quote = quotes.find((q) => q.key.symbol === symbol);
      assert.ok(quote?.last !== undefined && quote.last !== null, `${symbol} sin último`);
      const withUnit = `${normalizeSpaces(price.format(quote.last))} ${unit}`;
      const tape = textOf(findOne(panel(html, "cinta"), "data-symbol", symbol, "li"));
      assert.ok(tape.includes(withUnit), `cinta ${symbol}: «${tape}» no incluye «${withUnit}»`);
      const row = textOf(findOne(panel(html, "instrumentos"), "data-symbol", symbol, "a"));
      assert.ok(row.includes(withUnit), `panel ${symbol}: «${row}» no incluye «${withUnit}»`);
    }
  });

  test("17. comparador con tabla equivalente: fechas, encabezados y valores base 100 (observación 3)", async () => {
    const comparator = panel(await html200("/?comparar=DEMOBETA,DEMOGAMMA"), "comparador");
    const table = findOne(comparator, "data-compare-table", undefined, "table");
    assert.equal(openTags(table, "caption").length, 1, "la tabla del comparador no tiene <caption>");
    const headers = openTags(table, "th")
      .filter((t) => t.attrs.get("scope") === "col")
      .map((t) => textOf(outerHtml(table, t)));
    assert.deepEqual(headers, ["Fecha", "DEMOINDICE (índice)", "DEMOBETA", "DEMOGAMMA"]);
    const body = outerHtml(table, openTags(table, "tbody")[0] ?? assert.fail("sin <tbody>"));
    const rows = openTags(body, "tr").map((t) => outerHtml(body, t));
    assert.equal(rows.length, 253, "una fila por rueda común");
    for (const r of rows) {
      assert.equal(openTags(r, "th").filter((t) => t.attrs.get("scope") === "row").length, 1);
      assert.ok(openTags(r, "time").some((t) => /^\d{4}-\d{2}-\d{2}T/.test(t.attrs.get("datetime") ?? "")));
    }
    const first = rows[0] ?? "";
    assert.deepEqual(
      openTags(first, "td").map((t) => textOf(outerHtml(first, t))),
      ["100,00", "100,00", "100,00"],
      "la primera rueda no está en base 100",
    );
  });

  test("18. la tabla del gráfico incluye las EMA visibles, con su unidad (TAREA-10)", async () => {
    const headers = (table: string): string[] => openTags(table, "th").map((t) => textOf(outerHtml(table, t)));
    const daily = headers(findOne(await html200("/"), "data-chart-table", undefined, "table"));
    for (const h of ["EMA 9 ruedas", "EMA 50 ruedas", "EMA 200 ruedas"]) assert.ok(daily.includes(h), `falta ${h}`);
    const weekly = headers(findOne(await html200("/?rango=5A"), "data-chart-table", undefined, "table"));
    assert.ok(weekly.includes("EMA 200 semanas"), "falta EMA 200 semanas");
    const hidden = headers(findOne(await html200("/?medias=0"), "data-chart-table", undefined, "table"));
    assert.ok(!hidden.some((h) => h.startsWith("EMA") || h.startsWith("Media")), "medias=0 sigue mostrando las EMA");
  });

  // TAREA-07 (E5): dólares, riesgo país, sectores, ADR y moneda del gráfico.

  test("19. cinta: las cuatro referencias van al comienzo, con su fecha real y sin valores 0,00", async () => {
    const tape = panel(await html200("/"), "cinta");
    const tags = openTags(tape);
    const refs = tags.filter((t) => t.attrs.has("data-ref"));
    assert.deepEqual(
      refs.map((t) => t.attrs.get("data-ref")),
      [...REFERENCE_IDS],
      "referencias de la cinta",
    );
    const firstSymbol = tags.find((t) => t.attrs.has("data-symbol"));
    assert.ok(firstSymbol, "la cinta no tiene instrumentos");
    for (const ref of refs) {
      assert.ok(
        ref.start < firstSymbol.start,
        `${String(ref.attrs.get("data-ref"))} no está antes de los instrumentos`,
      );
    }
    for (const id of REFERENCE_IDS) {
      const item = findOne(tape, "data-ref", id);
      const dates = dateLabels(item);
      assert.ok(dates.length > 0, `${id}: sin data-fecha`);
      const date = dates.join(" | ");
      if (id === "index_usd") {
        assert.ok(
          date.includes(`20/10/2026 15:30 con CCL del ${LAST_CLOSE}`),
          `${id}: la fecha es «${date}» (cotización del 20/10 15:30 con el CCL del cierre del 19/10)`,
        );
      } else {
        assert.ok(date.includes(LAST_CLOSE), `${id}: la fecha es «${date}», se esperaba «${LAST_CLOSE}»`);
      }
      assert.ok(!date.includes(FORBIDDEN_CLOSE), `${id}: «${date}»`);
      assert.ok(!ZERO_VALUE.test(textOf(item)), `${id}: muestra 0,00 como valor: «${textOf(item)}»`);
    }
  });

  test("20. los cuatro paneles de E5 están, cada uno con su tabla alternativa accesible", async () => {
    const html = await html200("/");
    for (const id of ["dolar", "riesgo-pais", "sectores", "adr"]) {
      const section = panel(html, id);
      const table = findOne(section, "data-table", id, "table");
      assert.equal(openTags(table, "caption").length, 1, `${id}: la tabla no tiene <caption>`);
      assert.ok(
        openTags(table, "th").some((t) => t.attrs.has("scope")),
        `${id}: la tabla no tiene encabezados con scope`,
      );
      assert.ok(dateLabels(section).length > 0, `${id}: el panel no muestra la fecha de su dato (data-fecha)`);
    }
  });

  for (const path of DATE_PATHS) {
    test(`21. fechas reales en ${path}: ningún dato se rotula «${FORBIDDEN_CLOSE}» (precisión 2)`, async () => {
      const html = await html200(path);
      const dates = dateLabels(html);
      assert.ok(dates.length >= 8, `solo ${String(dates.length)} data-fecha en la página`);
      const wrong = dates.filter((d) => d.includes(FORBIDDEN_CLOSE));
      assert.deepEqual(wrong, [], "data-fecha que rotula como cierre una cotización del día en curso");
      assert.ok(!textOf(html).includes(FORBIDDEN_CLOSE), `la página dice «${FORBIDDEN_CLOSE}»`);
    });
  }

  test("22. dólar: las cuatro series con el cierre del 19/10, brecha en las no oficiales y sin 0,00", async () => {
    const section = panel(await html200("/"), "dolar");
    for (const id of FX_SERIES) {
      const rows = findAll(section, "data-serie", id);
      assert.ok(rows.length > 0, `falta la serie ${id}`);
      const first = rows[0] ?? "";
      assert.ok(
        dateLabels(first).some((d) => d.includes(LAST_CLOSE)),
        `${id}: sin data-fecha «${LAST_CLOSE}» (fechas: ${dateLabels(first).join(" | ")})`,
      );
      if (id !== "fx_official") {
        assert.ok(
          rows.some((r) => textOf(r).includes("Brecha")),
          `${id}: no muestra la brecha («${textOf(first)}»)`,
        );
      }
      for (const r of rows) assert.ok(!ZERO_VALUE.test(textOf(r)), `${id}: muestra 0,00 como valor: «${textOf(r)}»`);
    }
    const table = findOne(section, "data-table", "dolar", "table");
    const body = outerHtml(table, openTags(table, "tbody")[0] ?? assert.fail("tabla de dólares sin <tbody>"));
    assert.ok(openTags(body, "tr").length >= FX_SERIES.length, "la tabla de dólares no tiene una fila por serie");
    assert.ok(!textOf(section).includes("Sin datos"), "el panel dice «Sin datos» con todos los cierres disponibles");
  });

  test("23. riesgo país: en pb, con hace 1 año, mínimo y máximo fechados", async () => {
    const section = panel(await html200("/"), "riesgo-pais");
    const text = textOf(section);
    for (const label of ["pb", "Hace 1 año", "Mínimo 1 año", "Máximo 1 año"]) {
      assert.ok(text.includes(label), `falta «${label}» en «${text}»`);
    }
    const dates = dateLabels(section);
    assert.ok(
      dates.some((d) => d.includes(LAST_CLOSE)),
      `sin «${LAST_CLOSE}» (fechas: ${dates.join(" | ")})`,
    );
    assert.ok(
      dates.filter((d) => /\d{2}\/\d{2}\/\d{4}/.test(d)).length >= 4,
      `se esperaban al menos 4 fechas (último, hace 1 año, mínimo y máximo): ${dates.join(" | ")}`,
    );
    assert.ok(!ZERO_VALUE.test(text), `muestra 0,00 como valor: «${text}»`);
  });

  test("24. sectores: tres sectores ponderados por monto operado, con la limitación y el instante", async () => {
    const section = panel(await html200("/"), "sectores");
    for (const id of SECTORS) assert.ok(findAll(section, "data-sector", id).length > 0, `falta el sector ${id}`);
    const text = textOf(section);
    assert.ok(text.includes("ponderada por monto operado"), "falta «ponderada por monto operado»");
    assert.ok(text.includes("3 sectores y 5 instrumentos"), "falta la limitación «3 sectores y 5 instrumentos»");
    assert.ok(
      dateLabels(section).some((d) => d.includes("20/10/2026 15:30 (rueda en curso)")),
      `sin «20/10/2026 15:30 (rueda en curso)» (fechas: ${dateLabels(section).join(" | ")})`,
    );
    findOne(section, "data-table", "sectores", "table");
  });

  for (const [path, currency] of [
    ["/", null],
    ["/?moneda=usd", "usd"],
  ] as const) {
    test(`25. ADR en ${path}: tres filas del mismo instante, enlace a la local y sin recomendaciones`, async () => {
      const section = panel(await html200(path), "adr");
      const table = findOne(section, "data-table", "adr", "table");
      const rows = openTags(table, "tr").filter((t) => t.attrs.has("data-adr"));
      assert.deepEqual(
        rows.map((t) => t.attrs.get("data-adr")),
        Object.keys(ADRS),
        "filas de la tabla de ADR",
      );
      for (const [adr, local] of Object.entries(ADRS)) {
        const row = findOne(table, "data-adr", adr, "tr");
        // El símbolo por defecto no va en la URL (hrefFor la deja canónica): "/" ya es DEMOALFA.
        const symbolOf = (t: Tag): string => queryOf(hrefOf(t)).get("simbolo") ?? DEFAULT_SYMBOL;
        const link = openTags(row, "a").find((t) => t.attrs.get("href")?.startsWith("/") && symbolOf(t) === local);
        assert.ok(link, `${adr}: sin enlace a ${local}`);
        const raw = link.attrs.get("href") ?? "";
        if (local !== DEFAULT_SYMBOL) {
          assert.ok(raw.startsWith(`/?simbolo=${local}`), `${adr}: el enlace es ${raw}`);
        }
        if (currency === "usd") {
          assert.equal(queryOf(hrefOf(link)).get("moneda"), "usd", `${adr}: el enlace pierde moneda=usd (${raw})`);
          if (local !== DEFAULT_SYMBOL) {
            assert.ok(raw.includes("&amp;moneda=usd"), `${adr}: «&» sin escapar en el enlace (${raw})`);
          }
        } else {
          assert.equal(queryOf(hrefOf(link)).get("moneda"), null, `${adr}: el enlace agrega moneda (${raw})`);
        }
        const rowText = textOf(row);
        assert.ok(
          ADR_READINGS.some((r) => rowText.includes(r)),
          `${adr}: sin una lectura permitida en «${rowText}»`,
        );
        assert.ok(!rowText.includes("Sin datos"), `${adr}: «Sin datos» con las dos cotizaciones disponibles`);
      }
      const text = textOf(section);
      for (const phrase of ["CCL implícito", "mismo instante", "±0,3 %"]) {
        assert.ok(text.includes(phrase), `falta «${phrase}»`);
      }
      assert.ok(
        dateLabels(section).some((d) => d.includes("20/10/2026 15:30")),
        `sin «20/10/2026 15:30» (fechas: ${dateLabels(section).join(" | ")})`,
      );
      assert.doesNotMatch(text, RECOMMENDATION, "el panel de ADR usa palabras de recomendación");
    });
  }

  test("26. moneda: «Pesos» activo por defecto; con ?moneda=usd, USD CCL y la nota de conversión", async () => {
    const selector = (html: string): { active: (string | undefined)[]; hrefs: Map<string, string> } => {
      const nav = findOne(html, "data-control", "moneda", "nav");
      const anchors = openTags(nav, "a").filter((t) => t.attrs.has("data-moneda"));
      assert.deepEqual(
        anchors.map((t) => t.attrs.get("data-moneda")),
        ["ars", "usd"],
        "enlaces del selector de moneda",
      );
      return {
        active: anchors.filter((t) => hasAttr(t, "aria-current", "true")).map((t) => t.attrs.get("data-moneda")),
        hrefs: new Map(anchors.map((t) => [t.attrs.get("data-moneda") ?? "", hrefOf(t)])),
      };
    };

    const ars = await html200("/");
    const arsSelector = selector(ars);
    assert.deepEqual(arsSelector.active, ["ars"]);
    assert.equal(
      queryOf(arsSelector.hrefs.get("usd") ?? "").get("moneda"),
      "usd",
      "el enlace a USD no pide moneda=usd",
    );
    assert.equal(findAll(ars, "data-conversion").length, 0, "en pesos no hay nota de conversión");

    const usd = await html200("/?moneda=usd");
    const usdSelector = selector(usd);
    assert.deepEqual(usdSelector.active, ["usd"]);
    assert.notEqual(queryOf(usdSelector.hrefs.get("ars") ?? "").get("moneda"), "usd", "el enlace a pesos sigue en usd");
    assert.ok(textOf(panel(usd, "grafico")).includes("USD CCL"), "el gráfico no dice «USD CCL»");
    const note = textOf(findOne(usd, "data-conversion", undefined, "p"));
    for (const phrase of ["cierre anterior", LAST_CLOSE, "El volumen no se convierte"]) {
      assert.ok(note.includes(phrase), `la nota de conversión no dice «${phrase}»: «${note}»`);
    }
    assert.ok(!note.includes(FORBIDDEN_CLOSE), `la nota usa un CCL posterior: «${note}»`);
  });

  test("27. moneda: un instrumento que no cotiza en ARS deshabilita el selector y no convierte", async () => {
    const html = await html200("/?simbolo=DEMOETA36D&moneda=usd");
    const disabled = findOne(html, "data-control", "moneda", "span");
    assert.ok(
      openTags(disabled).some((t) => hasAttr(t, "data-control", "moneda") && hasAttr(t, "aria-disabled", "true")),
      'falta aria-disabled="true" en el selector',
    );
    assert.ok(textOf(disabled).includes("no se convierte"), `el selector no explica el motivo: «${textOf(disabled)}»`);
    assert.equal(findAll(html, "data-conversion").length, 0, "hay nota de conversión en un instrumento sin conversión");
  });

  test("28. moneda inválida: aviso que menciona la moneda", async () => {
    const notices = textOf(findOne(await html200("/?moneda=xx"), "data-notices"));
    assert.match(notices, /moneda/i, `el aviso no menciona la moneda: «${notices}»`);
  });

  test("29. con ?moneda=usd, los enlaces de rango, tipo y panel conservan moneda=usd", async () => {
    const html = await html200("/?moneda=usd");
    const groups: [string, Tag[]][] = [
      ["Rango", openTags(findOne(html, "aria-label", "Rango", "nav"), "a")],
      ["Tipo de gráfico", openTags(findOne(html, "aria-label", "Tipo de gráfico", "nav"), "a")],
      ["Instrumentos", openTags(panel(html, "instrumentos"), "a").filter((t) => t.attrs.has("data-symbol"))],
    ];
    for (const [label, anchors] of groups) {
      assert.ok(anchors.length > 0, `${label}: sin enlaces`);
      const lost = anchors.map(hrefOf).filter((h) => queryOf(h).get("moneda") !== "usd");
      assert.deepEqual(lost, [], `${label}: enlaces que pierden moneda=usd`);
    }
  });

  for (const path of ["/?moneda=usd&rango=5A", "/?moneda=usd&rango=1D"]) {
    test(`30. ${path}: responde 200 con la nota de conversión`, async () => {
      const html = await html200(path);
      const note = textOf(findOne(html, "data-conversion", undefined, "p"));
      assert.ok(note.includes("El volumen no se convierte"), `nota: «${note}»`);
      assert.ok(textOf(panel(html, "grafico")).includes("USD CCL"), "el gráfico no dice «USD CCL»");
    });
  }

  test("31. determinismo: dos GET /?moneda=usd dan el mismo HTML salvo nonces e ids de React", async () => {
    await assertDeterministic("/?moneda=usd");
  });

  test("32. página por defecto: sin «Sin datos» (todas las referencias existen con este asOf)", async () => {
    const text = textOf(await html200("/"));
    assert.ok(!text.includes("Sin datos"), "la página por defecto dice «Sin datos»");
  });

  for (const path of ALL_PATHS) {
    test(`33. procedencia de las referencias en ${path}`, async () => {
      const text = textOf(panel(await html200(path), "procedencia"));
      assert.ok(text.includes("Dólares y riesgo país"), "falta «Dólares y riesgo país» en la procedencia");
      assert.ok(text.includes("19/10/2026"), "falta la fecha del último cierre publicado (19/10/2026)");
    });
  }

  test("34. lectura en USD CCL: precios con 4 cifras significativas, no redondeados a 2 decimales (TAREA-08)", async () => {
    const insights = panel(await html200("/?moneda=usd"), "lectura");
    const card = textOf(findOne(insights, "data-insight", "retorno1a", "article"));
    assert.ok(card.includes("pasó de 0,1016 USD CCL a 0,1236 USD CCL"), `retorno a 1 año: «${card}»`);
    assert.ok(!/0,1[02] USD CCL/.test(textOf(insights)), "un precio en USD CCL quedó redondeado a 2 decimales");
    const ars = textOf(findOne(panel(await html200("/"), "lectura"), "data-insight", "retorno1a", "article"));
    assert.ok(ars.includes("pasó de 121,21 ARS a 155,43 ARS"), `retorno a 1 año en pesos: «${ars}»`);
  });

  // ---------- TAREA-09: rótulos ----------

  for (const path of ALL_PATHS) {
    test(`35. función DEMO sin fuente real: informal, riesgo país, cinta y procedencia en ${path}`, async () => {
      const html = await html200(path);
      const badges = (fragment: string): string[] => findAll(fragment, "data-rotulo", "funcion-demo").map(textOf);
      // Panel de dólares: solo la fila del informal.
      const fx = panel(html, "dolar");
      for (const id of FX_SERIES) {
        const row = findOne(fx, "data-serie", id, "li");
        assert.deepEqual(badges(row), id === "fx_informal" ? [DEMO_FUNCTION] : [], `dólares, fila ${id}`);
      }
      assert.deepEqual(badges(fx), [DEMO_FUNCTION], "dólares: el rótulo aparece fuera de la fila del informal");
      // Panel de riesgo país.
      assert.deepEqual(badges(panel(html, "riesgo-pais")), [DEMO_FUNCTION], "panel de riesgo país");
      // Cinta: solo el ítem de riesgo país.
      const tape = panel(html, "cinta");
      for (const id of REFERENCE_IDS) {
        const item = findOne(tape, "data-ref", id);
        assert.deepEqual(badges(item), id === "country_risk" ? [DEMO_FUNCTION] : [], `cinta, ítem ${id}`);
      }
      assert.deepEqual(badges(tape), [DEMO_FUNCTION], "cinta: el rótulo aparece fuera del riesgo país");
      // Procedencia: nombra las dos series.
      const provenance = badges(panel(html, "procedencia"));
      assert.deepEqual(provenance, [`Dólar informal y riesgo país. ${DEMO_FUNCTION}.`], "procedencia");
    });
  }

  for (const path of ALL_PATHS) {
    test(`36. aclaración del CCL implícito en el panel de ADR en ${path}`, async () => {
      const html = await html200(path);
      const adr = panel(html, "adr");
      assert.deepEqual(findAll(adr, "data-rotulo", "costos-adr").map(textOf), [ADR_COSTS], "panel de ADR");
      // Va solo en el panel de ADR.
      assert.equal(findAll(html, "data-rotulo", "costos-adr").length, 1, "la aclaración aparece fuera del panel");
      const text = textOf(html);
      assert.ok(!/arbitraj|oportunidad(es)? de (compra|venta)/i.test(text), `${path}: rotula arbitraje u oportunidad`);
    });
  }

  for (const path of ALL_PATHS) {
    test(`37. índice convertido: rótulo en la cinta y, en el gráfico, solo con el índice en USD, en ${path}`, async () => {
      const html = await html200(path);
      const item = findOne(panel(html, "cinta"), "data-ref", "index_usd");
      const symbol = findAll(item, "class", "ticker-symbol").map(textOf);
      assert.deepEqual(symbol, [INDEX_USD], "cinta: rótulo del índice convertido");
      assert.ok(!textOf(html).includes("DEMOINDICE en USD CCL"), "sigue el rótulo anterior «DEMOINDICE en USD CCL»");
      const chart = panel(html, "grafico");
      const chartLabels = findAll(chart, "data-rotulo", "indice-usd").map(textOf);
      if (INDEX_USD_CHART_PATHS.has(path)) {
        assert.deepEqual(chartLabels, [INDEX_USD], "gráfico del índice en USD sin el rótulo");
        assert.ok(textOf(findOne(chart, "class", "chart-currency", "span")).includes("USD CCL"));
      } else {
        assert.deepEqual(chartLabels, [], "el gráfico lleva el rótulo sin el índice en USD");
        assert.ok(!textOf(chart).includes(INDEX_USD), "el texto del rótulo aparece en el gráfico");
      }
    });
  }

  // ---------- TAREA-10: EMA 9/50/200 y MACD (B5) ----------

  /** Rangos diarios y semanales, en pesos y en USD, de una acción y del índice. */
  const INDICATOR_PATHS = [
    "/",
    "/?rango=1M",
    "/?rango=3M",
    "/?rango=5A",
    "/?moneda=usd",
    "/?moneda=usd&rango=1M",
    "/?moneda=usd&rango=5A",
    "/?simbolo=DEMOINDICE&moneda=usd",
    "/?simbolo=DEMOINDICE&rango=5A",
  ];

  for (const path of INDICATOR_PATHS) {
    test(`38. EMA 9/50/200 y MACD calentados en el gráfico, la leyenda y la tabla en ${path}`, async () => {
      const chart = panel(await html200(path), "grafico");
      const unit = path.includes("5A") ? "semanas" : "ruedas";
      for (const k of ["ema9", "ema50", "ema200"]) {
        const line = findOne(chart, "data-serie", k, "path");
        assert.ok((openTags(line)[0]?.attrs.get("d") ?? "").startsWith("M"), `${k} sin trazo`);
      }
      assert.ok(findAll(chart, "data-macd-panel").length === 1, "falta el panel de MACD");
      const legend = textOf(findOne(chart, "data-legend", "ema"));
      assert.equal(legend, `EMA 9 ${unit} EMA 50 ${unit} EMA 200 ${unit}`);
      assert.equal(textOf(findOne(chart, "data-legend", "macd")), "MACD (12, 26, 9) Señal Histograma");
      const control = findOne(chart, "data-control", "medias", "a");
      assert.equal(textOf(control), `Ocultar EMA 9, 50 y 200 ${unit}`);
      const scroller = openTags(findOne(chart, "data-scroll-grafico"))[0];
      assert.equal(scroller?.attrs.get("role"), "region");
      assert.equal(scroller.attrs.get("aria-label"), "Datos del gráfico");
      const table = findOne(chart, "data-chart-table", undefined, "table");
      const head = openTags(table, "th")
        .filter((t) => t.attrs.get("scope") === "col")
        .map((t) => textOf(outerHtml(table, t)));
      assert.deepEqual(head.slice(-6), [
        `EMA 9 ${unit}`,
        `EMA 50 ${unit}`,
        `EMA 200 ${unit}`,
        "MACD",
        "Señal",
        "Histograma",
      ]);
      // Calentados en todo el rango: ninguna celda de indicador sin dato, y ninguna nota de falta de historia.
      const rows = table.split("<tr").slice(2);
      for (const row of rows) {
        const cells = openTags(row, "td").map((t) => textOf(outerHtml(row, t)));
        for (const cell of cells.slice(-6)) assert.ok(cell !== "—" && cell !== "", `celda vacía: «${row}»`);
      }
      assert.equal(findAll(chart, "data-indicadores").length, 0, "nota de falta de historia");
    });
  }

  for (const path of ["/?rango=1D", "/?rango=1S"]) {
    test(`39. ${path}: EMA y MACD no se calculan con barras de 5 minutos y el control lo dice`, async () => {
      const chart = panel(await html200(path), "grafico");
      const range = path.slice(-2);
      const control = findOne(chart, "data-control", "medias", "span");
      assert.equal(openTags(control)[0]?.attrs.get("aria-disabled"), "true");
      assert.equal(textOf(control), `EMA y MACD: no se calculan en ${range}, que usa barras de 5 minutos`);
      assert.equal(findAll(chart, "data-macd-panel").length, 0);
      assert.equal(findAll(chart, "data-legend").length, 0);
      const table = textOf(findOne(chart, "data-chart-table", undefined, "table"));
      assert.ok(!table.includes("EMA") && !table.includes("MACD"), "la tabla tiene columnas de indicadores");
    });
  }

  test("40. medias=0 oculta solo las EMA: el MACD, su leyenda y sus columnas siguen", async () => {
    const chart = panel(await html200("/?medias=0"), "grafico");
    assert.equal(findAll(chart, "data-serie", undefined, "path").length, 0, "quedan trazos de EMA");
    assert.equal(findAll(chart, "data-legend", "ema").length, 0);
    assert.equal(findAll(chart, "data-legend", "macd").length, 1);
    assert.equal(findAll(chart, "data-macd-panel").length, 1);
    assert.equal(textOf(findOne(chart, "data-control", "medias", "a")), "Mostrar EMA 9, 50 y 200 ruedas");
    const head = textOf(findOne(chart, "data-chart-table", undefined, "table"));
    assert.ok(head.includes("Histograma") && !head.includes("EMA"), head.slice(0, 200));
  });

  // ---------- TAREA-11: buscador global (B4) ----------

  test("41. el formulario lleva ir=1, instrucciones sin JavaScript y descripción del campo", async () => {
    const nav = panel(await html200("/"), "instrumentos");
    const form = findOne(nav, "role", "search", "form");
    const hidden = openTags(form, "input").filter((t) => t.attrs.get("type") === "hidden");
    assert.ok(
      hidden.some((t) => t.attrs.get("name") === "ir" && t.attrs.get("value") === "1"),
      "falta ir=1",
    );
    const field = openTags(form, "input").find((t) => t.attrs.get("id") === "buscar");
    assert.equal(field?.attrs.get("aria-describedby"), "buscar-ayuda buscar-estado buscar-atajos");
    const help = textOf(findOne(form, "id", "buscar-ayuda"));
    assert.ok(help.includes("Tab") && help.includes("Enter"), help);
    // Sin búsqueda no hay estado, y las instrucciones de atajos llegan recién con JavaScript.
    assert.equal(textOf(findOne(form, "id", "buscar-estado")), "");
    assert.equal(findAll(nav, "data-atajos").length, 0, "los atajos se prometen antes de hidratar");
    assert.ok(!textOf(nav).includes("Ctrl+K"), "el HTML del servidor promete Ctrl+K");
    // El título del gráfico puede recibir el foco al abrir una ficha.
    const title = openTags(panel(await html200("/"), "grafico"), "h2").find(
      (t) => t.attrs.get("id") === "grafico-titulo",
    );
    assert.equal(title?.attrs.get("tabindex"), "-1");
  });

  test("42. Enter con un único resultado redirige (307) a la ficha, conservando los controles y sin buscar ni ir", async () => {
    const cases: [string, string][] = [
      ["/?buscar=beta&ir=1", "/?simbolo=DEMOBETA#grafico-titulo"],
      ["/?buscar=demoalfa&ir=1&simbolo=DEMOGAMMA", "/#grafico-titulo"],
      [
        "/?buscar=gamma&ir=1&rango=1M&tipo=velas&medias=0&moneda=usd&comparar=ninguna",
        "/?simbolo=DEMOGAMMA&rango=1M&tipo=velas&medias=0&comparar=ninguna&moneda=usd#grafico-titulo",
      ],
      ["/?buscar=epsilon&ir=1&comparar=DEMOBETA", "/?simbolo=DEMOEPSIC&comparar=DEMOBETA#grafico-titulo"],
    ];
    for (const [from, to] of cases) {
      const res = await page(from);
      assert.equal(res.status, 307, `${from}: estado ${String(res.status)}`);
      const u = new URL(res.headers.get("location") ?? "", "http://localhost");
      assert.equal(`${u.pathname}${u.search}${u.hash}`, to, from);
      // Sin bucle: la URL de destino responde 200 y no vuelve a redirigir.
      const target = to.split("#")[0] ?? "/";
      assert.equal((await page(target)).status, 200, target);
    }
  });

  test("43. Enter con varios resultados o ninguno conserva la ficha y dice qué pasó", async () => {
    const many = await html200("/?buscar=demo&ir=1");
    const status = findOne(panel(many, "instrumentos"), "id", "buscar-estado");
    assert.equal(openTags(status)[0]?.attrs.get("role"), "status");
    assert.equal(openTags(status)[0]?.attrs.get("data-search-status"), "multiple");
    assert.equal(textOf(status), "«demo»: 10 especies coinciden. Elegí una de la lista con Tab y Enter.");
    assert.equal(openTags(panel(many, "grafico"))[0]?.attrs.get("data-symbol"), "DEMOALFA");
    const none = await html200("/?buscar=zzz&ir=1");
    const noneStatus = findOne(panel(none, "instrumentos"), "id", "buscar-estado");
    assert.equal(textOf(noneStatus), "«zzz»: ninguna especie coincide; se mantiene DEMOALFA.");
    assert.equal(openTags(panel(none, "grafico"))[0]?.attrs.get("data-symbol"), "DEMOALFA");
  });

  test("44. ir inválido: se ignora con aviso y la búsqueda solo filtra", async () => {
    const html = await html200("/?buscar=beta&ir=2");
    assert.ok(textOf(findOne(html, "data-notices")).includes("«2» de ir no es válido"));
    assert.equal(openTags(panel(html, "grafico"))[0]?.attrs.get("data-symbol"), "DEMOALFA");
  });

  // ---------- TAREA-12: radar de señales (B6) ----------

  /** Vocabulario que el radar no usa (TAREA-12): ni recomendaciones ni promesas. */
  const RADAR_FORBIDDEN =
    /\b(comprar|vender|compr[áa]|vend[ée]|oportunidad(es)?|win ?rate|objetivos?|rentabilidad esperada)\b|R:R/i;
  const SIGNAL_LABEL =
    "Señal descriptiva sobre datos sintéticos. No es una recomendación de inversión. Sin tasa de acierto: no hay histórico validado.";

  const firstSignalId = async (): Promise<string> => {
    const radar = panel(await html200("/"), "radar");
    const row = openTags(radar, "tr").find((t) => t.attrs.has("data-senal"));
    const id = row?.attrs.get("data-senal") ?? "";
    assert.match(id, /^sig-[0-9a-f]{8}$/);
    return id;
  };

  test("45. el radar: lista cronológica con enlaces al detalle, motivos de no evaluación y sin vocabulario de operación", async () => {
    const radar = panel(await html200("/"), "radar");
    const title = openTags(radar, "h2").find((t) => t.attrs.get("id") === "radar-titulo");
    assert.equal(title?.attrs.get("tabindex"), "-1");
    assert.ok(textOf(radar).includes("Datos sintéticos DEMO"), "el panel no dice que es sintético");
    const table = findOne(radar, "data-table", "radar", "table");
    assert.equal(openTags(table, "caption").length, 1);
    const rows = openTags(table, "tr").filter((t) => t.attrs.has("data-senal"));
    assert.equal(rows.length, 5);
    for (const l of links(table)) {
      const href = hrefOf(l.tag);
      assert.match(href, /^\/\?senal=sig-[0-9a-f]{8}#senal-titulo$/, href);
      assert.ok((l.tag.attrs.get("aria-label") ?? "").startsWith("Ver detalle: "), "enlace sin nombre accesible");
    }
    const skipped = textOf(findOne(radar, "data-radar-no-evaluadas"));
    assert.ok(
      skipped.includes("DEMOINDICE · Volumen anormal: el volumen promedio de las 20 barras anteriores es 0"),
      skipped,
    );
    assert.ok(!RADAR_FORBIDDEN.test(textOf(radar)), `vocabulario: «${RADAR_FORBIDDEN.exec(textOf(radar))?.[0] ?? ""}»`);
    // Sin detalle abierto no hay rótulo de detalle.
    assert.equal(findAll(radar, "data-senal-detalle").length, 0);
  });

  test("46. detalle de una señal: regla, versión, parámetros, barras usadas, hora UTC y local, limitaciones y rótulo", async () => {
    const id = await firstSignalId();
    const html = await html200(`/?senal=${id}`);
    const radar = panel(html, "radar");
    const detail = findOne(radar, "data-senal-detalle", id);
    const title = openTags(detail, "h3").find((t) => t.attrs.get("id") === "senal-titulo");
    assert.equal(title?.attrs.get("tabindex"), "-1");
    assert.equal(textOf(findOne(detail, "data-rotulo", "senal")), SIGNAL_LABEL);
    const field = (name: string) => textOf(findOne(detail, "data-campo", name));
    assert.equal(field("regla"), "gap v1.0.0");
    assert.ok(field("parametros").startsWith("threshold = 0.02 · validitySessions = 5 · hash "), field("parametros"));
    assert.equal(field("deteccion"), "19/10/2026 20:00 UTC · 19/10/2026 17:00 (Buenos Aires)");
    assert.equal(field("vencimiento"), "26/10/2026 20:00 UTC · 26/10/2026 17:00 (Buenos Aires)");
    assert.equal(field("estado"), "Vigente");
    assert.ok(field("condiciones").includes("2 %"));
    assert.ok(field("limitaciones").includes("no hay tasa de acierto"));
    const bars = findOne(detail, "data-table", "barras-senal", "table");
    assert.equal(openTags(bars, "tr").length, 3, "encabezado y 2 barras");
    const close = links(detail).find((l) => l.text === "Cerrar detalle");
    assert.equal(close ? hrefOf(close.tag) : "", "/#radar-titulo");
    // La fila abierta queda marcada.
    const current = links(findOne(radar, "data-table", "radar", "table")).find(
      (l) => l.tag.attrs.get("aria-current") === "true",
    );
    assert.ok(current && hrefOf(current.tag).includes(id));
    assert.ok(!RADAR_FORBIDDEN.test(textOf(detail)), "vocabulario en el detalle");
    assert.ok(!textOf(detail).includes("Escenario"), "el detalle muestra un escenario");
  });

  test("47. ?senal conserva el resto del estado; desconocido o vacío avisa y deja la lista", async () => {
    const id = await firstSignalId();
    const detail = findOne(
      panel(await html200(`/?senal=${id}&rango=1M&moneda=usd`), "radar"),
      "data-senal-detalle",
      id,
    );
    const close = links(detail).find((l) => l.text === "Cerrar detalle");
    assert.equal(close ? hrefOf(close.tag) : "", "/?rango=1M&moneda=usd#radar-titulo");
    for (const [path, message] of [
      ["/?senal=sig-00000000", "no está en el radar"],
      ["/?senal=", "«senal» está vacío"],
    ] as const) {
      const html = await html200(path);
      assert.ok(textOf(findOne(html, "data-notices")).includes(message), path);
      assert.equal(findAll(panel(html, "radar"), "data-senal-detalle").length, 0, path);
    }
  });

  // ---------- TAREA-13: B7 parte 1 ----------

  test("48. toda tabla con scroll local es una región con nombre que recibe el foco, y el primer enlace salta al contenido", async () => {
    const id = await firstSignalId();
    for (const path of ["/", `/?senal=${id}`, "/?buscar=demo&ir=1"]) {
      const html = await html200(path);
      const scrollers = openTags(html, "div").filter((t) =>
        (t.attrs.get("class") ?? "").split(" ").includes("table-scroll"),
      );
      assert.ok(scrollers.length >= 7, `${path}: ${String(scrollers.length)} tablas con scroll`);
      for (const t of scrollers) {
        assert.equal(t.attrs.get("role"), "region", `${path}: tabla con scroll sin role=region`);
        assert.ok((t.attrs.get("aria-label") ?? "").length > 0, `${path}: región sin nombre`);
        assert.equal(t.attrs.get("tabindex"), "0", `${path}: región con scroll que no recibe el foco`);
      }
      // La cinta también tiene scroll propio y recibe el foco.
      assert.equal(
        openTags(panel(html, "cinta"))[0]?.attrs.get("tabindex"),
        "0",
        `${path}: la cinta no recibe el foco`,
      );
      const firstLink = openTags(html, "a")[0];
      assert.equal(firstLink?.attrs.get("href"), "#contenido", `${path}: el primer enlace no salta al contenido`);
      assert.ok(openTags(html, "main").some((t) => t.attrs.get("id") === "contenido"));
    }
  });

  // ---------- TAREA-14: diferencias de B0 a B3 ----------

  test("49. franja con DATOS SINTÉTICOS, estado de la rueda, amplitud y plazo junto a la moneda", async () => {
    const html = await html200("/");
    assert.ok(textOf(html).includes("DEMO · DATOS SINTÉTICOS · No es tiempo real"), "falta DATOS SINTÉTICOS textual");
    const rueda = findOne(html, "data-rueda");
    assert.equal(openTags(rueda)[0]?.attrs.get("data-rueda"), "abierta");
    assert.equal(textOf(rueda), "Rueda DEMO abierta (simulada) · de 11:00 a 17:00");
    const nav = panel(html, "instrumentos");
    assert.match(
      textOf(findOne(nav, "data-amplitud")),
      /^Amplitud del día: \d+ suben · \d+ bajan · \d+ sin cambio \(9 especies, sin el índice\)$/,
    );
    const rows = openTags(nav, "a").filter((t) => t.attrs.has("data-symbol"));
    for (const t of rows) {
      const symbol = t.attrs.get("data-symbol") ?? "";
      const key = keys.find((k) => k.symbol === symbol);
      assert.ok(key, symbol);
      const plazo = symbol === "DEMOINDICE" ? "sin plazo" : key.settlement === "OTHER" ? "otro plazo" : key.settlement;
      assert.ok(textOf(outerHtml(nav, t)).includes(` · ${plazo}`), `${symbol}: falta el plazo ${plazo}`);
    }
    assert.equal(textOf(findOne(panel(html, "grafico"), "data-plazo")), "ARS · plazo 24H");
    // Ícono propio: sin el 404 de /favicon.ico.
    assert.ok(
      openTags(html, "link").some((l) => (l.attrs.get("rel") ?? "").includes("icon")),
      "falta el ícono",
    );
  });

  // ---------- TAREA-17: cinta automática ----------

  test("50. cinta: la copia del bucle es decorativa, igual a los ítems y sin foco ni marcas de prueba", async () => {
    for (const path of ["/", "/?simbolo=DEMOBETA"]) {
      const tape = panel(await html200(path), "cinta");
      const lists = openTags(tape, "ul");
      assert.equal(lists.length, 2, `${path}: la cinta no tiene los ítems y su copia`);
      const [items, copy] = lists.map((t) => outerHtml(tape, t));
      assert.ok(items !== undefined && copy !== undefined);
      const copyTag = openTags(copy)[0];
      assert.equal(copyTag?.attrs.get("class"), "ticker-copia", `${path}: la segunda lista no es la copia`);
      assert.equal(copyTag.attrs.get("aria-hidden"), "true", `${path}: la copia no está oculta a los lectores`);
      assert.equal(openTags(items)[0]?.attrs.has("aria-hidden"), false, `${path}: los ítems reales están ocultos`);
      // Mismo contenido visible: así el bucle cierra sin saltos.
      assert.equal(textOf(copy), textOf(items), `${path}: la copia no repite los ítems`);
      for (const attr of ["data-ref", "data-symbol", "data-rotulo", "data-fecha", "data-empty"])
        assert.deepEqual(findAll(copy, attr), [], `${path}: la copia lleva ${attr}`);
      const copyLinks = openTags(copy, "a");
      assert.equal(copyLinks.length, openTags(items, "a").length, `${path}: la copia no tiene los mismos enlaces`);
      for (const a of copyLinks) assert.equal(a.attrs.get("tabindex"), "-1", `${path}: enlace de la copia con foco`);
      for (const a of openTags(items, "a")) assert.ok(!a.attrs.has("tabindex"), `${path}: enlace real sin foco`);
    }
  });

  test("51. cinta: el botón de pausa va primero, con nombre y aria-pressed, y nada usa style en línea", async () => {
    const tape = panel(await html200("/"), "cinta");
    const tags = openTags(tape);
    const button = tags.find((t) => t.name === "button");
    assert.ok(button, "la cinta no tiene el botón de pausa");
    assert.equal(button.attrs.get("type"), "button");
    assert.equal(button.attrs.get("aria-pressed"), "false", "la cinta no empieza en movimiento");
    assert.equal(textOf(outerHtml(tape, button)), "Pausar la cinta", "el botón no tiene nombre accesible");
    const firstLink = tags.find((t) => t.name === "a");
    assert.ok(firstLink && button.start < firstLink.start, "el botón no va antes de los enlaces");
    assert.deepEqual(
      tags.filter((t) => t.attrs.has("style")).map((t) => t.name),
      [],
      "la cinta tiene estilos en línea",
    );
  });
});
