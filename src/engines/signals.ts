/**
 * Radar de señales (B6, TAREA-12): reglas versionadas sobre barras diarias completas. Puro: sin reloj, red ni
 * aleatoriedad; la hora de referencia y el calendario llegan como argumentos.
 *
 * Cada regla mira una ventana fija que termina en la barra evaluada D, así el resultado no depende de cuánto
 * historial se pidió. Sin `minBars` barras válidas y consecutivas, la regla no se evalúa y se dice por qué.
 */
import { ema } from "./indicators.ts";

export interface SignalBar {
  /** `barId` del proveedor. */
  id: string;
  /** `startUtc` de la barra. */
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

/** Calendario de ruedas: cierre de una rueda, cierre k ruedas después y si dos barras son ruedas seguidas. */
export interface SignalCalendar {
  closeMs(startUtc: string): number;
  closeAfterMs(startUtc: string, sessions: number): number;
  consecutive(previousStartUtc: string, nextStartUtc: string): boolean;
}

export type RuleId = "ruptura" | "volumen-anormal" | "gap" | "cruce-ema";
export type Direction = "alza" | "baja" | "neutral";
export type SignalStatus = "active" | "expired" | "invalidated";

export interface RuleSpec {
  ruleId: RuleId;
  ruleVersion: string;
  parameters: Readonly<Record<string, number>>;
  minBars: number;
}

export const SIGNAL_RULES: readonly RuleSpec[] = [
  { ruleId: "ruptura", ruleVersion: "1.0.0", parameters: { lookback: 252, validitySessions: 5 }, minBars: 253 },
  {
    ruleId: "volumen-anormal",
    ruleVersion: "1.0.0",
    parameters: { lookback: 20, multiple: 2, validitySessions: 1 },
    minBars: 21,
  },
  { ruleId: "gap", ruleVersion: "1.0.0", parameters: { threshold: 0.02, validitySessions: 5 }, minBars: 2 },
  {
    ruleId: "cruce-ema",
    ruleVersion: "1.0.0",
    parameters: { fast: 9, slow: 50, warmFactor: 4, validitySessions: 5 },
    // EMA 50 calentada (4 × 50 observaciones) en D−1 y en D: 201 barras.
    minBars: 201,
  },
];

/** FNV-1a de 32 bits sobre los bytes UTF-8 del texto, en 8 dígitos hexadecimales. No es criptográfico. */
export function fnv1a32(text: string): string {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/** JSON canónico (claves ordenadas, números de `JSON.stringify`) de los parámetros, y su FNV-1a. */
export function parameterHash(parameters: Readonly<Record<string, number>>): string {
  const keys = Object.keys(parameters).sort();
  const canonical = `{${keys.map((k) => `${JSON.stringify(k)}:${JSON.stringify(parameters[k])}`).join(",")}}`;
  return fnv1a32(canonical);
}

export interface Detection {
  ruleId: RuleId;
  direction: Direction;
  /** Índice de la barra D en la serie recibida. */
  barIndex: number;
  /** Barras que usó la condición, de la más vieja a D (incluida la semilla de las EMA). */
  inputFrom: number;
  /** Valor observado en D: cierre, volumen, apertura o diferencia de las EMA. */
  value: number;
  /** Nivel de referencia: máximo o mínimo roto, volumen promedio, cierre anterior al gap. null en el cruce. */
  level: number | null;
  /** Magnitud: el gap o la relación de volumen. null si no aplica. */
  ratio: number | null;
  detectedAtMs: number;
  validUntilMs: number;
  status: SignalStatus;
  invalidation: { barIndex: number; closeMs: number } | null;
}

export interface NotEvaluated {
  ruleId: RuleId;
  barIndex: number;
  reason: string;
  required: number;
  available: number;
}

/** Problema de una barra para usarla en una regla, o null si sirve. */
function barProblem(bar: SignalBar | undefined): string | null {
  if (bar === undefined) return "falta una barra";
  const values = [bar.o, bar.h, bar.l, bar.c, bar.v];
  if (!values.every(Number.isFinite)) return `la barra ${bar.t} tiene valores no finitos`;
  if (!(bar.o > 0 && bar.h > 0 && bar.l > 0 && bar.c > 0)) return `la barra ${bar.t} tiene precios no positivos`;
  if (!(bar.l <= Math.min(bar.o, bar.c) && Math.max(bar.o, bar.c) <= bar.h)) {
    return `la barra ${bar.t} no es coherente (mínimo, apertura, cierre y máximo)`;
  }
  if (bar.v < 0) return `la barra ${bar.t} tiene volumen negativo`;
  return null;
}

/** Problema de un tramo de barras [from, to]: una barra inválida, orden, duplicados o huecos del calendario. */
function rangeProblem(bars: readonly SignalBar[], from: number, to: number, calendar: SignalCalendar): string | null {
  for (let i = from; i <= to; i++) {
    const problem = barProblem(bars[i]);
    if (problem !== null) return problem;
    if (i > from) {
      const prev = bars[i - 1];
      const cur = bars[i];
      if (prev === undefined || cur === undefined) return "falta una barra";
      if (!(prev.t < cur.t)) return `las barras ${prev.t} y ${cur.t} están desordenadas o repetidas`;
      if (!calendar.consecutive(prev.t, cur.t)) return `hay un hueco entre ${prev.t} y ${cur.t}`;
    }
  }
  return null;
}

function emaDiff(bars: readonly SignalBar[], from: number, to: number, spec: RuleSpec): (number | null)[] {
  const closes = bars.slice(from, to + 1).map((b) => b.c);
  const fast = ema(closes, spec.parameters["fast"] ?? 9);
  const slow = ema(closes, spec.parameters["slow"] ?? 50);
  return closes.map((_, i) => {
    const f = fast[i];
    const s = slow[i];
    return f === null || f === undefined || s === null || s === undefined ? null : f - s;
  });
}

/** Condición de una regla en la barra D. null si no se cumple. */
function detect(
  spec: RuleSpec,
  bars: readonly SignalBar[],
  d: number,
): Omit<Detection, "detectedAtMs" | "validUntilMs" | "status" | "invalidation"> | { notEvaluated: string } | null {
  const bar = bars[d];
  if (bar === undefined) return { notEvaluated: "falta la barra evaluada" };
  const from = d - spec.minBars + 1;
  const base = { ruleId: spec.ruleId, barIndex: d, inputFrom: from };
  switch (spec.ruleId) {
    case "ruptura": {
      const previous = bars.slice(from, d);
      const high = Math.max(...previous.map((b) => b.h));
      const low = Math.min(...previous.map((b) => b.l));
      if (bar.c > high) return { ...base, direction: "alza", value: bar.c, level: high, ratio: null };
      if (bar.c < low) return { ...base, direction: "baja", value: bar.c, level: low, ratio: null };
      return null;
    }
    case "volumen-anormal": {
      const previous = bars.slice(from, d);
      const average = previous.reduce((s, b) => s + b.v, 0) / previous.length;
      if (!(average > 0)) return { notEvaluated: "el volumen promedio de las 20 barras anteriores es 0" };
      const ratio = bar.v / average;
      const multiple = spec.parameters["multiple"] ?? 2;
      return ratio >= multiple ? { ...base, direction: "neutral", value: bar.v, level: average, ratio } : null;
    }
    case "gap": {
      const prev = bars[d - 1];
      if (prev === undefined || !(prev.c > 0)) return { notEvaluated: "el cierre anterior no es positivo" };
      const gap = bar.o / prev.c - 1;
      const threshold = spec.parameters["threshold"] ?? 0.02;
      // Borde incluido; se compara con una tolerancia de redondeo para que un gap de exactamente 2 % cuente.
      if (Math.abs(gap) < threshold - 1e-12) return null;
      return { ...base, direction: gap > 0 ? "alza" : "baja", value: bar.o, level: prev.c, ratio: gap };
    }
    case "cruce-ema": {
      const diff = emaDiff(bars, from, d, spec);
      const prev = diff[diff.length - 2];
      const cur = diff[diff.length - 1];
      if (prev === null || prev === undefined || cur === null || cur === undefined) {
        return { notEvaluated: "las EMA no están calentadas" };
      }
      if (prev <= 0 && cur > 0) return { ...base, direction: "alza", value: cur, level: null, ratio: null };
      if (prev >= 0 && cur < 0) return { ...base, direction: "baja", value: cur, level: null, ratio: null };
      return null;
    }
  }
}

/** true si la barra j invalida la detección (solo cierres posteriores a D y anteriores al vencimiento). */
function invalidates(
  det: Omit<Detection, "status" | "invalidation">,
  bars: readonly SignalBar[],
  j: number,
  spec: RuleSpec,
) {
  const bar = bars[j];
  if (bar === undefined) return false;
  switch (det.ruleId) {
    case "ruptura":
      return det.level !== null && (det.direction === "alza" ? bar.c < det.level : bar.c > det.level);
    case "gap":
      return det.level !== null && (det.direction === "alza" ? bar.c <= det.level : bar.c >= det.level);
    case "cruce-ema": {
      // Misma ventana fija que la regla versionada: las 201 barras que terminan en j, sembradas en la primera.
      const diff = emaDiff(bars, j - spec.minBars + 1, j, spec);
      const prev = diff[diff.length - 2];
      const cur = diff[diff.length - 1];
      if (prev === null || prev === undefined || cur === null || cur === undefined) return false;
      return det.direction === "alza" ? prev >= 0 && cur < 0 : prev <= 0 && cur > 0;
    }
    case "volumen-anormal":
      return false;
  }
}

/**
 * Evalúa las reglas en las últimas `window` barras de una serie de barras diarias completas.
 * `qualityOk` false (procedencia stale, partial o error) deja todo sin evaluar. `asOfMs` es la hora de referencia.
 */
export function evaluateSignals(
  bars: readonly SignalBar[],
  options: { qualityOk: boolean; asOfMs: number; calendar: SignalCalendar; window?: number },
): { detections: Detection[]; notEvaluated: NotEvaluated[] } {
  const { qualityOk, asOfMs, calendar } = options;
  const window = options.window ?? 5;
  const detections: Detection[] = [];
  const notEvaluated: NotEvaluated[] = [];
  const first = Math.max(0, bars.length - window);
  for (let d = first; d < bars.length; d++) {
    const bar = bars[d];
    if (bar === undefined) continue;
    for (const spec of SIGNAL_RULES) {
      const required = spec.minBars;
      const available = d + 1;
      const skip = (reason: string) => {
        notEvaluated.push({ ruleId: spec.ruleId, barIndex: d, reason, required, available });
      };
      if (!qualityOk) {
        skip("la calidad de los datos no es «ok»");
        continue;
      }
      // Sin anticipación: solo barras completas cerradas antes de la hora de referencia.
      if (calendar.closeMs(bar.t) > asOfMs) {
        skip("la rueda todavía no cerró");
        continue;
      }
      if (available < required) {
        skip(`faltan barras: hay ${String(available)} y la regla pide ${String(required)}`);
        continue;
      }
      const problem = rangeProblem(bars, d - required + 1, d, calendar);
      if (problem !== null) {
        skip(problem);
        continue;
      }
      const found = detect(spec, bars, d);
      if (found === null) continue;
      if ("notEvaluated" in found) {
        skip(found.notEvaluated);
        continue;
      }
      const sessions = spec.parameters["validitySessions"] ?? 1;
      const det = {
        ...found,
        detectedAtMs: calendar.closeMs(bar.t),
        validUntilMs: calendar.closeAfterMs(bar.t, sessions),
      };
      // Invalidación: cierres completos de D+1 a D+validez−1 (posteriores a la detección y anteriores al
      // vencimiento). Si una barra de ese tramo (o la ventana que pide la regla) no sirve, el estado no se puede
      // resolver: la señal no se publica y queda el motivo, en lugar de mostrarla como vigente sin comprobar.
      let invalidation: Detection["invalidation"] = null;
      let unresolved: string | null = null;
      for (let j = d + 1; j < bars.length && j <= d + sessions - 1; j++) {
        const next = bars[j];
        if (next === undefined || calendar.closeMs(next.t) > asOfMs) break;
        const windowFrom = det.ruleId === "cruce-ema" ? j - spec.minBars + 1 : j - 1;
        const problem = rangeProblem(bars, windowFrom, j, calendar);
        if (problem !== null) {
          unresolved = problem;
          break;
        }
        if (invalidates(det, bars, j, spec)) {
          invalidation = { barIndex: j, closeMs: calendar.closeMs(next.t) };
          break;
        }
      }
      if (unresolved !== null) {
        skip(`no se pudo resolver el estado de la señal: ${unresolved}`);
        continue;
      }
      const status: SignalStatus =
        invalidation !== null ? "invalidated" : asOfMs >= det.validUntilMs ? "expired" : "active";
      detections.push({ ...det, status, invalidation });
    }
  }
  return { detections, notEvaluated };
}

const DAY_MS = 86_400_000;

/** Siguiente día hábil (lunes a viernes) después de `dayMs`, a las 00:00 UTC. */
function nextWeekday(dayMs: number): number {
  let next = dayMs + DAY_MS;
  while (new Date(next).getUTCDay() === 0 || new Date(next).getUTCDay() === 6) next += DAY_MS;
  return next;
}

/**
 * Calendario de lunes a viernes, sin feriados (el del proveedor DEMO): una rueda que empieza en `startUtc` cierra
 * `sessionMs` después; dos barras son seguidas si la segunda empieza el día hábil siguiente a la misma hora.
 */
export function weekdayCalendar(sessionMs: number): SignalCalendar {
  const dayOf = (startUtc: string) => Math.floor(Date.parse(startUtc) / DAY_MS) * DAY_MS;
  return {
    closeMs: (startUtc) => Date.parse(startUtc) + sessionMs,
    closeAfterMs: (startUtc, sessions) => {
      const offset = Date.parse(startUtc) - dayOf(startUtc);
      let day = dayOf(startUtc);
      for (let k = 0; k < sessions; k++) day = nextWeekday(day);
      return day + offset + sessionMs;
    },
    consecutive: (previousStartUtc, nextStartUtc) => {
      const offset = Date.parse(previousStartUtc) - dayOf(previousStartUtc);
      return nextWeekday(dayOf(previousStartUtc)) + offset === Date.parse(nextStartUtc);
    },
  };
}
