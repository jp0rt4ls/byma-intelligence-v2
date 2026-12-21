/**
 * Indicadores técnicos puros sobre series numéricas ordenadas del valor más viejo al más nuevo.
 * Sin efectos: no leen la hora, no usan aleatoriedad ni red.
 */

/** Media móvil simple. Mismo largo que la entrada; null hasta tener `period` valores. */
export function sma(values: readonly number[], period: number): (number | null)[] {
  const out: (number | null)[] = [];
  if (!Number.isInteger(period) || period <= 0) return values.map(() => null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i] ?? 0;
    if (i >= period) sum -= values[i - period] ?? 0;
    out.push(i >= period - 1 ? sum / period : null);
  }
  return out;
}

/**
 * Media móvil exponencial (TAREA-10). Mismo largo que la entrada.
 * - α = 2 / (period + 1); la semilla es la media simple de los primeros `period` valores.
 * - null hasta tener `period` valores seguidos.
 * - Un valor null o no finito es una discontinuidad: esa posición es null y la media vuelve a sembrarse
 *   con los `period` valores siguientes. Nunca se rellena con 0.
 */
export function ema(values: readonly (number | null)[], period: number): (number | null)[] {
  if (!Number.isInteger(period) || period <= 0) return values.map(() => null);
  const alpha = 2 / (period + 1);
  const out: (number | null)[] = [];
  let prev: number | null = null;
  let run = 0;
  let sum = 0;
  for (const v of values) {
    if (v === null || !Number.isFinite(v)) {
      prev = null;
      run = 0;
      sum = 0;
      out.push(null);
      continue;
    }
    if (prev !== null) {
      prev = prev + alpha * (v - prev);
    } else {
      run++;
      sum += v;
      if (run === period) prev = sum / period;
    }
    out.push(prev);
  }
  return out;
}

export interface MacdSeries {
  /** EMA rápida − EMA lenta. */
  line: (number | null)[];
  /** EMA de la línea; empieza cuando la línea tiene `signalPeriod` valores seguidos. */
  signal: (number | null)[];
  /** Línea − señal. */
  histogram: (number | null)[];
}

/**
 * MACD (12, 26, 9 por defecto). Mismo largo que la entrada; null donde falten datos.
 * Si cualquiera de los tres períodos es inválido, toda la salida es null.
 */
export function macd(
  closes: readonly (number | null)[],
  fastPeriod = 12,
  slowPeriod = 26,
  signalPeriod = 9,
): MacdSeries {
  const valid = [fastPeriod, slowPeriod, signalPeriod].every((n) => Number.isInteger(n) && n > 0);
  if (!valid) {
    const none = (): (number | null)[] => closes.map(() => null);
    return { line: none(), signal: none(), histogram: none() };
  }
  const fast = ema(closes, fastPeriod);
  const slow = ema(closes, slowPeriod);
  const line = fast.map((f, i) => {
    const sl = slow[i];
    return f === null || sl === null || sl === undefined ? null : f - sl;
  });
  const signal = ema(line, signalPeriod);
  const histogram = line.map((l, i) => {
    const sg = signal[i];
    return l === null || sg === null || sg === undefined ? null : l - sg;
  });
  return { line, signal, histogram };
}

/**
 * RSI de Wilder sobre el último valor: promedio simple de las primeras `period` variaciones
 * y luego suavizado de Wilder. null si hay menos de `period + 1` cierres.
 * Sin bajas: 100. Sin subas ni bajas: 50.
 */
export function rsi(closes: readonly number[], period = 14): number | null {
  if (!Number.isInteger(period) || period <= 0 || closes.length < period + 1) return null;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = (closes[i] ?? 0) - (closes[i - 1] ?? 0);
    if (d > 0) gain += d;
    else loss -= d;
  }
  let avgGain = gain / period;
  let avgLoss = loss / period;
  for (let i = period + 1; i < closes.length; i++) {
    const d = (closes[i] ?? 0) - (closes[i - 1] ?? 0);
    avgGain = (avgGain * (period - 1) + (d > 0 ? d : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (d < 0 ? -d : 0)) / period;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

/** Variación porcentual (to / from − 1) × 100. null si falta alguno o from ≤ 0. */
export function pctChange(from: number | null, to: number | null): number | null {
  if (from === null || to === null || !Number.isFinite(from) || !Number.isFinite(to) || from <= 0) return null;
  return (to / from - 1) * 100;
}

function simpleReturns(values: readonly number[]): number[] | null {
  const out: number[] = [];
  for (let i = 1; i < values.length; i++) {
    const prev = values[i - 1] ?? 0;
    if (prev <= 0) return null;
    out.push((values[i] ?? 0) / prev - 1);
  }
  return out;
}

/**
 * Beta de `asset` contra `index` con rendimientos simples diarios de los últimos `window + 1` cierres.
 * Las series se alinean por posición y deben tener el mismo largo. null si no alcanza o la varianza es 0.
 */
export function beta(asset: readonly number[], index: readonly number[], window = 252): number | null {
  if (!Number.isInteger(window) || window < 2) return null;
  if (asset.length !== index.length || asset.length < window + 1) return null;
  const a = simpleReturns(asset.slice(-(window + 1)));
  const m = simpleReturns(index.slice(-(window + 1)));
  if (a === null || m === null) return null;
  const n = a.length;
  let meanA = 0;
  let meanM = 0;
  for (let i = 0; i < n; i++) {
    meanA += a[i] ?? 0;
    meanM += m[i] ?? 0;
  }
  meanA /= n;
  meanM /= n;
  let cov = 0;
  let variance = 0;
  for (let i = 0; i < n; i++) {
    const dm = (m[i] ?? 0) - meanM;
    cov += ((a[i] ?? 0) - meanA) * dm;
    variance += dm * dm;
  }
  if (variance === 0) return null;
  return cov / variance;
}

/** Último volumen / promedio de los `period` anteriores (sin incluir el último). null si no alcanza o el promedio es 0. */
export function volumeRatio(volumes: readonly number[], period = 20): number | null {
  if (!Number.isInteger(period) || period <= 0 || volumes.length < period + 1) return null;
  const last = volumes[volumes.length - 1] ?? 0;
  let sum = 0;
  for (let i = volumes.length - 1 - period; i < volumes.length - 1; i++) sum += volumes[i] ?? 0;
  const avg = sum / period;
  if (avg <= 0) return null;
  return last / avg;
}

export interface Cross {
  kind: "alcista" | "bajista";
  /** 0 = el cruce ocurrió en la última posición. */
  barsAgo: number;
}

/**
 * Cruce más reciente de `fast` sobre `slow` dentro de las últimas `lookback` posiciones.
 * Alcista: la diferencia pasa de ≤ 0 a > 0. Bajista: de ≥ 0 a < 0.
 */
export function lastCross(
  fast: readonly (number | null)[],
  slow: readonly (number | null)[],
  lookback = 60,
): Cross | null {
  const n = Math.min(fast.length, slow.length);
  const from = Math.max(1, n - lookback);
  for (let i = n - 1; i >= from; i--) {
    const f0 = fast[i - 1];
    const s0 = slow[i - 1];
    const f1 = fast[i];
    const s1 = slow[i];
    if (f0 == null || s0 == null || f1 == null || s1 == null) continue;
    const prev = f0 - s0;
    const cur = f1 - s1;
    if (prev <= 0 && cur > 0) return { kind: "alcista", barsAgo: n - 1 - i };
    if (prev >= 0 && cur < 0) return { kind: "bajista", barsAgo: n - 1 - i };
  }
  return null;
}

/** Máximo y su posición (la primera, si se repite). null si la serie está vacía. */
export function maxWithIndex(values: readonly number[]): { value: number; index: number } | null {
  const first = values[0];
  if (first === undefined) return null;
  let value = first;
  let index = 0;
  for (let i = 1; i < values.length; i++) {
    const v = values[i] ?? Number.NEGATIVE_INFINITY;
    if (v > value) {
      value = v;
      index = i;
    }
  }
  return { value, index };
}
