/**
 * Cuentas con las series de referencia (TAREA-07): brecha y conversión de pesos a USD CCL.
 *
 * Regla de conversión: cada precio de la rueda D se divide por el CCL del último cierre publicado
 * en o antes de la apertura de D. Es el último CCL disponible cuando se formó ese precio: nunca uno posterior.
 * El volumen conserva su unidad. Si no hay CCL disponible, el punto se omite: no se inventa una conversión.
 */

/** Un cierre publicado: día local, instante de publicación (ISO UTC) y valor. Ordenados por `atUtc`. */
export interface DatedValue {
  dateLocal: string;
  atUtc: string;
  value: number;
}

export interface PricePoint {
  /** Comienzo del punto, ISO UTC. */
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

/** Último punto publicado en o antes de `instantMs`. null si no hay ninguno. `points` ordenados por `atUtc`. */
export function latestAtOrBefore<T extends { atUtc: string }>(points: readonly T[], instantMs: number): T | null {
  let lo = 0;
  let hi = points.length - 1;
  let found: T | null = null;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const p = points[mid];
    if (p === undefined) break;
    if (Date.parse(p.atUtc) <= instantMs) {
      found = p;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/** Brecha contra el oficial, en %: (valor ÷ oficial − 1) × 100. null si falta alguno o no es positivo. */
export function gapPct(value: number | null | undefined, official: number | null | undefined): number | null {
  if (value == null || official == null || !(value > 0) || !(official > 0)) return null;
  return (value / official - 1) * 100;
}

/** Precio en ARS ÷ CCL. null si falta alguno o el CCL no es positivo: nunca 0 ni un valor inventado. */
export function toUsd(price: number | null | undefined, ccl: number | null | undefined): number | null {
  if (price == null || ccl == null || !Number.isFinite(price) || !(ccl > 0)) return null;
  return price / ccl;
}

export interface Conversion<P extends PricePoint> {
  /** Puntos convertidos, en el mismo orden. Sin los que no tenían CCL disponible. */
  points: P[];
  /** CCL usado en cada punto convertido (misma posición que `points`). */
  rates: DatedValue[];
  /** Puntos omitidos por no tener un CCL publicado antes de su rueda. */
  dropped: number;
}

/**
 * Convierte precios en ARS a USD CCL con la regla de arriba. `sessionOpenOf(t)` da la apertura (ms UTC)
 * de la rueda del punto: para una barra intradiaria, diaria o la cotización del día, la de su propia rueda.
 */
export function convertToUsd<P extends PricePoint>(
  points: readonly P[],
  ccl: readonly DatedValue[],
  sessionOpenOf: (t: string) => number,
): Conversion<P> {
  const out: P[] = [];
  const rates: DatedValue[] = [];
  let dropped = 0;
  for (const p of points) {
    const rate = latestAtOrBefore(ccl, sessionOpenOf(p.t));
    if (rate === null || !(rate.value > 0)) {
      dropped += 1;
      continue;
    }
    const r = rate.value;
    out.push({ ...p, o: p.o / r, h: p.h / r, l: p.l / r, c: p.c / r });
    rates.push(rate);
  }
  return { points: out, rates, dropped };
}

/**
 * Agrega puntos consecutivos con la misma clave (por ejemplo, la semana) en uno: apertura del primero,
 * máximo, mínimo, cierre del último y suma del volumen. El `t` de cada grupo es su clave.
 * Se usa después de convertir, para que cada día se convierta con su propio CCL.
 */
export function aggregateBy(points: readonly PricePoint[], keyOf: (t: string) => string): PricePoint[] {
  const out: PricePoint[] = [];
  for (const p of points) {
    const key = keyOf(p.t);
    const current = out[out.length - 1];
    if (current?.t === key) {
      current.h = Math.max(current.h, p.h);
      current.l = Math.min(current.l, p.l);
      current.c = p.c;
      current.v += p.v;
    } else {
      out.push({ t: key, o: p.o, h: p.h, l: p.l, c: p.c, v: p.v });
    }
  }
  return out;
}
