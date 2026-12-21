/**
 * Generador de precios y volúmenes del proveedor DEMO.
 *
 * - Serie diaria: paseo aleatorio geométrico sin deriva, con un único flujo por instrumento
 *   (subsemilla `${seed}|${instrumentId}|daily`). Por cada día hábil se sacan dos normales:
 *   la del salto de apertura y la del cierre. apertura = cierreAnterior · e^(gapVol·z1) y
 *   cierre = cierreAnterior · e^(dailyVol·z2). El "cierre anterior" del día 0 es `basePrice`.
 * - Intradiario: 360 minutos que unen la apertura con el cierre del día por un puente browniano
 *   en logaritmo, con su propio flujo (subsemilla `${seed}|${instrumentId}|${YYYY-MM-DD}`).
 * - Redondeo a 2 decimales, y después se fuerzan los invariantes OHLC sobre los valores ya redondeados.
 */
import { businessDayLabel, MINUTES_PER_SESSION } from "./calendar.ts";
import type { GeneratorParams } from "./instruments.ts";
import { Rng, streamFor } from "./prng.ts";

const MIN_PRICE = 0.01;

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** Precio redondeado a 2 decimales y nunca menor que 0,01. */
function price(value: number): number {
  return Math.max(MIN_PRICE, round2(value));
}

/** Aperturas y cierres diarios sin redondear, extendidos a medida que se piden días. */
export class DailySeries {
  private readonly rng: Rng;
  private readonly params: GeneratorParams;
  private readonly opens: number[] = [];
  private readonly closes: number[] = [];

  constructor(seed: number, instrumentId: string, params: GeneratorParams) {
    this.rng = streamFor(`${String(seed)}|${instrumentId}|daily`);
    this.params = params;
  }

  /** Apertura y cierre sin redondear del día hábil `day` (≥ 0). */
  day(day: number): { open: number; close: number } {
    while (this.closes.length <= day) {
      const previousClose = this.closes.at(-1) ?? this.params.basePrice;
      const gap = this.rng.gaussian();
      const move = this.rng.gaussian();
      this.opens.push(previousClose * Math.exp(this.params.gapVol * gap));
      this.closes.push(previousClose * Math.exp(this.params.dailyVol * move));
    }
    return { open: this.opens[day] ?? this.params.basePrice, close: this.closes[day] ?? this.params.basePrice };
  }
}

/** Las 360 barras de 1m de un día, en arreglos paralelos, más los factores de tamaño de las puntas. */
export interface DayBars {
  o: Float64Array;
  h: Float64Array;
  l: Float64Array;
  c: Float64Array;
  v: Float64Array;
  bidSizeFactor: number;
  askSizeFactor: number;
}

/** Resumen OHLCV de un día: lo mismo que agregar sus 360 barras de 1m. */
export interface DaySummary {
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

/** Forma de U del volumen intradiario: más actividad en la apertura y el cierre. Promedio ≈ 1. */
function volumeShape(minute: number): number {
  const x = (minute - (MINUTES_PER_SESSION - 1) / 2) / ((MINUTES_PER_SESSION - 1) / 2);
  return 0.75 + 0.75 * x * x;
}

export function computeDay(
  seed: number,
  instrumentId: string,
  params: GeneratorParams,
  day: number,
  open: number,
  close: number,
): DayBars {
  const n = MINUTES_PER_SESSION;
  const rng = streamFor(`${String(seed)}|${instrumentId}|${businessDayLabel(day)}`);
  const stepSd = params.dailyVol / Math.sqrt(n);

  // Paseo browniano en logaritmo, después anclado en los dos extremos (puente).
  const walk = new Float64Array(n + 1);
  for (let k = 1; k <= n; k++) {
    walk[k] = (walk[k - 1] ?? 0) + stepSd * rng.gaussian();
  }
  const logOpen = Math.log(open);
  const logClose = Math.log(close);
  const walkEnd = walk[n] ?? 0;
  const path = new Float64Array(n + 1);
  for (let k = 0; k <= n; k++) {
    const share = k / n;
    path[k] = Math.exp(logOpen + share * (logClose - logOpen) + (walk[k] ?? 0) - share * walkEnd);
  }
  path[0] = open;
  path[n] = close;

  const bars: DayBars = {
    o: new Float64Array(n),
    h: new Float64Array(n),
    l: new Float64Array(n),
    c: new Float64Array(n),
    v: new Float64Array(n),
    bidSizeFactor: 0,
    askSizeFactor: 0,
  };
  const wickSd = stepSd * params.wick;
  for (let m = 0; m < n; m++) {
    const rawOpen = path[m] ?? open;
    const rawClose = path[m + 1] ?? close;
    const rawHigh = Math.max(rawOpen, rawClose) * Math.exp(wickSd * rng.next());
    const rawLow = Math.min(rawOpen, rawClose) * Math.exp(-wickSd * rng.next());
    const volumeNoise = rng.next();
    const o = price(rawOpen);
    const c = price(rawClose);
    bars.o[m] = o;
    bars.c[m] = c;
    bars.h[m] = Math.max(round2(rawHigh), o, c);
    bars.l[m] = Math.max(MIN_PRICE, Math.min(round2(rawLow), o, c));
    bars.v[m] = params.tradable ? Math.round(params.minuteVolume * volumeShape(m) * (0.3 + 1.4 * volumeNoise)) : 0;
  }
  bars.bidSizeFactor = 0.2 + 0.6 * rng.next();
  bars.askSizeFactor = 0.2 + 0.6 * rng.next();
  return bars;
}

/** Agrega las barras de 1m `[from, to)` de un día. */
export function aggregate(bars: DayBars, from: number, to: number): DaySummary {
  let h = -Infinity;
  let l = Infinity;
  let v = 0;
  for (let m = from; m < to; m++) {
    h = Math.max(h, bars.h[m] ?? h);
    l = Math.min(l, bars.l[m] ?? l);
    v += bars.v[m] ?? 0;
  }
  return { o: bars.o[from] ?? 0, h, l, c: bars.c[to - 1] ?? 0, v };
}

/**
 * Barras de 1m de un ADR a partir de las de su acción local (TAREA-07): cada precio se multiplica por
 * `factor` (ratio ÷ CCL del día · e^diferencia) y el volumen se divide por `ratio`. Se redondea a 2 decimales
 * y se fuerzan los mismos invariantes OHLC que en `computeDay`. Las puntas usan los factores de la local.
 */
export function deriveDayBars(local: DayBars, factor: number, ratio: number): DayBars {
  const n = local.o.length;
  const bars: DayBars = {
    o: new Float64Array(n),
    h: new Float64Array(n),
    l: new Float64Array(n),
    c: new Float64Array(n),
    v: new Float64Array(n),
    bidSizeFactor: local.bidSizeFactor,
    askSizeFactor: local.askSizeFactor,
  };
  for (let m = 0; m < n; m++) {
    const o = price((local.o[m] ?? 0) * factor);
    const c = price((local.c[m] ?? 0) * factor);
    bars.o[m] = o;
    bars.c[m] = c;
    bars.h[m] = Math.max(round2((local.h[m] ?? 0) * factor), o, c);
    bars.l[m] = Math.max(MIN_PRICE, Math.min(round2((local.l[m] ?? 0) * factor), o, c));
    bars.v[m] = Math.round((local.v[m] ?? 0) / ratio);
  }
  return bars;
}
