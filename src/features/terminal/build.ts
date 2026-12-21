/**
 * Arma el modelo de vista de la terminal con un MarketDataProvider y un ReferenceDataProvider.
 *
 * Sin "server-only" para poder probarlo con node --test; en la aplicación lo llama solo `data.ts`.
 * No lee el reloj del sistema: la hora de referencia sale de la procedencia de las cotizaciones.
 * Si alguna procedencia no es DEMO sintética, lanza y no se pinta nada.
 *
 * Conversión a USD CCL (TAREA-07): cada precio de la rueda D se divide por el CCL del último cierre publicado
 * en o antes de la apertura de D (ver src/engines/fx.ts). Las semanas se agregan después de convertir cada día
 * y las medias se recalculan sobre los precios convertidos. El volumen no se convierte.
 */
import type {
  Bar,
  DataProvenance,
  InstrumentKey,
  InstrumentMeta,
  MarketDataProvider,
  Quote,
  ReferenceDataProvider,
  ReferencePoint,
  ReferenceSeriesId,
} from "../../domain/contracts.ts";
import { ADR_READING_LABELS, adrDeviations, adrReading, impliedCcl } from "../../engines/adr.ts";
import { countryRiskStats, type DatedPoint } from "../../engines/country-risk.ts";
import { aggregateBy, convertToUsd, gapPct, latestAtOrBefore, toUsd, type DatedValue } from "../../engines/fx.ts";
import { ema, macd } from "../../engines/indicators.ts";
import { buildInsights } from "../../engines/insights.ts";
import { heatColor } from "../../engines/color.ts";
import { rebase100 } from "../../engines/rebase.ts";
import { significantDecimals } from "../../engines/precision.ts";
import { sectorChanges } from "../../engines/sectors.ts";
import { squarify } from "../../engines/treemap.ts";
import {
  dateKeyLocal,
  formatDateLocal,
  formatDateTimeLocal,
  formatTimeLocal,
  formatUtcTime,
} from "../../lib/format.ts";
import { assetClassLabel, currencyLabel, settlementLabel } from "./labels.ts";
import { filterRows, hrefFor, resolveSearch } from "./params.ts";
import { buildRadar, loadRadarBars } from "./radar.ts";
import { intradayDays, rangeSpec, type RangeSpec } from "./ranges.ts";
import type {
  BreadthModel,
  SessionModel,
  AdrModel,
  AdrRow,
  ChartModel,
  ChartPoint,
  ComparatorModel,
  ComparatorSeries,
  CountryRiskModel,
  DataQualityModel,
  DatedValueLabel,
  FxModel,
  HeatTile,
  HeatmapModel,
  InsightsModel,
  InstrumentRow,
  ParsedParams,
  ProvenanceModel,
  ReferenceQuote,
  SectorsModel,
  TerminalModel,
  TickerReference,
} from "./types.ts";

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
const WEEK_MS = 7 * DAY_MS;
const SESSION_OPEN_MS = 14 * HOUR_MS;
/** Primera fecha con datos del proveedor DEMO (ver README del adaptador). */
const EPOCH_MS = Date.UTC(2000, 0, 3);
/** Límite de barras por llamada del proveedor DEMO. */
const MAX_BARS = 50_000;
/** EMA del gráfico y MACD (12, 26, 9): historia B5 de Etapa 1 (TAREA-10, decisión 0011). */
const EMA_PERIODS = [9, 50, 200] as const;
const MACD_FAST = 12;
const MACD_SLOW = 26;
const MACD_SIGNAL = 9;
/**
 * Un indicador se muestra "calentado": con 4 × período observaciones seguidas detrás (3 × período actualizaciones
 * después de la semilla, que queda pesando cerca del 0,25 %).
 */
const WARM_FACTOR = 4;
/** MACD: la EMA lenta calentada (4 × 26) y la señal con 4 × 9 valores de línea (la línea empieza en la barra 26). */
const MACD_WARM = Math.max(WARM_FACTOR * MACD_SLOW, MACD_SLOW - 1 + WARM_FACTOR * MACD_SIGNAL);
/** Barras extra antes del rango para que la EMA 200 esté calentada desde el primer punto. */
const INDICATOR_WARMUP = WARM_FACTOR * Math.max(...EMA_PERIODS);
/** Ruedas diarias que se piden por instrumento: cubren el gráfico (1A + 800 de calentamiento), la lectura y el comparador. */
const DAILY_LOOKBACK = 1060;
const INSIGHT_SESSIONS = 460;
const COMPARATOR_SESSIONS = 252;
/** Años de series de referencia que se piden: cubren 5A en USD con el calentamiento de la EMA 200 semanal (~20,4 años). */
const REFERENCE_YEARS = 21;
/** Cierres del minigráfico: 60 en los dólares y 253 (un año más el último) en el riesgo país. */
const FX_SPARK = 60;
const COUNTRY_RISK_SPARK = 253;
const COUNTRY_RISK_WINDOW = 252;
const USD_CCL_LABEL = "USD CCL";

export const HEATMAP_WEIGHTING_NOTE =
  "Tamaño según el monto operado del día (sintético), en ARS. Color según la variación diaria; tope de color en ±4 %.";
export const COMPARATOR_NOTE = "Base 100 al inicio del período. Cada serie en su moneda de negociación.";
export const FX_NOTE =
  "Cierres diarios sintéticos. Brecha contra el oficial del mismo día. La rueda en curso todavía no tiene cierre.";
export const COUNTRY_RISK_NOTE = "Puntos básicos (pb). Serie sintética, sin la metodología de ningún índice real.";
export const SECTORS_WEIGHTING_NOTE =
  "Variación del día ponderada por monto operado (sintético), en ARS. No se pondera por capitalización: el contrato DEMO no tiene acciones en circulación.";
export const SECTORS_LIMITATION = "Universo DEMO: 3 sectores y 5 instrumentos. El panel es ilustrativo.";
export const ADR_FORMULA =
  "CCL implícito = precio local × ratio ÷ precio del ADR, con las dos cotizaciones del mismo instante.";
export const ADR_THRESHOLD_LABEL = "En línea: desvío de hasta ±0,3 % contra el promedio.";
export const ADR_NOTE =
  "El CCL publicado es un cierre anterior y no entra en la cuenta. Lectura descriptiva: no es una recomendación.";
/**
 * Rótulos de la TAREA-09. El dólar informal y el riesgo país no tienen fuente real autorizada. La aclaración del
 * CCL implícito documenta una limitación: no implementa costos ni spread.
 */
export const DEMO_FUNCTION_LABEL = "Función DEMO: sin fuente real autorizada";
export const ADR_COSTS_NOTE =
  "El CCL implícito no contempla costos de operación ni spread y no representa una oportunidad de operación.";
export const INDEX_USD_LABEL = "Índice DEMO convertido a USD mediante CCL sintético";
const DEMO_FUNCTION_SERIES: ReadonlySet<ReferenceSeriesId> = new Set(["fx_informal", "country_risk"]);
export const USD_INSIGHTS_LIMITATION = "En USD CCL: cada rueda se convirtió con el CCL del cierre anterior.";
export const NO_CCL_REASON = "No hay un CCL publicado antes de estas ruedas: se muestra en pesos.";

/** Etiqueta, unidad y largo del minigráfico de cada serie de referencia. */
const REFERENCE_SPECS: Readonly<Record<ReferenceSeriesId, { label: string; unitLabel: string; spark: number }>> = {
  fx_official: { label: "Oficial", unitLabel: "ARS por USD", spark: FX_SPARK },
  fx_mep: { label: "MEP", unitLabel: "ARS por USD", spark: FX_SPARK },
  fx_ccl: { label: "CCL", unitLabel: "ARS por USD", spark: FX_SPARK },
  fx_informal: { label: "Informal", unitLabel: "ARS por USD", spark: FX_SPARK },
  country_risk: { label: "Riesgo país", unitLabel: "pb", spark: COUNTRY_RISK_SPARK },
};
const REFERENCE_IDS: readonly ReferenceSeriesId[] = ["fx_official", "fx_mep", "fx_ccl", "fx_informal", "country_risk"];

export interface Ohlcv {
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

interface DailySeries {
  points: Ohlcv[];
  /** true si el último punto (la rueda de referencia) se armó con la cotización. */
  fromQuote: boolean;
}

// ---------- Calendario (UTC; la sesión DEMO es de 14:00 a 20:00 UTC, de lunes a viernes) ----------

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

function dayStart(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

function isWeekday(dayMs: number): boolean {
  const wd = new Date(dayMs).getUTCDay();
  return wd >= 1 && wd <= 5;
}

/** Día hábil `n` ruedas antes de `dayMs` (que debe ser hábil). */
function weekdaysBack(dayMs: number, n: number): number {
  let d = dayMs;
  let left = n;
  while (left > 0) {
    d -= DAY_MS;
    if (isWeekday(d)) left -= 1;
  }
  return d;
}

/** Último día hábil con al menos una barra de 1m completa hasta `asOfMs` (el día de referencia del proveedor). */
function referenceDay(asOfMs: number): number {
  let d = dayStart(asOfMs);
  if (isWeekday(d) && asOfMs >= d + SESSION_OPEN_MS + MINUTE_MS) return d;
  do d -= DAY_MS;
  while (!isWeekday(d));
  return d;
}

function mondayOf(dayMs: number): number {
  const wd = new Date(dayMs).getUTCDay();
  return dayMs - ((wd + 6) % 7) * DAY_MS;
}

function clampFrom(ms: number): number {
  return Math.max(ms, EPOCH_MS);
}

/** "YYYY-MM-DD" del día de `ms` (el día local de la sesión DEMO). */
function dateLocalOf(ms: number): string {
  return iso(ms).slice(0, 10);
}

/** Apertura (ms UTC) de la rueda a la que pertenece un punto que empieza en `t`: barra de 5m, diaria o cotización. */
function sessionOpenOf(t: string): number {
  return dayStart(Date.parse(t)) + SESSION_OPEN_MS;
}

/** Clave de la semana de un punto: la apertura del lunes, igual que el `t` de las barras 1W. */
function weekKeyOf(t: string): string {
  return iso(mondayOf(dayStart(Date.parse(t))) + SESSION_OPEN_MS);
}

/** "cierre del 19/10/2026": la fecha real de un cierre publicado. */
function closeLabel(p: { atUtc: string }): string {
  return `cierre del ${formatDateLocal(p.atUtc)}`;
}

// ---------- Procedencia ----------

function assertDemo(p: DataProvenance): void {
  if (p.mode !== "DEMO" || !p.synthetic) {
    throw new Error("La terminal solo muestra datos DEMO sintéticos: se recibió una procedencia distinta.");
  }
}

type DegradedQuality = Exclude<DataProvenance["quality"], "ok">;

interface DegradedSource {
  source: string;
  quality: DegradedQuality;
}

const QUALITY_LABEL: Record<DegradedQuality, string> = {
  stale: "Dato viejo",
  partial: "Dato parcial",
  error: "Dato con error",
};

/**
 * Estado de los datos para la pantalla (D-4). Con todo en "ok" no hay aviso; si no, un aviso por calidad, del más grave
 * al más leve, con los datos afectados.
 */
export function qualityModel(degraded: readonly DegradedSource[]): DataQualityModel {
  const order: DegradedQuality[] = ["error", "stale", "partial"];
  const notices = order.flatMap((quality) => {
    const sources = degraded.filter((d) => d.quality === quality).map((d) => d.source);
    if (sources.length === 0) return [];
    return [
      `${QUALITY_LABEL[quality]}: ${sources.join(", ")}. Lo que se muestra puede no estar al día y el radar no evalúa señales con esos datos.`,
    ];
  });
  const worst = order.find((q) => degraded.some((d) => d.quality === q));
  return {
    ok: worst === undefined,
    label: worst === undefined ? "Al día: todos los datos llegaron completos" : QUALITY_LABEL[worst],
    notices,
  };
}

// ---------- Utilidades ----------

function toOhlcv(b: Bar): Ohlcv {
  return { t: b.startUtc, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v };
}

function quotePoint(t: string, q: Quote): Ohlcv | null {
  if (q.last === null) return null;
  return { t, o: q.open ?? q.last, h: q.high ?? q.last, l: q.low ?? q.last, c: q.last, v: q.volume ?? 0 };
}

function aggregate(points: readonly Ohlcv[], t: string): Ohlcv | null {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;
  let h = first.h;
  let l = first.l;
  let v = 0;
  for (const p of points) {
    if (p.h > h) h = p.h;
    if (p.l < l) l = p.l;
    v += p.v;
  }
  return { t, o: first.o, h, l, c: last.c, v };
}

/** Agrega por semana, con la misma clave que las barras 1W. */
function weekly(points: readonly Ohlcv[]): Ohlcv[] {
  return aggregateBy(points, weekKeyOf);
}

function change(
  first: number | undefined,
  last: number | undefined,
): { change: number | null; changePct: number | null } {
  if (first === undefined || last === undefined || first === 0) return { change: null, changePct: null };
  return { change: last - first, changePct: (last / first - 1) * 100 };
}

/** Decimales del MACD: 4 cifras significativas del valor absoluto más alto (en USD puede valer 0,001). */
function macdDecimalsFor(points: readonly ChartPoint[]): number {
  return significantDecimals(points.flatMap((p) => [p.macd, p.macdSignal, p.macdHistogram]).filter((v) => v !== null));
}

/** Decimales para que el precio más alto conserve 4 cifras significativas: 2 como mínimo y 6 como máximo. */
function priceDecimalsFor(points: readonly ChartPoint[]): number {
  return significantDecimals(points.map((p) => p.h));
}

/**
 * EMA y MACD sobre toda la serie (incluido el calentamiento) y los últimos `spec.points` puntos.
 * `breaks`: puntos antes de los cuales se omitió una rueda o una semana (en USD, sin CCL publicado). Ahí los
 * indicadores se reinician. Un valor se muestra solo calentado; si no, queda null, nunca 0.
 */
export function windowed(
  series: readonly Ohlcv[],
  spec: RangeSpec,
  breaks: ReadonlySet<string> = new Set(),
): ChartPoint[] {
  const closes: (number | null)[] = [];
  const at: number[] = [];
  for (const p of series) {
    if (breaks.has(p.t)) closes.push(null);
    at.push(closes.length);
    closes.push(p.c);
  }
  const on = spec.indicatorsAvailable;
  const [e9, e50, e200] = EMA_PERIODS.map((n) => (on ? ema(closes, n) : []));
  const m = on ? macd(closes, MACD_FAST, MACD_SLOW, MACD_SIGNAL) : { line: [], signal: [], histogram: [] };
  // Observaciones seguidas hasta cada posición.
  const run: number[] = [];
  let count = 0;
  for (const c of closes) {
    count = c === null ? 0 : count + 1;
    run.push(count);
  }
  const warm = (values: readonly (number | null)[] | undefined, j: number, need: number): number | null => {
    const v = values?.[j];
    return v !== null && v !== undefined && (run[j] ?? 0) >= need ? v : null;
  };
  const start = Math.max(0, series.length - spec.points);
  const points: ChartPoint[] = [];
  for (let i = start; i < series.length; i++) {
    const p = series[i];
    const j = at[i];
    if (!p || j === undefined) continue;
    points.push({
      ...p,
      gapBefore: i > start && breaks.has(p.t),
      ema9: warm(e9, j, WARM_FACTOR * 9),
      ema50: warm(e50, j, WARM_FACTOR * 50),
      ema200: warm(e200, j, WARM_FACTOR * 200),
      macd: warm(m.line, j, MACD_WARM),
      macdSignal: warm(m.signal, j, MACD_WARM),
      macdHistogram: warm(m.histogram, j, MACD_WARM),
    });
  }
  return points;
}

/** Puntos de `kept` antes de los cuales `all` tenía claves omitidas. Las omitidas al comienzo no cortan nada. */
export function breaksAfterDrops(all: readonly string[], kept: readonly string[]): Set<string> {
  const keptSet = new Set(kept);
  const breaks = new Set<string>();
  let seen = false;
  let dropped = false;
  for (const t of all) {
    if (keptSet.has(t)) {
      if (seen && dropped) breaks.add(t);
      seen = true;
      dropped = false;
    } else if (seen) {
      dropped = true;
    }
  }
  return breaks;
}

/** Qué indicador no está calentado en todo el rango, y cuánta historia pide. null si todos lo están. */
function indicatorNote(points: readonly ChartPoint[], spec: RangeSpec, unit: string): string | null {
  if (!spec.indicatorsAvailable || points.length === 0) return null;
  const missing: string[] = [];
  const check = (label: string, need: number, pick: (p: ChartPoint) => number | null) => {
    if (points.some((p) => pick(p) === null)) missing.push(`${label} (pide ${String(need)} ${unit} seguidas)`);
  };
  check("EMA 9", WARM_FACTOR * 9, (p) => p.ema9);
  check("EMA 50", WARM_FACTOR * 50, (p) => p.ema50);
  check("EMA 200", WARM_FACTOR * 200, (p) => p.ema200);
  check("MACD", MACD_WARM, (p) => p.macd);
  if (missing.length === 0) return null;
  return `Sin historia suficiente para mostrar calentados en todo el rango: ${missing.join(", ")}. Donde falta, no se dibuja.`;
}

function rowFor(meta: InstrumentMeta, key: InstrumentKey, quote: Quote, spark: number[]): InstrumentRow {
  const { last, prevClose } = quote;
  const both = last !== null && prevClose !== null;
  return {
    symbol: key.symbol,
    name: meta.name,
    assetClass: meta.assetClass,
    assetClassLabel: assetClassLabel(meta.assetClass),
    settlementLabel: settlementLabel(key, meta.assetClass),
    tradingCurrency: key.tradingCurrency,
    currencyLabel: currencyLabel(key, meta.assetClass),
    last,
    prevClose,
    change: both ? last - prevClose : null,
    changePct: both && prevClose !== 0 ? (last / prevClose - 1) * 100 : null,
    open: quote.open,
    high: quote.high,
    low: quote.low,
    bid: quote.bid,
    ask: quote.ask,
    volume: quote.volume,
    turnover: quote.turnover,
    spark,
  };
}

// ---------- Modelo ----------

export async function buildTerminalModel(
  provider: MarketDataProvider & ReferenceDataProvider,
  keys: readonly InstrumentKey[],
  parsed: ParsedParams,
  adrKeys: readonly InstrumentKey[] = [],
): Promise<TerminalModel> {
  if (provider.mode !== "DEMO") {
    throw new Error("La terminal solo muestra datos DEMO sintéticos: el proveedor no es DEMO.");
  }
  // Copia: el radar puede sumar avisos sin tocar lo recibido.
  const notices = [...parsed.notices];
  // Calidad de cada dato recibido (D-4): el DEMO siempre dice "ok", pero si alguno llega viejo, parcial o con error,
  // la pantalla lo avisa en vez de mostrarlo como si estuviera al día.
  const degraded: DegradedSource[] = [];
  const receive = (p: DataProvenance, source: string): void => {
    assertDemo(p);
    if (p.quality !== "ok" && !degraded.some((d) => d.source === source && d.quality === p.quality))
      degraded.push({ source, quality: p.quality });
  };

  const [metas, quotes] = await Promise.all([provider.listInstruments({}), provider.getQuotes([...keys])]);
  quotes.forEach((q) => {
    receive(q.provenance, `cotización de ${q.key.symbol}`);
  });
  const firstQuote = quotes[0];
  if (!firstQuote || quotes.length !== keys.length) {
    throw new Error("El proveedor no devolvió una cotización por instrumento.");
  }
  const provenance = firstQuote.provenance;
  const asOfUtc = provenance.eventAtUtc;
  const asOfMs = Date.parse(asOfUtc);
  const refDay = referenceDay(asOfMs);
  const refOpenIso = iso(refDay + SESSION_OPEN_MS);

  // Series de referencia: una consulta por serie, hasta el día de referencia (el proveedor solo publica
  // cierres de días completos). 7 años quedan muy por debajo del límite de 10.000 días por consulta.
  const refFrom = new Date(refDay);
  refFrom.setUTCFullYear(refFrom.getUTCFullYear() - REFERENCE_YEARS);
  const refFromLocal = dateLocalOf(clampFrom(refFrom.getTime()));
  const refToLocal = dateLocalOf(refDay);
  const [seriesMetas, seriesResults] = await Promise.all([
    provider.listReferenceSeries(),
    Promise.all(REFERENCE_IDS.map((id) => provider.getReferenceSeries(id, refFromLocal, refToLocal))),
  ]);
  const referencePoints = new Map<ReferenceSeriesId, ReferencePoint[]>();
  REFERENCE_IDS.forEach((id, i) => {
    const result = seriesResults[i];
    if (!result) throw new Error(`El proveedor no devolvió la serie ${id}.`);
    receive(result.provenance, `serie ${id}`);
    referencePoints.set(id, result.points);
  });
  const seriesOf = (id: ReferenceSeriesId): ReferencePoint[] => referencePoints.get(id) ?? [];
  const cclPoints: readonly DatedValue[] = seriesOf("fx_ccl");

  const metaById = new Map(metas.map((m) => [m.instrumentId, m]));
  const bars = async (key: InstrumentKey, resolution: "5m" | "1D" | "1W", fromMs: number): Promise<Bar[]> => {
    const from = clampFrom(fromMs);
    if (from >= asOfMs) return [];
    const result = await provider.getBars(key, resolution, iso(from), asOfUtc);
    receive(result.provenance, `barras ${resolution} de ${key.symbol}`);
    return result.bars;
  };

  // Filas, en el orden del proveedor, con el minigráfico de 5m del día de referencia.
  const entries = await Promise.all(
    keys.map(async (key, i) => {
      const meta = metaById.get(key.instrumentId);
      const quote = quotes[i];
      if (!meta || !quote) throw new Error(`Falta el instrumento ${key.symbol} en el proveedor.`);
      const spark = (await bars(key, "5m", refDay + SESSION_OPEN_MS)).map((b) => b.c);
      return { key, meta, quote, row: rowFor(meta, key, quote, spark) };
    }),
  );
  type Entry = (typeof entries)[number];
  const rows = entries.map((e) => e.row);
  // Enter en el buscador (TAREA-11): se resuelve antes de fijar la selección, para que todo el modelo use los
  // mismos parámetros efectivos.
  const { params, outcome: search } = resolveSearch(parsed.params, parsed.open, rows);
  const bySymbol = new Map(entries.map((e) => [e.key.symbol, e]));
  const indexEntry = entries.find((e) => e.meta.assetClass === "index");
  const maybeSelected = bySymbol.get(params.symbol) ?? entries[0];
  if (!maybeSelected) throw new Error("El proveedor no devolvió instrumentos.");
  const selectedEntry: Entry = maybeSelected;
  const indexOrSelected: Entry = indexEntry ?? selectedEntry;

  /** Agrega la rueda de referencia con la cotización si el proveedor todavía no tiene su barra diaria. */
  const withQuote = (entry: Entry, points: Ohlcv[]): DailySeries => {
    if (points[points.length - 1]?.t !== refOpenIso) {
      const qp = quotePoint(refOpenIso, entry.quote);
      if (qp) {
        points.push(qp);
        return { points, fromQuote: true };
      }
    }
    return { points, fromQuote: false };
  };

  // Serie diaria con la rueda en curso tomada de la cotización (el proveedor solo da barras completas).
  const dailyCache = new Map<string, Promise<DailySeries>>();
  const daily = (entry: Entry): Promise<DailySeries> => {
    const cached = dailyCache.get(entry.key.symbol);
    if (cached) return cached;
    const promise = (async () => {
      const points = (await bars(entry.key, "1D", weekdaysBack(refDay, DAILY_LOOKBACK) + SESSION_OPEN_MS)).map(toOhlcv);
      return withQuote(entry, points);
    })();
    dailyCache.set(entry.key.symbol, promise);
    return promise;
  };

  const chart = await buildChart(selectedEntry);
  const [insights, comparator, adrs, radarBars] = await Promise.all([
    buildInsightsModel(chart.currency === "usd"),
    buildComparator(),
    buildAdrs(),
    loadRadarBars(provider, keys, metaById, asOfUtc, refDay, clampFrom),
  ]);
  radarBars.forEach((r) => {
    receive(r.provenance, `barras diarias de ${r.key.symbol}`);
  });
  // Amplitud del día (TAREA-14): instrumentos que suben, bajan y quedan igual, sin el índice.
  const changes = entries.filter((e) => e.meta.assetClass !== "index").map((e) => e.row.changePct);
  const known = changes.filter((c): c is number => c !== null);
  const up = known.filter((c) => c > 0).length;
  const down = known.filter((c) => c < 0).length;
  const unchanged = known.length - up - down;
  const breadth: BreadthModel = {
    up,
    down,
    unchanged,
    total: known.length,
    label: `Amplitud del día: ${String(up)} suben · ${String(down)} bajan · ${String(unchanged)} sin cambio (${String(known.length)} especies, sin el índice)`,
  };
  // Estado de la rueda DEMO (TAREA-14), con el horario del proveedor en hora local. Se consulta la fecha de Buenos Aires
  // de la hora de referencia: no `refDay` (el día de la última barra completa, que pasa al día actual recién un minuto
  // después de la apertura y que un día inhábil sigue en el último hábil) ni la fecha UTC (que de 21:00 a 24:00 locales
  // ya es la del día siguiente).
  const sessionDate = dateKeyLocal(asOfUtc);
  if (sessionDate === null) throw new Error(`Hora de referencia inválida: ${asOfUtc}`);
  const day = await provider.getSession(sessionDate);
  receive(day.provenance, "calendario de la rueda");
  // `open` del proveedor dice si el día es hábil; la rueda está abierta si además la hora de referencia cae en su
  // horario (de la apertura, incluida, al cierre, excluido).
  const openNow = day.open && asOfMs >= Date.parse(day.opensAtUtc) && asOfMs < Date.parse(day.closesAtUtc);
  const hours = `de ${formatTimeLocal(day.opensAtUtc)} a ${formatTimeLocal(day.closesAtUtc)}`;
  const session: SessionModel = {
    open: openNow,
    label: day.open
      ? `Rueda DEMO ${openNow ? "abierta" : "cerrada"} (simulada) · ${hours}`
      : "Sin rueda DEMO hoy (simulada): no es día hábil",
  };
  // Radar (TAREA-12): barras diarias completas del proveedor, independientes del gráfico y de la selección.
  const radar = buildRadar(radarBars, { asOfUtc, params, requestedSignal: parsed.signal, notices });
  const heatmap = buildHeatmap();

  const officialByDate = new Map(seriesOf("fx_official").map((p) => [p.dateLocal, p.value]));
  const referenceQuotes = new Map(REFERENCE_IDS.map((id) => [id, referenceQuote(id)]));
  const quoteOf = (id: ReferenceSeriesId): ReferenceQuote => {
    const q = referenceQuotes.get(id);
    if (!q) throw new Error(`Falta la serie ${id}.`);
    return q;
  };
  const fx: FxModel = {
    rows: [quoteOf("fx_official"), quoteOf("fx_mep"), quoteOf("fx_ccl"), quoteOf("fx_informal")],
    note: FX_NOTE,
  };
  const countryRisk = buildCountryRisk(quoteOf("country_risk"));
  const references = buildReferences();
  const sectors = buildSectors();
  const latestReference = REFERENCE_IDS.map((id) => seriesOf(id).at(-1))
    .filter((p): p is ReferencePoint => p !== undefined)
    .sort((a, b) => a.atUtc.localeCompare(b.atUtc))
    .at(-1);

  const provenanceModel: ProvenanceModel = {
    mode: "DEMO",
    synthetic: true,
    provider: provenance.provider,
    datasetVersion: provenance.datasetVersion,
    asOfUtc,
    asOfLocalLabel: `${formatDateTimeLocal(asOfUtc)} (Buenos Aires)`,
    asOfUtcLabel: formatUtcTime(asOfUtc),
    delayLabel: "No aplica: datos sintéticos",
    marketLabel: "BYMA (simulado)",
    referenceLabel: latestReference
      ? `Dólares y riesgo país: cierres diarios sintéticos; último publicado, ${formatDateLocal(latestReference.atUtc)}.`
      : "Dólares y riesgo país: cierres diarios sintéticos; sin cierres publicados.",
    demoFunctionsLabel: `Dólar informal y riesgo país. ${DEMO_FUNCTION_LABEL}.`,
  };

  return {
    params,
    notices,
    search,
    rows,
    panelRows: filterRows(rows, params.query),
    selected: selectedEntry.row,
    chart,
    insights,
    heatmap,
    comparator,
    provenance: provenanceModel,
    quality: qualityModel(degraded),
    references,
    fx,
    countryRisk,
    sectors,
    adrs,
    radar,
    breadth,
    session,
  };

  // ---------- Gráfico ----------

  /** Serie en la moneda de negociación, como la entrega el proveedor (semanas con barras 1W). */
  async function nativeSeries(entry: Entry, spec: RangeSpec): Promise<DailySeries> {
    if (spec.resolution === "5m") {
      const firstDay = weekdaysBack(refDay, intradayDays(params.range) - 1);
      return { points: (await bars(entry.key, "5m", firstDay + SESSION_OPEN_MS)).map(toOhlcv), fromQuote: false };
    }
    if (spec.resolution === "1D") return daily(entry);
    const monday = mondayOf(refDay);
    const mondayIso = iso(monday + SESSION_OPEN_MS);
    const series = (await bars(entry.key, "1W", weekStartMs(monday, spec) + SESSION_OPEN_MS)).map(toOhlcv);
    let fromQuote = false;
    if (series[series.length - 1]?.t !== mondayIso) {
      const d = await daily(entry);
      const agg = aggregate(
        d.points.filter((p) => p.t >= mondayIso),
        mondayIso,
      );
      if (agg) {
        series.push(agg);
        fromQuote = d.fromQuote;
      }
    }
    return { points: series, fromQuote };
  }

  /** Lunes desde el que se piden las semanas del rango más el calentamiento de las medias. */
  function weekStartMs(monday: number, spec: RangeSpec): number {
    return monday - Math.min(spec.points + INDICATOR_WARMUP + 4, MAX_BARS) * WEEK_MS;
  }

  /**
   * Serie "fina" que se convierte punto a punto: barras de 5m, o diarias con la rueda en curso tomada de la
   * cotización. En 5A son diarias (no las barras 1W), para convertir cada día con su CCL antes de agregar.
   */
  async function fineSeries(entry: Entry, spec: RangeSpec): Promise<DailySeries> {
    if (spec.resolution !== "1W") return nativeSeries(entry, spec);
    const points = (await bars(entry.key, "1D", weekStartMs(mondayOf(refDay), spec) + SESSION_OPEN_MS)).map(toOhlcv);
    return withQuote(entry, points);
  }

  async function buildChart(entry: Entry): Promise<ChartModel> {
    const spec = rangeSpec(params.range);
    const convertible = entry.key.tradingCurrency === "ARS";
    const isIndex = entry.meta.assetClass === "index";
    const common = {
      symbol: entry.key.symbol,
      name: entry.meta.name,
      range: params.range,
      type: params.type,
      resolution: spec.resolution,
      showEma: params.sma && spec.indicatorsAvailable,
      indicatorsAvailable: spec.indicatorsAvailable,
      periodUnit: spec.resolution === "1W" ? ("semanas" as const) : ("ruedas" as const),
      volumeAvailable: !isIndex,
      rangeLabel: spec.label,
      currencyAvailable: convertible,
    };
    // Solo el índice convertido lleva el rótulo; una acción en USD ya dice "USD CCL".
    const conversionLabel = isIndex ? INDEX_USD_LABEL : null;

    if (params.currency === "usd" && convertible) {
      const fine = await fineSeries(entry, spec);
      const conv = convertToUsd(fine.points, cclPoints, sessionOpenOf);
      if (conv.points.length > 0) {
        const isWeekly = spec.resolution === "1W";
        const converted = isWeekly ? weekly(conv.points) : conv.points;
        // Inicio del rango con la serie nativa: las ruedas sin CCL dentro de él son las omitidas.
        const native = isWeekly ? weekly(fine.points) : fine.points;
        // Una rueda (o semana) omitida corta la serie: los indicadores se reinician después.
        const breaks = breaksAfterDrops(
          native.map((p) => p.t),
          converted.map((p) => p.t),
        );
        const points = windowed(converted, spec, breaks);
        const firstT = points[0]?.t ?? "";
        const nativeStart = native[Math.max(0, native.length - spec.points)]?.t ?? firstT;
        const windowStart = nativeStart < firstT ? nativeStart : firstT;
        const dropped =
          fine.points.filter((p) => p.t >= windowStart).length - conv.points.filter((p) => p.t >= windowStart).length;
        const used = conv.rates.filter((_, i) => (conv.points[i]?.t ?? "") >= firstT);
        const lastPointFromQuote =
          fine.fromQuote && points.length > 0 && conv.points.at(-1)?.t === fine.points.at(-1)?.t;
        return {
          ...common,
          currencyLabel: USD_CCL_LABEL,
          conversionLabel,
          points,
          ...change(points[0]?.c, points[points.length - 1]?.c),
          lastPointFromQuote,
          currency: "usd",
          priceDecimals: priceDecimalsFor(points),
          macdDecimals: macdDecimalsFor(points),
          indicatorNote: indicatorNote(points, spec, common.periodUnit),
          currencyReason: null,
          conversionNote: conversionNote(used, lastPointFromQuote, dropped),
        };
      }
      const native = await nativeSeries(entry, spec);
      return nativeChart(native, NO_CCL_REASON);
    }

    const native = await nativeSeries(entry, spec);
    return nativeChart(
      native,
      convertible ? null : `Cotiza en ${entry.row.currencyLabel}: no se convierte a ${USD_CCL_LABEL}.`,
    );

    function nativeChart(series: DailySeries, currencyReason: string | null): ChartModel {
      const points = windowed(series.points, spec);
      return {
        ...common,
        currencyLabel: entry.row.currencyLabel,
        conversionLabel: null,
        points,
        ...change(points[0]?.c, points[points.length - 1]?.c),
        lastPointFromQuote: series.fromQuote && points.length > 0,
        currency: "ars",
        priceDecimals: 2,
        macdDecimals: macdDecimalsFor(points),
        indicatorNote: indicatorNote(points, spec, common.periodUnit),
        currencyReason,
        conversionNote: null,
      };
    }
  }

  function conversionNote(used: readonly DatedValue[], fromQuote: boolean, dropped: number): string {
    const first = used[0];
    const last = used[used.length - 1];
    let note = "Precios divididos por el CCL del cierre anterior a cada rueda, el último disponible al abrir.";
    if (first && last) note += ` CCL usados: del ${closeLabel(first)} al ${closeLabel(last)}.`;
    if (fromQuote && last) {
      note += ` La rueda en curso (${formatDateTimeLocal(asOfUtc)}) usa el CCL del ${closeLabel(last)}, el último publicado.`;
    }
    note += " El volumen no se convierte.";
    if (dropped === 1) note += " Se omitió 1 rueda sin un CCL publicado antes.";
    else if (dropped > 1) note += ` Se omitieron ${String(dropped)} ruedas sin un CCL publicado antes.`;
    return note;
  }

  // ---------- Paneles ----------

  async function buildInsightsModel(usd: boolean): Promise<InsightsModel> {
    const [sel, idx] = await Promise.all([daily(selectedEntry), daily(indexOrSelected)]);
    // En USD, cada rueda de las dos series se convierte con la misma regla que el gráfico.
    const toUsdIf = (entry: Entry, points: Ohlcv[]): Ohlcv[] =>
      usd && entry.key.tradingCurrency === "ARS" ? convertToUsd(points, cclPoints, sessionOpenOf).points : points;
    const selPoints = toUsdIf(selectedEntry, sel.points);
    const idxPoints = toUsdIf(indexOrSelected, idx.points);
    const indexByT = new Map(idxPoints.map((p) => [p.t, p.c]));
    const aligned = selPoints.filter((p) => indexByT.has(p.t)).slice(-INSIGHT_SESSIONS);
    const isIndex = selectedEntry.meta.assetClass === "index";
    const result = buildInsights({
      closes: aligned.map((p) => p.c),
      volumes: aligned.map((p) => p.v),
      indexCloses: aligned.map((p) => indexByT.get(p.t) ?? p.c),
      isIndex,
      hasVolume: !isIndex,
      currencyLabel: usd ? USD_CCL_LABEL : selectedEntry.row.currencyLabel,
      // En USD, 4 cifras significativas: DEMOALFA vale unos 0,12 USD CCL (TAREA-08).
      priceDecimals: usd ? significantDecimals(aligned.map((p) => p.c)) : 2,
    });
    const limitations = usd ? [...result.limitations, USD_INSIGHTS_LIMITATION] : result.limitations;
    return { symbol: selectedEntry.key.symbol, cards: result.cards, limitations };
  }

  async function buildComparator(): Promise<ComparatorModel> {
    const indexSymbol = indexEntry?.key.symbol;
    const firstOther = entries.find((e) => e.meta.assetClass !== "index");
    let chosen = params.compare.filter((s) => s !== indexSymbol && bySymbol.has(s)).slice(0, 3);
    // Sin elección en la URL se usa el seleccionado; con «comparar=ninguna» queda solo el índice.
    if (chosen.length === 0 && !params.compareNone) {
      const fallback = selectedEntry.meta.assetClass === "index" ? firstOther : selectedEntry;
      chosen = fallback ? [fallback.key.symbol] : [];
    }
    const members = [
      ...(indexEntry ? [{ entry: indexEntry, isIndex: true }] : []),
      ...chosen.flatMap((s) => {
        const e = bySymbol.get(s);
        return e ? [{ entry: e, isIndex: false }] : [];
      }),
    ];
    const dailies = await Promise.all(members.map((m) => daily(m.entry)));

    // Fechas comunes a todas las series, las últimas 252 ruedas más la rueda de referencia.
    const counts = new Map<string, number>();
    for (const d of dailies) {
      for (const p of d.points) counts.set(p.t, (counts.get(p.t) ?? 0) + 1);
    }
    const dates = [...counts.entries()]
      .filter(([, n]) => n === dailies.length)
      .map(([t]) => t)
      .sort()
      .slice(-(COMPARATOR_SESSIONS + 1));
    const dateSet = new Set(dates);

    let colorIndex = 0;
    const series: ComparatorSeries[] = members.map((m, i) => {
      const pts = (dailies[i]?.points ?? []).filter((p) => dateSet.has(p.t));
      const values = rebase100(pts.map((p) => p.c));
      const color = (m.isIndex ? 0 : Math.min(3, ++colorIndex)) as 0 | 1 | 2 | 3;
      return {
        symbol: m.entry.key.symbol,
        points: pts.map((p, j) => ({ t: p.t, v: values[j] ?? 100 })),
        isIndex: m.isIndex,
        colorIndex: color,
        last: values[values.length - 1] ?? 100,
      };
    });

    return {
      fromUtc: dates[0] ?? asOfUtc,
      toUtc: dates[dates.length - 1] ?? asOfUtc,
      series,
      selectable: entries.filter((e) => e.meta.assetClass !== "index").map((e) => e.key.symbol),
      selected: chosen,
      note: COMPARATOR_NOTE,
    };
  }

  function buildHeatmap(): HeatmapModel {
    const excluded: { symbol: string; reason: string }[] = [];
    const candidates: InstrumentRow[] = [];
    for (const row of rows) {
      if (row.assetClass === "index") {
        excluded.push({ symbol: row.symbol, reason: "Índice: no tiene monto operado" });
      } else if (row.tradingCurrency !== "ARS") {
        excluded.push({
          symbol: row.symbol,
          reason: `Cotiza en ${row.currencyLabel}: no se suma con montos en ARS sin un tipo de cambio en el contrato`,
        });
      } else if (row.turnover === null || row.turnover <= 0) {
        excluded.push({ symbol: row.symbol, reason: "Sin monto operado en el día" });
      } else {
        candidates.push(row);
      }
    }
    const weighted = candidates
      .map((r) => ({ row: r, weight: r.turnover ?? 0 }))
      .sort((a, b) => b.weight - a.weight || a.row.symbol.localeCompare(b.row.symbol));
    const rects = new Map(
      squarify(weighted.map((w) => ({ id: w.row.symbol, weight: w.weight }))).map((r) => [r.id, r]),
    );
    const tiles: HeatTile[] = weighted.flatMap(({ row, weight }) => {
      const r = rects.get(row.symbol);
      if (!r) return [];
      const color = heatColor(row.changePct);
      return [
        {
          symbol: row.symbol,
          name: row.name,
          changePct: row.changePct,
          turnover: weight,
          x: r.x,
          y: r.y,
          w: r.w,
          h: r.h,
          fill: color.fill,
          textFill: color.text,
        },
      ];
    });
    return { currency: "ARS", tiles, excluded, weightingNote: HEATMAP_WEIGHTING_NOTE };
  }

  // ---------- Dólares, riesgo país y cinta ----------

  /** Último cierre de la serie con su fecha real. Sin cierres: todo null, nunca 0. */
  function referenceQuote(id: ReferenceSeriesId): ReferenceQuote {
    const spec = REFERENCE_SPECS[id];
    const points = seriesOf(id);
    const last = points.at(-1);
    const previous = points.at(-2);
    // La brecha usa el oficial del mismo día; si ese día no está, no hay brecha.
    const official = last ? officialByDate.get(last.dateLocal) : undefined;
    const hasGap = id !== "fx_official" && id !== "country_risk";
    return {
      seriesId: id,
      label: spec.label,
      name: seriesMetas.find((m) => m.seriesId === id)?.name ?? spec.label,
      unitLabel: spec.unitLabel,
      value: last?.value ?? null,
      dateLocal: last?.dateLocal ?? null,
      dateLabel: last ? closeLabel(last) : "sin cierres publicados",
      previous: previous?.value ?? null,
      ...change(previous?.value, last?.value),
      gapPct: hasGap ? gapPct(last?.value, official) : null,
      spark: points.slice(-spec.spark).map((p) => p.value),
      demoFunctionLabel: DEMO_FUNCTION_SERIES.has(id) ? DEMO_FUNCTION_LABEL : null,
    };
  }

  function buildCountryRisk(quote: ReferenceQuote): CountryRiskModel {
    const points = seriesOf("country_risk");
    const byDate = new Map(points.map((p) => [p.dateLocal, p]));
    const dated = (p: DatedPoint | null): DatedValueLabel | null => {
      const source = p ? byDate.get(p.dateLocal) : undefined;
      return source ? { value: source.value, dateLabel: closeLabel(source) } : null;
    };
    const stats = countryRiskStats(points, COUNTRY_RISK_WINDOW);
    return {
      quote,
      yearAgo: dated(stats.windowAgo),
      min: dated(stats.min),
      max: dated(stats.max),
      note: COUNTRY_RISK_NOTE,
    };
  }

  function buildReferences(): TickerReference[] {
    const closeItem = (id: "fx_ccl" | "fx_mep" | "country_risk", unitLabel: string): TickerReference => {
      const q = quoteOf(id);
      return {
        id,
        label: q.label,
        value: q.value,
        unitLabel,
        changePct: q.changePct,
        dateLabel: q.dateLabel,
        demoFunctionLabel: q.demoFunctionLabel,
      };
    };
    const items = [closeItem("fx_ccl", "ARS"), closeItem("fx_mep", "ARS"), closeItem("country_risk", "pb")];
    if (indexEntry) {
      // La cotización de la rueda en curso con el CCL disponible al abrirla; la anterior, con el de la suya.
      const cclRef = latestAtOrBefore(cclPoints, refDay + SESSION_OPEN_MS);
      const cclPrev = latestAtOrBefore(cclPoints, weekdaysBack(refDay, 1) + SESSION_OPEN_MS);
      const value = toUsd(indexEntry.quote.last, cclRef?.value);
      const previous = toUsd(indexEntry.quote.prevClose, cclPrev?.value);
      const at = formatDateTimeLocal(asOfUtc);
      items.push({
        id: "index_usd",
        label: INDEX_USD_LABEL,
        value,
        unitLabel: USD_CCL_LABEL,
        changePct: value !== null && previous !== null && previous > 0 ? (value / previous - 1) * 100 : null,
        dateLabel: cclRef ? `${at} con CCL del ${closeLabel(cclRef)}` : `${at}, sin un CCL publicado antes`,
        demoFunctionLabel: null,
      });
    }
    return items;
  }

  // ---------- Sectores y ADR ----------

  function buildSectors(): SectorsModel {
    const items = entries.flatMap((e) => {
      const sector = e.meta.sector;
      if (!sector) return [];
      return [
        {
          sectorId: sector.sectorId,
          name: sector.name,
          symbol: e.key.symbol,
          changePct: e.row.changePct,
          // Solo se suman montos en ARS.
          turnover: e.key.tradingCurrency === "ARS" ? e.row.turnover : null,
        },
      ];
    });
    return {
      rows: sectorChanges(items),
      currency: "ARS",
      weightingNote: SECTORS_WEIGHTING_NOTE,
      dateLabel: `${formatDateTimeLocal(asOfUtc)} (rueda en curso)`,
      limitation: SECTORS_LIMITATION,
    };
  }

  async function buildAdrs(): Promise<AdrModel> {
    const adrQuotes = adrKeys.length > 0 ? await provider.getQuotes([...adrKeys]) : [];
    adrQuotes.forEach((q) => {
      receive(q.provenance, `cotización de ${q.key.symbol}`);
    });
    const byId = new Map(entries.map((e) => [e.key.instrumentId, e]));
    const base = adrKeys.map((key, i) => {
      const meta = metaById.get(key.instrumentId);
      const quote = adrQuotes[i];
      const adr = meta?.adr;
      const local = adr ? byId.get(adr.localInstrumentId) : undefined;
      if (!meta || !quote || !adr || !local) throw new Error(`Falta el ADR ${key.symbol} o su acción local.`);
      // Solo se comparan precios del mismo instante.
      const sameInstant = quote.provenance.eventAtUtc === local.quote.provenance.eventAtUtc;
      const adrPrice = sameInstant ? quote.last : null;
      const localPrice = sameInstant ? local.quote.last : null;
      return {
        key,
        meta,
        ratio: adr.ratio,
        local,
        adrPrice,
        localPrice,
        implied: impliedCcl(localPrice, adr.ratio, adrPrice),
      };
    });
    const { average, deviationsPct } = adrDeviations(base.map((b) => b.implied));
    const rows: AdrRow[] = base.map((b, i) => {
      const deviationPct = deviationsPct[i] ?? null;
      const reading = adrReading(deviationPct);
      return {
        adrSymbol: b.key.symbol,
        adrName: b.meta.name,
        localSymbol: b.local.key.symbol,
        ratio: b.ratio,
        adrPrice: b.adrPrice,
        localPrice: b.localPrice,
        impliedCcl: b.implied,
        deviationPct,
        reading,
        readingLabel: reading ? ADR_READING_LABELS[reading] : "Sin datos",
        href: hrefFor(params, { symbol: b.local.key.symbol }),
      };
    });
    const lastCcl = cclPoints[cclPoints.length - 1];
    return {
      rows,
      averageImplied: average,
      atLabel: `${formatDateTimeLocal(asOfUtc)} (Buenos Aires)`,
      publishedCcl: lastCcl ? { value: lastCcl.value, dateLabel: closeLabel(lastCcl) } : null,
      formula: ADR_FORMULA,
      thresholdLabel: ADR_THRESHOLD_LABEL,
      note: ADR_NOTE,
      costsNote: ADR_COSTS_NOTE,
    };
  }
}
