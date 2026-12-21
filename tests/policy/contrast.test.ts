/**
 * Contraste de los colores que la terminal usa, con el cálculo WCAG 2.x de `src/engines/color.ts`. Texto: 4,5:1
 * (WCAG 1.4.3). Componentes, foco y gráficos: 3:1 (WCAG 1.4.11). Solo el tema oscuro: el claro está en la decisión
 * D2 de Juan.
 *
 * TAREA-13 (B7 parte 1) fijó los pares. TAREA-16 volvió translúcidos los paneles ("vidrio de agua"): desde entonces el
 * fondo de los pares de los paneles no es un token sino el peor caso calculado con los valores del CSS (el vidrio
 * sobre la parte más clara del fondo, con las cáusticas, el brillo y la onda encima, en el orden en que los pinta el
 * CSS). Nada está escrito a mano: si cambia un token, cambia el compuesto. La composición se hace en flotantes, sin
 * redondeos intermedios, y los pares sobre fondos calculados exigen un margen de 0,1 sobre el mínimo (ver MARGIN).
 * Si un par no llega, se sube la opacidad de --vidrio-panel o se bajan las capas; el mínimo no se toca.
 *
 * Además, cada color literal de `globals.css` y de los componentes tiene que estar en el registro de abajo: probado
 * en al menos un par, o justificado como decorativo. Así un color nuevo no entra sin pasar por esta prueba. El
 * registro no garantiza que cada uso de un color ya probado (sobre otro fondo u otra opacidad) esté cubierto: esos
 * usos se agregan a PAIRS cuando aparecen. Las opacidades que llevan información se leen del código.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { contrastRatio, heatColor } from "../../src/engines/color.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const css = readFileSync(join(ROOT, "src/app/globals.css"), "utf8");
const rootBlock = /:root\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
const tokens = new Map(
  [...rootBlock.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1] ?? "", m[2] ?? ""]),
);
/** Hexadecimal de un token o de un literal. */
const hexOf = (name: string): string => {
  if (name.startsWith("#")) return name;
  const value = tokens.get(name);
  assert.ok(value, `falta el token --${name}`);
  return value;
};

// ---------- Colores en flotantes ----------

/** Color sRGB con canales en flotante entre 0 y 1, sin redondear. */
type Rgb = readonly [number, number, number];
const fromHex = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as Rgb;
const toLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toSrgb = (v: number): number => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
const show = (rgb: Rgb): string => `rgb(${rgb.map((v) => (v * 255).toFixed(2)).join(" ")})`;

/** Color `fg` con opacidad `alpha` sobre `bg` (composición normal de CSS), en flotantes. */
const blend = (fg: Rgb, bg: Rgb, alpha: number): Rgb =>
  [0, 1, 2].map((i) => alpha * (fg[i] ?? 0) + (1 - alpha) * (bg[i] ?? 0)) as unknown as Rgb;

/** Luminancia relativa y razón de contraste WCAG 2.x sobre flotantes: la misma fórmula que `src/engines/color.ts`. */
const luminance = ([r, g, b]: Rgb): number => 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
function ratio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Tokens translúcidos de `:root` con la forma `rgb(R G B / A%)`. */
const glassTokens = new Map(
  [...rootBlock.matchAll(/--([\w-]+):\s*rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)%\)\s*;/g)].map((m) => [
    m[1] ?? "",
    { color: [m[2], m[3], m[4]].map((v) => Number(v) / 255) as unknown as Rgb, alpha: Number(m[5]) / 100 },
  ]),
);
/** Un token translúcido encima de `bg`. */
function over(name: string, bg: Rgb): Rgb {
  const value = glassTokens.get(name);
  assert.ok(value, `falta el token translúcido --${name}: rgb(R G B / A%)`);
  return blend(value.color, bg, value.alpha);
}

// ---------- Peor caso del fondo de los paneles (TAREA-16) ----------

const saturation = Number(/--vidrio-saturacion:\s*([\d.]+)\s*;/.exec(rootBlock)?.[1]);

/** Matriz saturate(s) de Filter Effects 1. Devuelve los canales sin recortar. */
const saturate = ([r, g, b]: Rgb, s: number): Rgb => [
  (0.213 + 0.787 * s) * r + (0.715 - 0.715 * s) * g + (0.072 - 0.072 * s) * b,
  (0.213 - 0.213 * s) * r + (0.715 + 0.285 * s) * g + (0.072 - 0.072 * s) * b,
  (0.213 - 0.213 * s) * r + (0.715 - 0.715 * s) * g + (0.072 + 0.928 * s) * b,
];

/**
 * Candidatos del fondo que ve el vidrio: cada vértice {arriba, abajo} × {sin, con columna} × {sin, con palabra},
 * saturado en sRGB y en luz lineal (los navegadores difieren). `overflow` junta los canales que pasaron de 1 antes
 * de recortar: si hubiera alguno, el argumento del vértice dejaría de valer.
 */
function backdropCandidates(): { candidates: { rgb: Rgb; label: string }[]; overflow: string[] } {
  const candidates: { rgb: Rgb; label: string }[] = [];
  const overflow: string[] = [];
  for (const base of ["fondo-arriba", "fondo-abajo"]) {
    for (const column of [false, true]) {
      for (const word of [false, true]) {
        let color = fromHex(hexOf(base));
        if (column) color = over("vidrio-columna", color);
        if (word) color = over("vidrio-palabra", color);
        const vertex = `${base}${column ? " + columna" : ""}${word ? " + palabra" : ""}`;
        const srgb = saturate(color, saturation);
        const linear = saturate(color.map(toLinear) as unknown as Rgb, saturation);
        for (const [space, rgb] of [
          ["sRGB", srgb],
          ["lineal", linear],
        ] as const) {
          if (rgb.some((v) => v > 1)) overflow.push(`${vertex} (${space}): ${rgb.map((v) => v.toFixed(4)).join(" ")}`);
        }
        candidates.push({ rgb: srgb.map((v) => Math.max(0, v)) as unknown as Rgb, label: `${vertex}, sRGB` });
        candidates.push({
          rgb: linear.map((v) => toSrgb(Math.max(0, v))) as unknown as Rgb,
          label: `${vertex}, luz lineal`,
        });
      }
    }
  }
  return { candidates, overflow };
}

const { candidates: BACKDROP, overflow: OVERFLOW } = backdropCandidates();

/**
 * Fondo más claro que puede quedar detrás del vidrio. El desenfoque promedia píxeles del fondo (una combinación
 * convexa de los vértices), saturate es lineal y la luminancia relativa es convexa y creciente en cada canal, así que
 * el máximo está en un vértice. Todo el texto y los trazos son más claros que el vidrio: el peor caso es el fondo más
 * claro.
 */
const RAW = BACKDROP.reduce((a, b) => (luminance(b.rgb) > luminance(a.rgb) ? b : a)).rgb;

/**
 * Capas del panel de abajo hacia arriba, como las pinta `globals.css`: el fondo del panel; después `.panel::before`,
 * cuyo `background` lista primero el brillo radial (`--vidrio-luz`, la capa de arriba) y después las cáusticas
 * (`--vidrio-caustica`, la de abajo); y encima `.panel::after`, la onda (`--vidrio-onda`), porque los dos tienen el
 * mismo z-index y ::after va después en el orden del documento. Una prueba de abajo confirma ese orden en el CSS.
 * Las tres a la vez son el peor caso del hover.
 */
const LAYERS = ["vidrio-caustica", "vidrio-luz", "vidrio-onda"] as const;
const PANEL = LAYERS.reduce((bg, layer) => over(layer, bg), over("vidrio-panel", RAW));

const warn = fromHex(hexOf("warn"));
/** Fondo de los avisos: el tinte de `.notices` (opacidad leída del CSS) sobre el vidrio. */
const noticeTint = /\.notices\s*\{[^}]*background:[^;]*rgb\(255 210 122 \/ (\d+)%\)/.exec(css)?.[1];
const NOTICE = blend(warn, PANEL, Number(noticeTint ?? 0) / 100);
/** Fondo de la etiqueta DEMO del encabezado: su tinte (opacidad leída del CSS) sobre el vidrio. */
const demoTint = /\.demo-tag\s*\{[^}]*background:\s*rgb\(255 210 122 \/ (\d+)%\)/.exec(css)?.[1];
const DEMO_TAG = blend(warn, PANEL, Number(demoTint ?? 0) / 100);

/** Fondos calculados, por nombre. */
const COMPUTED = new Map<string, Rgb>([
  ["vidrio", PANEL],
  ["fondo sin vidrio", RAW],
  ["aviso", NOTICE],
  ["etiqueta DEMO", DEMO_TAG],
]);
const color = (name: string): Rgb => COMPUTED.get(name) ?? fromHex(hexOf(name));

/**
 * Margen sobre el mínimo para los fondos calculados (4,6:1 en texto y 3,1:1 en el resto). El cálculo es exacto en
 * flotantes, pero el navegador compone cada capa en 8 bits, con redondeos que pueden aclarar el resultado, y los
 * motores difieren en el espacio de color del filtro, el desenfoque y el tramado de los degradados. Los fondos
 * opacos no se componen: ahí vale el mínimo exacto.
 */
const MARGIN = 0.1;
const required = (bg: string, min: number): number => (COMPUTED.has(bg) ? min + MARGIN : min);

test("el cálculo en flotantes coincide con contrastRatio de src/engines/color.ts para colores hex", () => {
  const hexes = [...tokens.values(), "#2a3a55", "#c9a7ff", "#8b95a8", "#000000", "#ffffff"];
  for (const a of hexes)
    for (const b of hexes) {
      const ours = ratio(fromHex(a), fromHex(b));
      assert.ok(Math.abs(ours - contrastRatio(a, b)) < 1e-9, `${a} / ${b}: ${String(ours)}`);
    }
});

test("el fondo detrás del vidrio se calcula con los tokens del CSS y ningún canal satura de más", () => {
  assert.ok(Number.isFinite(saturation) && saturation >= 1, `--vidrio-saturacion inválida: ${String(saturation)}`);
  assert.equal(BACKDROP.length, 16, "faltan vértices del fondo");
  assert.deepEqual(OVERFLOW, [], `canales mayores que 1 antes de recortar:\n${OVERFLOW.join("\n")}`);
  assert.ok(noticeTint, "el CSS no tiene el tinte rgb(255 210 122 / N%) de .notices");
  assert.ok(demoTint, "el CSS no tiene el tinte rgb(255 210 122 / N%) de .demo-tag");
});

/** [primer plano, fondo, mínimo, dónde se usa]. Un nombre con # es un color literal; ver COMPUTED. */
const PAIRS: readonly [string, string, number, string][] = [
  // Texto (4,5:1).
  ["text", "bg", 4.5, "texto general"],
  ["text", "fondo sin vidrio", 4.5, "título de la página"],
  ["text", "vidrio", 4.5, "texto de los paneles"],
  ["text", "surface", 4.5, "caja de error (opaca)"],
  ["text", "surface-2", 4.5, "texto sobre superficie 2"],
  ["text", "selected", 4.5, "fila seleccionada de la lista"],
  ["text", "#2a3a55", 4.5, "etiqueta (.tag)"],
  ["text", "aviso", 4.5, "texto de los avisos"],
  ["muted", "bg", 4.5, "texto secundario"],
  ["muted", "vidrio", 4.5, "notas de los paneles"],
  ["muted", "surface", 4.5, "notas de la caja de error (opaca)"],
  ["muted", "surface-2", 4.5, "notas sobre superficie 2"],
  ["muted", "selected", 4.5, "nombre en la fila seleccionada"],
  ["accent-400", "bg", 4.5, "enlaces"],
  ["accent-400", "vidrio", 4.5, "enlaces en los paneles"],
  ["accent-400", "aviso", 4.5, "enlace «Quitar parámetros» del aviso"],
  ["accent-400", "selected", 4.5, "enlaces en la fila seleccionada"],
  ["accent-300", "selected", 4.5, "control segmentado seleccionado"],
  ["up", "vidrio", 4.5, "variación positiva"],
  ["down", "vidrio", 4.5, "variación negativa"],
  ["warn", "vidrio", 4.5, "rótulos de función DEMO y del índice convertido"],
  ["warn", "etiqueta DEMO", 4.5, "etiqueta DEMO del encabezado"],
  ["#0b1628", "accent-400", 4.5, "último precio en la etiqueta del eje"],
  ["#0b1628", "focus", 4.5, "enlace para saltar al contenido con foco"],
  // Foco y estados de componentes (3:1).
  ["focus", "bg", 3, "contorno de foco sobre el fondo"],
  ["focus", "fondo sin vidrio", 3, "contorno de foco fuera de los paneles"],
  ["focus", "vidrio", 3, "contorno de foco en los paneles"],
  ["focus", "selected", 3, "foco sobre la fila seleccionada"],
  ["muted", "bg", 3, "borde del campo de búsqueda"],
  ["accent-500", "vidrio", 3, "borde de la fila y del control seleccionados"],
  ["celeste", "vidrio", 3, "borde del chip seleccionado del comparador"],
  // Gráficos (3:1).
  ["accent-500", "vidrio", 3, "línea de precio del gráfico"],
  ["accent-400", "vidrio", 3, "línea del MACD y del riesgo país"],
  ["accent-200", "vidrio", 3, "EMA 9"],
  ["#c9a7ff", "vidrio", 3, "EMA 50"],
  ["warn", "vidrio", 3, "EMA 200 y señal del MACD"],
  ["#b4d3ff", "vidrio", 3, "cursor del gráfico"],
  ["#8b95a8", "vidrio", 3, "serie del comparador"],
  ["celeste", "vidrio", 3, "serie del comparador"],
  ["cian", "vidrio", 3, "serie del comparador"],
  ["muted", "vidrio", 3, "barras y minigráficos sin variación"],
];

for (const [fg, bg, min, use] of PAIRS) {
  const need = required(bg, min);
  test(`contraste ${fg} sobre ${bg} ≥ ${String(need)}:1 (${use})`, () => {
    const r = ratio(color(fg), color(bg));
    assert.ok(r >= need, `${fg} sobre ${bg} (${show(color(bg))}): ${r.toFixed(3)}:1, se exige ${String(need)}:1`);
  });
}

test("transparencias con información: volumen, histograma, línea de base y chip (≥ 3,1:1 o 4,6:1 el texto)", () => {
  const panel = PANEL;
  const bar = /const BAR_OPACITY = ([\d.]+);/.exec(
    readFileSync(join(ROOT, "src/features/terminal/components/MainChart.tsx"), "utf8"),
  )?.[1];
  assert.ok(bar, "MainChart no declara BAR_OPACITY");
  const failures: string[] = [];
  for (const name of ["up", "down"]) {
    const r = ratio(blend(color(name), panel, Number(bar)), panel);
    if (r < 3 + MARGIN) failures.push(`barras ${name} con opacidad ${bar}: ${r.toFixed(3)}:1`);
  }
  // Línea de base 100 del comparador: la opacidad se lee del componente.
  const comparator = readFileSync(join(ROOT, "src/features/terminal/components/Comparator.tsx"), "utf8");
  const base = /stroke="#e9e9ed"\s*strokeOpacity=\{([\d.]+)\}/.exec(comparator)?.[1];
  assert.ok(base, "Comparator no tiene la línea de base #e9e9ed con strokeOpacity");
  const baseRatio = ratio(blend(fromHex("#e9e9ed"), panel, Number(base)), panel);
  if (baseRatio < 3 + MARGIN) failures.push(`línea de base al ${base}: ${baseRatio.toFixed(3)}:1`);
  // Texto cian sobre el fondo del chip seleccionado: la opacidad se lee del CSS.
  const chip = /\.chip\[aria-current="true"\]\s*\{[^}]*background:\s*rgb\(60 200 230 \/ (\d+)%\)/.exec(css)?.[1];
  assert.ok(chip, "el CSS no tiene el fondo del chip seleccionado");
  const chipRatio = ratio(color("cian"), blend(color("celeste"), panel, Number(chip) / 100));
  if (chipRatio < 4.5 + MARGIN) failures.push(`chip al ${chip} %: ${chipRatio.toFixed(3)}:1`);
  assert.deepEqual(failures, [], `transparencias debajo del mínimo con margen:\n${failures.join("\n")}`);
});

test("foco y selección del mapa de calor: ≥ 3:1 contra todos los rellenos posibles", () => {
  for (let pct = -6; pct <= 6; pct += 0.25) {
    const { fill } = heatColor(pct);
    assert.ok(contrastRatio(hexOf("focus"), fill) >= 3, `foco sobre ${fill} (${String(pct)} %)`);
    assert.ok(contrastRatio(hexOf("accent-100"), fill) >= 3, `selección sobre ${fill} (${String(pct)} %)`);
  }
});

test("el campo de búsqueda tiene un borde con contraste de 3:1 (WCAG 1.4.11)", () => {
  const rule = /\.search-row input\s*\{([^}]*)\}/.exec(css)?.[1] ?? "";
  assert.match(rule, /border:\s*1px solid var\(--muted\)/, "el borde del campo no usa --muted");
});

// ---------- Estructura del vidrio (TAREA-16) ----------

/** Reglas del CSS sin comentarios: [lista de selectores, cuerpo]. Las reglas dentro de @media también aparecen. */
const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(
  (m) => [(m[1] ?? "").split(",").map((s) => s.trim()), m[2] ?? ""] as const,
);
const ruleFor = (selector: string): string =>
  rules
    .filter(([selectors]) => selectors.length === 1 && selectors[0] === selector)
    .map(([, body]) => body)
    .join("\n");

test("el vidrio cubre los paneles y las franjas con texto, con el fondo que mide esta prueba", () => {
  const wanted = [".panel", ".topbar", ".ticker", ".notices", ".site-footer p"];
  const rule = rules.find(
    ([selectors, body]) =>
      wanted.every((s) => selectors.includes(s)) && /background:\s*var\(--vidrio-panel\)\s*;/.test(body),
  );
  assert.ok(rule, `ninguna regla con ${wanted.join(", ")} declara background: var(--vidrio-panel)`);
});

test("las capas del panel están en el orden que compone LAYERS", () => {
  // En una lista de fondos de CSS, la primera capa se pinta arriba: el brillo tiene que ir antes que las cáusticas.
  const before = ruleFor(".panel::before");
  const light = before.indexOf("var(--vidrio-luz)");
  const caustic = before.indexOf("var(--vidrio-caustica)");
  assert.ok(light >= 0 && caustic >= 0, ".panel::before no usa --vidrio-luz y --vidrio-caustica");
  assert.ok(light < caustic, "el brillo ya no va encima de las cáusticas: actualizar LAYERS");
  // La onda va sola en ::after, que se pinta encima de ::before.
  const after = ruleFor(".panel::after");
  assert.match(after, /var\(--vidrio-onda\)/, ".panel::after no usa --vidrio-onda");
  assert.doesNotMatch(before, /var\(--vidrio-onda\)/, "la onda pasó a ::before: actualizar LAYERS");
  assert.deepEqual([...LAYERS], ["vidrio-caustica", "vidrio-luz", "vidrio-onda"]);
});

test("las capas ::before y ::after del panel solo usan los colores medidos", () => {
  const allowed = new Set<string>(LAYERS);
  const colorTokens = new Set([...tokens.keys(), ...glassTokens.keys()]);
  const layers = rules.filter(([selectors]) => selectors.some((s) => /^\.panel\b.*::(before|after)$/.test(s)));
  assert.ok(
    layers.some(([s]) => s.includes(".panel::before")) && layers.some(([s]) => s.includes(".panel::after")),
    "faltan las reglas .panel::before y .panel::after",
  );
  const offenders: string[] = [];
  for (const [selectors, body] of layers) {
    const where = selectors.join(", ");
    for (const m of body.matchAll(/var\(--([\w-]+)/g)) {
      const name = m[1] ?? "";
      if (colorTokens.has(name) && !allowed.has(name)) offenders.push(`${where}: var(--${name})`);
    }
    for (const m of body.matchAll(
      /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color)\(|\b(?:white|black|currentcolor)\b/gi,
    ))
      offenders.push(`${where}: ${m[0]}`);
  }
  assert.deepEqual(offenders, [], `colores no medidos en las capas del panel:\n${offenders.join("\n")}`);
});

/**
 * Registro de colores literales. Los que no están en PAIRS son decorativos: no llevan información que no esté
 * también en texto o en otro elemento con contraste.
 */
const DECORATIVE: Readonly<Record<string, string>> = {
  "#122139": "superficie opaca de la caja de error (fondo de los pares)",
  "#142847": "fondo del halo y de la selección",
  "#1a2538": "superficie 2 (fondo de los pares)",
  "#1c3e72": "relleno decorativo de acento",
  "#233552": "bordes: la información la llevan el título y el contenido",
  "#2f73cf": "tono de acento de los fondos",
  "#eef5ff": "selección del mapa de calor (probada contra los rellenos)",
  "rgba(233,233,237,0.10)": "líneas de grilla: los valores están en los ejes y en las tablas",
  "rgba(233,233,237,0.35)": "línea del cero del MACD y eje de los sectores: el valor está rotulado",
  "rgb(233 233 237 / 16%)": "divisores",
  "rgb(47 115 207 / 55%)": "halo decorativo del fondo",
  "rgb(60 200 230 / 50%)": "halo decorativo del fondo",
  "rgb(255 210 122 / 10%)": "fondo de la etiqueta DEMO (probado arriba)",
  "rgb(255 210 122 / 8%)": "tinte de los avisos sobre el vidrio (probado arriba)",
  "rgb(20 40 71 / 60%)": "fondo al pasar el mouse",
  "rgb(60 200 230 / 12%)": "fondo del chip seleccionado (probado arriba)",
};

test("cada color literal del CSS y de los componentes está probado o justificado", () => {
  const tested = new Set(
    PAIRS.flatMap(([fg, bg]) => [fg, bg])
      .filter((name) => !COMPUTED.has(name))
      .map((name) => hexOf(name).toLowerCase()),
  );
  const dir = join(ROOT, "src/features/terminal/components");
  const sources = [
    ["globals.css", css.replace(rootBlock, "")],
    ...readdirSync(dir).map((f) => [f, readFileSync(join(dir, f), "utf8")]),
  ] as const;
  const missing: string[] = [];
  for (const [file, text] of sources) {
    for (const m of text.matchAll(/#[0-9a-fA-F]{6}\b|rgba?\([^)]*\)/g)) {
      const literal = m[0];
      const known = tested.has(literal.toLowerCase()) || literal in DECORATIVE;
      if (!known) missing.push(`${file}: ${literal}`);
    }
  }
  assert.deepEqual(missing, [], `colores sin probar ni justificar:\n${missing.join("\n")}`);
});

test("el registro de colores decorativos no tiene entradas de colores que ya no existen", () => {
  const dir = join(ROOT, "src/features/terminal/components");
  const all = [css, ...readdirSync(dir).map((f) => readFileSync(join(dir, f), "utf8"))].join("\n").toLowerCase();
  const stale = Object.keys(DECORATIVE).filter((literal) => !all.includes(literal.toLowerCase()));
  assert.deepEqual(stale, [], `entradas sin uso en el código:\n${stale.join("\n")}`);
});
