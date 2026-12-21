/** Geometría de gráficos SVG: escalas, marcas de eje y trazados. Funciones puras. */

export interface Point {
  x: number;
  y: number;
}

/** Mínimo y máximo con un margen proporcional. Si son iguales, abre un margen alrededor del valor. */
export function extent(values: readonly number[], padRatio = 0.05): [number, number] {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  for (const v of values) {
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  if (min > max) return [0, 1];
  if (min === max) {
    const pad = min === 0 ? 1 : Math.abs(min) * (padRatio > 0 ? padRatio : 0.05);
    return [min - pad, max + pad];
  }
  const pad = (max - min) * padRatio;
  return [min - pad, max + pad];
}

/** Escala lineal de `domain` a `range`. Con dominio degenerado devuelve el centro del rango. */
export function linearScale(
  domain: readonly [number, number],
  range: readonly [number, number],
): (v: number) => number {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  if (span === 0) {
    const mid = (r0 + r1) / 2;
    return () => mid;
  }
  const k = (r1 - r0) / span;
  return (v: number) => r0 + (v - d0) * k;
}

function niceStep(rough: number): number {
  const exp = Math.floor(Math.log10(rough));
  const base = 10 ** exp;
  const f = rough / base;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * base;
}

/** Valores redondos (1, 2, 2,5 o 5 × 10^n) dentro de [min, max], cerca de `count` marcas. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return [];
  let lo = min;
  let hi = max;
  if (lo > hi) [lo, hi] = [hi, lo];
  if (lo === hi) return [lo];
  const step = niceStep((hi - lo) / Math.max(1, count));
  const decimals = Math.max(0, 1 - Math.floor(Math.log10(step)));
  const out: number[] = [];
  const start = Math.ceil(lo / step - 1e-9);
  const end = Math.floor(hi / step + 1e-9);
  for (let k = start; k <= end; k++) {
    const v = Number((k * step).toFixed(decimals));
    out.push(Object.is(v, -0) ? 0 : v);
  }
  return out;
}

function fmt(v: number): string {
  const r = Math.round(v * 100) / 100;
  return String(Object.is(r, -0) ? 0 : r);
}

/** Trazado "M x y L x y …" con coordenadas redondeadas a 2 decimales. "" si no hay puntos. */
export function linePath(points: readonly Point[]): string {
  return points.map((p, i) => `${i === 0 ? "M" : "L"} ${fmt(p.x)} ${fmt(p.y)}`).join(" ");
}

/**
 * Tramos de una serie cortada: `gapBefore[i]` true abre un tramo nuevo en `i` (TAREA-10: una rueda o semana
 * omitida en USD no se une con una línea). Sin cortes, un solo tramo.
 */
export function segments<T>(points: readonly T[], gapBefore: readonly boolean[]): T[][] {
  const out: T[][] = [];
  points.forEach((p, i) => {
    const current = out[out.length - 1];
    if (current === undefined || gapBefore[i] === true) out.push([p]);
    else current.push(p);
  });
  return out;
}

/** Línea cortada en los tramos de `segments`. */
export function segmentedLinePath(points: readonly Point[], gapBefore: readonly boolean[]): string {
  return segments(points, gapBefore)
    .map((run) => linePath(run))
    .join(" ");
}

/** Área cortada: un área cerrada por tramo, sin unir los extremos de un corte. */
export function segmentedAreaPath(points: readonly Point[], gapBefore: readonly boolean[], baselineY: number): string {
  return segments(points, gapBefore)
    .map((run) => areaPath(run, baselineY))
    .join(" ");
}

/** Trazado de área: la línea más el cierre hasta `baselineY`, terminado en Z. "" si no hay puntos. */
export function areaPath(points: readonly Point[], baselineY: number): string {
  const first = points[0];
  const last = points[points.length - 1];
  if (first === undefined || last === undefined) return "";
  return `${linePath(points)} L ${fmt(last.x)} ${fmt(baselineY)} L ${fmt(first.x)} ${fmt(baselineY)} Z`;
}

/** Bandas horizontales para velas y barras: paso, centro de cada banda y ancho del cuerpo (≈ 70 %, mínimo 1). */
export function bandX(
  count: number,
  width: number,
): { step: number; center: (i: number) => number; bodyWidth: number } {
  const step = count > 0 ? width / count : width;
  return {
    step,
    center: (i: number) => step * (i + 0.5),
    bodyWidth: Math.max(1, step * 0.7),
  };
}

/** Índice del punto más cercano a `x` en una serie de `count` puntos repartidos en `width`. */
export function indexFromX(x: number, width: number, count: number): number {
  if (count <= 1 || !(width > 0) || !Number.isFinite(x)) return 0;
  const i = Math.round((x / width) * (count - 1));
  return Math.min(count - 1, Math.max(0, i));
}
