/**
 * Formato de números y fechas en es-AR. Puro: lo usan el servidor, los Client Components, los motores y las pruebas.
 * Es el único lugar con Intl.NumberFormat e Intl.DateTimeFormat (B2: "un solo formateador es-AR"; lo controla
 * tests/policy/formato-policy.test.ts). Las horas se muestran en America/Argentina/Buenos_Aires; nunca se lee el reloj
 * del sistema.
 */

const DASH = "—";
const MINUS = "−";
const TIME_ZONE = "America/Argentina/Buenos_Aires";

const PRICE = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const INTEGER = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const ONE_DECIMAL = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const DATE_LOCAL = new Intl.DateTimeFormat("es-AR", {
  timeZone: TIME_ZONE,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const TIME_LOCAL = new Intl.DateTimeFormat("es-AR", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const TIME_UTC = new Intl.DateTimeFormat("es-AR", {
  timeZone: "UTC",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function isNumber(v: number | null | undefined): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** Reemplaza el guion por el signo menos tipográfico (U+2212). */
function withMinus(text: string): string {
  return text.replace("-", MINUS);
}

const FIXED = new Map<number, Intl.NumberFormat>([[2, PRICE]]);

/** Formato es-AR con `decimals` decimales fijos (se crea una sola vez por cantidad). */
function fixed(decimals: number): Intl.NumberFormat {
  let format = FIXED.get(decimals);
  if (format === undefined) {
    format = new Intl.NumberFormat("es-AR", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
    FIXED.set(decimals, format);
  }
  return format;
}

const RANGES = new Map<string, Intl.NumberFormat>();

/**
 * Entre `min` y `max` decimales, con el signo menos tipográfico: formatNumber(1234.5, 0) → "1.235",
 * formatNumber(0.12, 2, 4) → "0,12". "—" si falta. Para ejes y valores que no son precios ni porcentajes.
 */
export function formatNumber(v: number | null | undefined, min: number, max = min): string {
  if (!isNumber(v)) return DASH;
  if (min === max) return withMinus(fixed(min).format(v));
  const id = `${String(min)}-${String(max)}`;
  let format = RANGES.get(id);
  if (format === undefined) {
    format = new Intl.NumberFormat("es-AR", { minimumFractionDigits: min, maximumFractionDigits: max });
    RANGES.set(id, format);
  }
  return withMinus(format.format(v));
}

/**
 * Porcentaje con signo y un decimal, redondeado como Intl (mitad lejos del cero): "+7,1 %", "−20,6 %" o "0,0 %".
 * Lo usa la lectura descriptiva; formatPct1, el de la brecha, redondea con Math.round.
 */
export function formatSignedPct(v: number): string {
  const abs = ONE_DECIMAL.format(Math.abs(v));
  if (abs === ONE_DECIMAL.format(0)) return `${abs} %`;
  return `${v > 0 ? "+" : MINUS}${abs} %`;
}

/** 2 decimales salvo que se pidan otros: "1.234,50", "0,1243". "—" si falta. */
export function formatPrice(v: number | null | undefined, decimals = 2): string {
  if (!isNumber(v)) return DASH;
  return withMinus(fixed(decimals).format(v));
}

/** Con signo explícito: "+12,34", "−5,00", "0,00" (o con los decimales pedidos). */
export function formatSigned(v: number | null | undefined, decimals = 2): string {
  if (!isNumber(v)) return DASH;
  const factor = 10 ** decimals;
  const rounded = Math.round(v * factor) / factor;
  const format = fixed(decimals);
  if (rounded === 0) return format.format(0);
  const body = format.format(Math.abs(rounded));
  return rounded > 0 ? `+${body}` : `${MINUS}${body}`;
}

/** Porcentaje con signo: "+1,96 %", "−2,45 %". */
export function formatPct(v: number | null | undefined): string {
  if (!isNumber(v)) return DASH;
  return `${formatSigned(v)} %`;
}

/**
 * Volumen o monto: entero completo debajo del millón ("448.910"),
 * millones con un decimal ("1,2 M") y miles de millones ("58,2 mil M").
 */
export function formatVolume(v: number | null | undefined): string {
  if (!isNumber(v)) return DASH;
  const abs = Math.abs(v);
  const sign = v < 0 ? MINUS : "";
  if (abs < 1e6) return sign + INTEGER.format(abs);
  if (abs < 1e9) return `${sign}${ONE_DECIMAL.format(abs / 1e6)} M`;
  return `${sign}${ONE_DECIMAL.format(abs / 1e9)} mil M`;
}

function toDate(iso: string): Date | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "20/10/2026", en Buenos Aires. */
export function formatDateLocal(iso: string): string {
  const d = toDate(iso);
  return d ? DATE_LOCAL.format(d) : DASH;
}

/** "15:30", en Buenos Aires. */
export function formatTimeLocal(iso: string): string {
  const d = toDate(iso);
  return d ? TIME_LOCAL.format(d) : DASH;
}

/** "20/10/2026 15:30", en Buenos Aires. */
export function formatDateTimeLocal(iso: string): string {
  const d = toDate(iso);
  return d ? `${DATE_LOCAL.format(d)} ${TIME_LOCAL.format(d)}` : DASH;
}

/** "2026-10-20": la fecha calendario en Buenos Aires, para consultar el proveedor. null si el instante no es válido. */
export function dateKeyLocal(iso: string): string | null {
  const d = toDate(iso);
  if (!d) return null;
  const part = (type: string) => DATE_LOCAL.formatToParts(d).find((p) => p.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** "18:30 UTC". */
export function formatUtcTime(iso: string): string {
  const d = toDate(iso);
  return d ? `${TIME_UTC.format(d)} UTC` : DASH;
}

/** Puntos básicos, enteros con separador de miles: "1.234". "—" si falta. */
export function formatBps(v: number | null | undefined): string {
  if (!isNumber(v)) return DASH;
  return withMinus(INTEGER.format(Math.round(v)));
}

/** Puntos básicos con signo explícito: "+12", "−5", "0". */
export function formatSignedBps(v: number | null | undefined): string {
  if (!isNumber(v)) return DASH;
  const rounded = Math.round(v);
  if (rounded === 0) return "0";
  const body = INTEGER.format(Math.abs(rounded));
  return rounded > 0 ? `+${body}` : `${MINUS}${body}`;
}

/** Porcentaje con signo y un decimal: "+12,3 %", "−0,4 %". Para la brecha. */
export function formatPct1(v: number | null | undefined): string {
  if (!isNumber(v)) return DASH;
  const rounded = Math.round(v * 10) / 10;
  if (rounded === 0) return `${ONE_DECIMAL.format(0)} %`;
  const body = ONE_DECIMAL.format(Math.abs(rounded));
  return rounded > 0 ? `+${body} %` : `${MINUS}${body} %`;
}

/** Relación de conversión de un ADR: 100 → "100:1" (100 acciones locales por ADR). */
export function formatRatio(n: number | null | undefined): string {
  if (!isNumber(n)) return DASH;
  return `${INTEGER.format(n)}:1`;
}
