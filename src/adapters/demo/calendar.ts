/**
 * Calendario y tiempo del proveedor DEMO.
 *
 * Días hábiles: de lunes a viernes, sin feriados. El día hábil 0 es el lunes 2000-01-03.
 * Sesión: de 14:00 a 20:00 UTC (11:00 a 17:00 en Buenos Aires).
 * Todas las horas son milisegundos UTC enteros; ninguna sale del reloj del sistema.
 */
import type { Resolution } from "../../domain/contracts.ts";

export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;
export const WEEK_MS = 7 * DAY_MS;

export const EPOCH_ISO = "2000-01-03T00:00:00.000Z";
export const EPOCH_MS = Date.UTC(2000, 0, 3);
export const SESSION_OPEN_OFFSET_MS = 14 * HOUR_MS;
export const SESSION_MS = 6 * HOUR_MS;
export const MINUTES_PER_SESSION = 360;

/** Comienzo (00:00 UTC) del día hábil `n`. */
export function businessDayStartMs(n: number): number {
  const week = Math.floor(n / 5);
  const weekday = n - week * 5;
  return EPOCH_MS + (week * 7 + weekday) * DAY_MS;
}

/** Apertura (14:00 UTC) del día hábil `n`. */
export function sessionOpenMs(n: number): number {
  return businessDayStartMs(n) + SESSION_OPEN_OFFSET_MS;
}

export function isoFromMs(ms: number): string {
  return new Date(ms).toISOString();
}

/** `YYYY-MM-DD` del día hábil `n`. */
export function businessDayLabel(n: number): string {
  return isoFromMs(businessDayStartMs(n)).slice(0, 10);
}

const ISO_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?Z$/;

/** Lee una fecha ISO UTC con `Z` y devuelve sus milisegundos. Lanza `RangeError` si no es válida. */
export function parseIsoUtc(value: unknown, field: string): number {
  if (typeof value !== "string") {
    throw new RangeError(`${field} debe ser una fecha ISO UTC con Z.`);
  }
  const match = ISO_UTC.exec(value);
  if (match === null) {
    throw new RangeError(`${field} no es una fecha ISO UTC con Z: ${value}`);
  }
  const fraction = (match[7] ?? "").padEnd(3, "0");
  const normalized = `${value.slice(0, 19)}.${fraction}Z`;
  const ms = Date.parse(normalized);
  // El ida y vuelta descarta fechas imposibles, como un 30 de febrero o la hora 24.
  if (!Number.isFinite(ms) || isoFromMs(ms) !== normalized) {
    throw new RangeError(`${field} no es una fecha válida: ${value}`);
  }
  return ms;
}

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Lee `YYYY-MM-DD` y devuelve el día de la semana (0 = domingo). Lanza `RangeError` si no es válida. */
export function parseLocalDate(value: unknown): number {
  if (typeof value !== "string" || !LOCAL_DATE.test(value)) {
    throw new RangeError("dateLocal debe tener el formato YYYY-MM-DD.");
  }
  const normalized = `${value}T00:00:00.000Z`;
  const ms = Date.parse(normalized);
  if (!Number.isFinite(ms) || isoFromMs(ms) !== normalized) {
    throw new RangeError(`dateLocal no es una fecha válida: ${value}`);
  }
  return new Date(ms).getUTCDay();
}

// ---------- Barras como posiciones ("slots") numeradas desde DEMO_EPOCH_UTC ----------

export interface SlotSpec {
  /** Barras por día hábil; 0 en la semanal. */
  perDay: number;
  /** Distancia entre comienzos dentro del día (o entre semanas). */
  stepMs: number;
  /** Duración de la barra: termina en `start + durationMs`. */
  durationMs: number;
  weekly: boolean;
}

export const SLOT_SPECS: Record<Resolution, SlotSpec> = {
  "1m": { perDay: MINUTES_PER_SESSION, stepMs: MINUTE_MS, durationMs: MINUTE_MS, weekly: false },
  "5m": { perDay: MINUTES_PER_SESSION / 5, stepMs: 5 * MINUTE_MS, durationMs: 5 * MINUTE_MS, weekly: false },
  "1D": { perDay: 1, stepMs: DAY_MS, durationMs: SESSION_MS, weekly: false },
  "1W": { perDay: 0, stepMs: WEEK_MS, durationMs: 4 * DAY_MS + SESSION_MS, weekly: true },
};

export function slotStartMs(spec: SlotSpec, slot: number): number {
  if (spec.weekly) return EPOCH_MS + SESSION_OPEN_OFFSET_MS + slot * WEEK_MS;
  const day = Math.floor(slot / spec.perDay);
  return sessionOpenMs(day) + (slot - day * spec.perDay) * spec.stepMs;
}

/** Primer slot cuyo comienzo es mayor o igual que `t`. Los slots son crecientes. */
export function firstSlotAtOrAfter(spec: SlotSpec, t: number): number {
  const firstStart = EPOCH_MS + SESSION_OPEN_OFFSET_MS;
  if (t <= firstStart) return 0;
  if (spec.weekly) return Math.ceil((t - firstStart) / WEEK_MS);
  const calendarDay = Math.floor((t - EPOCH_MS) / DAY_MS);
  const week = Math.floor(calendarDay / 7);
  const weekday = calendarDay - week * 7;
  if (weekday >= 5) return (week * 5 + 5) * spec.perDay;
  const day = week * 5 + weekday;
  const offset = t - sessionOpenMs(day);
  if (offset <= 0) return day * spec.perDay;
  const index = Math.ceil(offset / spec.stepMs);
  return index >= spec.perDay ? (day + 1) * spec.perDay : day * spec.perDay + index;
}

/** Cantidad de barras completas (fin ≤ `asOfMs`) desde el comienzo del dataset. */
export function completeSlotCount(spec: SlotSpec, asOfMs: number): number {
  return firstSlotAtOrAfter(spec, asOfMs - spec.durationMs + 1);
}
