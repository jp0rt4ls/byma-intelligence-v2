/** Colores del mapa de calor y contraste WCAG 2.x. Funciones puras. */

const NEUTRAL = "#1a2538";
const UP = "#23845a";
const DOWN = "#c0394c";
const TEXT_LIGHT = "#ffffff";
const TEXT_DARK = "#0b1628";
/**
 * Intensidad mínima de mezcla para cualquier variación distinta de 0. El neutro es azulado:
 * con una mezcla menor a ~0,2 las bajas chicas quedan con el azul dominante y se ven violetas.
 * Con 0,3 el rojo ya domina y el verde supera al azul.
 */
const MIN_MIX = 0.3;

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (m?.[1] === undefined) throw new Error(`Color hexadecimal inválido: ${hex}`);
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b]
    .map((c) =>
      Math.round(Math.min(255, Math.max(0, c)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function mix(a: string, b: string, t: number): string {
  const ca = parseHex(a);
  const cb = parseHex(b);
  return toHex([ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t]);
}

function channel(c: number): number {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** Luminancia relativa WCAG 2.x. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Razón de contraste WCAG 2.x entre dos colores hexadecimales (1 a 21). */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * Color de un tile según su variación: mezcla en sRGB entre el neutro y verde (subas) o rojo (bajas),
 * con intensidad MIN_MIX + (1 − MIN_MIX) × |var| / `capPct` (tope 1). null o 0 → neutro.
 * El texto es el de mayor contraste WCAG con el relleno.
 */
export function heatColor(changePct: number | null, capPct = 4): { fill: string; text: string } {
  let fill = NEUTRAL;
  if (changePct !== null && Number.isFinite(changePct) && changePct !== 0 && capPct > 0) {
    const ratio = Math.min(1, Math.abs(changePct) / capPct);
    fill = mix(NEUTRAL, changePct > 0 ? UP : DOWN, MIN_MIX + (1 - MIN_MIX) * ratio);
  }
  const text = contrastRatio(fill, TEXT_LIGHT) >= contrastRatio(fill, TEXT_DARK) ? TEXT_LIGHT : TEXT_DARK;
  return { fill, text };
}
