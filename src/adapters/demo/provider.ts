/**
 * Implementación de `MarketDataProvider` y de `ReferenceDataProvider` para el modo DEMO.
 *
 * Cada instancia guarda en memoria la serie diaria de cada instrumento y el resumen OHLCV de los días
 * ya calculados. La caché no cambia ningún resultado: solo evita recalcular.
 */
import type {
  AssetClass,
  Bar,
  DataProvenance,
  InstrumentKey,
  InstrumentMeta,
  MarketDataProvider,
  Quote,
  ReferenceDataProvider,
  ReferencePoint,
  ReferenceSeriesId,
  ReferenceSeriesMeta,
  Resolution,
} from "../../domain/contracts.ts";
import {
  businessDayLabel,
  completeSlotCount,
  DAY_MS,
  EPOCH_ISO,
  EPOCH_MS,
  firstSlotAtOrAfter,
  isoFromMs,
  MINUTES_PER_SESSION,
  parseIsoUtc,
  parseLocalDate,
  SESSION_MS,
  sessionOpenMs,
  SLOT_SPECS,
  slotStartMs,
} from "./calendar.ts";
import {
  DEMO_DATASET_VERSION,
  DEMO_MAX_AS_OF_UTC,
  DEMO_MAX_BARS,
  DEMO_MAX_REFERENCE_POINTS,
  DEMO_PROVIDER_ID,
} from "./constants.ts";
import { aggregate, computeDay, DailySeries, deriveDayBars, round2 } from "./generator.ts";
import type { DayBars, DaySummary } from "./generator.ts";
import { cloneKey, cloneMeta, demoInstruments, findInstrument } from "./instruments.ts";
import type { DemoInstrument } from "./instruments.ts";
import { AdrBasis, isReferenceSeriesId, REFERENCE_SERIES, ReferenceSeries } from "./reference.ts";

/** Lo que devuelve `createDemoProvider`: instrumentos y series de referencia, sobre los mismos datos de base. */
export type DemoProvider = MarketDataProvider & ReferenceDataProvider;

export interface DemoProviderOptions {
  /** Entero entre 0 y 4294967295. */
  seed: number;
  /** "Ahora" del dataset, en ISO UTC con Z. */
  asOfUtc: string;
}

const MAX_SEED = 4294967295;
const MAX_AS_OF_MS = Date.parse(DEMO_MAX_AS_OF_UTC);
const RESOLUTIONS: readonly Resolution[] = ["1m", "5m", "1D", "1W"];

/** Ejecuta `work` y entrega su resultado o su error como promesa (nunca lanza en forma sincrónica). */
function settle<T>(work: () => T): Promise<T> {
  try {
    return Promise.resolve(work());
  } catch (error) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

function isResolution(value: unknown): value is Resolution {
  return typeof value === "string" && (RESOLUTIONS as readonly string[]).includes(value);
}

interface InstrumentState {
  series: DailySeries;
  summaries: Map<number, DaySummary>;
}

export function createDemoProvider(options: DemoProviderOptions): DemoProvider {
  const { seed, asOfUtc } = options;
  if (typeof seed !== "number" || !Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) {
    throw new RangeError("seed debe ser un entero entre 0 y 4294967295.");
  }
  const asOfMs = parseIsoUtc(asOfUtc, "asOfUtc");
  if (asOfMs < EPOCH_MS) {
    throw new RangeError("asOfUtc no puede ser anterior a DEMO_EPOCH_UTC.");
  }
  if (asOfMs >= MAX_AS_OF_MS) {
    throw new RangeError("asOfUtc debe ser anterior a DEMO_MAX_AS_OF_UTC (2100-01-01T00:00:00.000Z).");
  }
  const asOf = isoFromMs(asOfMs);
  const datasetVersion = `${DEMO_DATASET_VERSION}+seed.${String(seed)}`;

  const provenance = (): DataProvenance => ({
    mode: "DEMO",
    synthetic: true,
    provider: DEMO_PROVIDER_ID,
    eventAtUtc: asOf,
    receivedAtUtc: asOf,
    publishedAtUtc: asOf,
    delay: { kind: "none" },
    quality: "ok",
    datasetVersion,
  });

  const states = new Map<string, InstrumentState>();
  const stateOf = (instrument: DemoInstrument): InstrumentState => {
    const id = instrument.meta.instrumentId;
    let state = states.get(id);
    if (state === undefined) {
      state = { series: new DailySeries(seed, id, instrument.params), summaries: new Map() };
      states.set(id, state);
    }
    return state;
  };

  const reference = new ReferenceSeries(seed);
  const bases = new Map<string, AdrBasis>();
  const basisOf = (id: string): AdrBasis => {
    let basis = bases.get(id);
    if (basis === undefined) {
      basis = new AdrBasis(seed, id);
      bases.set(id, basis);
    }
    return basis;
  };
  const byId = new Map(demoInstruments().map((instrument) => [instrument.meta.instrumentId, instrument]));

  // Último día calculado al minuto: las barras de 1m y 5m suelen pedirse en días consecutivos.
  let lastDay: { id: string; day: number; bars: DayBars } | null = null;
  const dayBars = (instrument: DemoInstrument, day: number): DayBars => {
    const id = instrument.meta.instrumentId;
    if (lastDay?.id === id && lastDay.day === day) return lastDay.bars;
    let bars: DayBars;
    const adr = instrument.meta.adr;
    if (adr === undefined) {
      const { open, close } = stateOf(instrument).series.day(day);
      bars = computeDay(seed, id, instrument.params, day, open, close);
    } else {
      // ADR: paridad con la acción local al CCL del mismo día, más una diferencia propia. El precio del ADR y
      // el de la local son del mismo minuto. El CCL del día en curso se usa acá, pero no se publica hasta el cierre.
      const local = byId.get(adr.localInstrumentId);
      if (local === undefined) throw new RangeError(`ADR sin acción local: ${id}`);
      const factor = (adr.ratio / reference.value("fx_ccl", day)) * Math.exp(basisOf(id).at(day));
      bars = deriveDayBars(dayBars(local, day), factor, adr.ratio);
    }
    lastDay = { id, day, bars };
    return bars;
  };
  const daySummary = (instrument: DemoInstrument, day: number): DaySummary => {
    const { summaries } = stateOf(instrument);
    let summary = summaries.get(day);
    if (summary === undefined) {
      summary = aggregate(dayBars(instrument, day), 0, MINUTES_PER_SESSION);
      summaries.set(day, summary);
    }
    return summary;
  };

  const summaryForSlot = (instrument: DemoInstrument, resolution: Resolution, slot: number): DaySummary => {
    switch (resolution) {
      case "1m": {
        const day = Math.floor(slot / MINUTES_PER_SESSION);
        const minute = slot - day * MINUTES_PER_SESSION;
        return aggregate(dayBars(instrument, day), minute, minute + 1);
      }
      case "5m": {
        const perDay = MINUTES_PER_SESSION / 5;
        const day = Math.floor(slot / perDay);
        const minute = (slot - day * perDay) * 5;
        return aggregate(dayBars(instrument, day), minute, minute + 5);
      }
      case "1D":
        return daySummary(instrument, slot);
      case "1W": {
        const first = daySummary(instrument, slot * 5);
        const week: DaySummary = { ...first };
        for (let day = slot * 5 + 1; day < slot * 5 + 5; day++) {
          const next = daySummary(instrument, day);
          week.h = Math.max(week.h, next.h);
          week.l = Math.min(week.l, next.l);
          week.c = next.c;
          week.v += next.v;
        }
        return week;
      }
    }
  };

  const getBars = (key: InstrumentKey, resolution: Resolution, fromUtc: string, toUtc: string) => {
    const instrument = findInstrument(key);
    if (!isResolution(resolution)) {
      throw new RangeError(`Resolución no soportada: ${String(resolution)}`);
    }
    const fromMs = parseIsoUtc(fromUtc, "fromUtc");
    const toMs = parseIsoUtc(toUtc, "toUtc");
    if (fromMs > toMs) {
      throw new RangeError("fromUtc no puede ser posterior a toUtc.");
    }
    const spec = SLOT_SPECS[resolution];
    const first = firstSlotAtOrAfter(spec, fromMs);
    const end = Math.min(firstSlotAtOrAfter(spec, toMs), completeSlotCount(spec, asOfMs));
    const count = Math.max(0, end - first);
    if (count > DEMO_MAX_BARS) {
      throw new RangeError(`El rango pedido tiene ${String(count)} barras; el máximo es ${String(DEMO_MAX_BARS)}.`);
    }
    const id = instrument.meta.instrumentId;
    const bars: Bar[] = [];
    for (let slot = first; slot < end; slot++) {
      const startUtc = isoFromMs(slotStartMs(spec, slot));
      const { o, h, l, c, v } = summaryForSlot(instrument, resolution, slot);
      bars.push({ barId: `${id}:${resolution}:${startUtc}`, startUtc, o, h, l, c, v });
    }
    return { bars, provenance: provenance() };
  };

  const quoteFor = (key: InstrumentKey): Quote => {
    const instrument = findInstrument(key);
    const minutes = completeSlotCount(SLOT_SPECS["1m"], asOfMs);
    const base: Quote = {
      key: cloneKey(instrument),
      last: null,
      bid: null,
      ask: null,
      bidSize: null,
      askSize: null,
      open: null,
      high: null,
      low: null,
      prevClose: null,
      volume: null,
      turnover: null,
      provenance: provenance(),
    };
    // Sin ninguna barra de 1m completa todavía (asOfUtc antes de las 14:01 UTC del primer día) no hay día D.
    if (minutes === 0) return base;

    const lastSlot = minutes - 1;
    const day = Math.floor(lastSlot / MINUTES_PER_SESSION);
    const minute = lastSlot - day * MINUTES_PER_SESSION;
    const bars = dayBars(instrument, day);
    const sofar = aggregate(bars, 0, minute + 1);
    const prevClose = day > 0 ? daySummary(instrument, day - 1).c : null;
    // daySummary puede recalcular otro día: se vuelven a leer las barras de D.
    const current = dayBars(instrument, day);
    const last = current.c[minute] ?? sofar.c;

    const quote: Quote = { ...base, last, open: sofar.o, high: sofar.h, low: sofar.l, prevClose };
    if (!instrument.params.tradable) return quote;

    let turnover = 0;
    for (let m = 0; m <= minute; m++) {
      turnover += (current.v[m] ?? 0) * (current.c[m] ?? 0);
    }
    const halfSpread = Math.max(0.01, round2((last * instrument.params.spreadBps) / 20000));
    const bid = Math.max(0.01, round2(last - halfSpread));
    const rawAsk = round2(last + halfSpread);
    const ask = rawAsk > bid ? rawAsk : round2(bid + 0.01);
    const sizeBase = (current.v[minute] ?? 0) + instrument.params.minuteVolume;
    return {
      ...quote,
      bid,
      ask,
      bidSize: Math.max(1, Math.round(sizeBase * current.bidSizeFactor)),
      askSize: Math.max(1, Math.round(sizeBase * current.askSizeFactor)),
      volume: sofar.v,
      turnover: round2(turnover),
    };
  };

  const referenceMetas: ReferenceSeriesMeta[] = REFERENCE_SERIES.map((s) => ({
    ...s,
    frequency: "1D",
    metadataVersion: "1.0.0",
    validFromUtc: EPOCH_ISO,
  }));

  const getReferenceSeries = (seriesId: ReferenceSeriesId, fromDateLocal: string, toDateLocal: string) => {
    if (!isReferenceSeriesId(seriesId)) {
      throw new RangeError(`Serie de referencia desconocida: ${String(seriesId)}`);
    }
    parseLocalDate(fromDateLocal);
    parseLocalDate(toDateLocal);
    if (fromDateLocal > toDateLocal) {
      throw new RangeError("fromDateLocal no puede ser posterior a toDateLocal.");
    }
    const spec = SLOT_SPECS["1D"];
    const first = firstSlotAtOrAfter(spec, Date.parse(`${fromDateLocal}T00:00:00.000Z`));
    // Hasta el final de `toDateLocal`, incluido, y solo días con la sesión ya cerrada en asOfUtc.
    const toEnd = Date.parse(`${toDateLocal}T00:00:00.000Z`) + DAY_MS;
    const end = Math.min(firstSlotAtOrAfter(spec, toEnd), completeSlotCount(spec, asOfMs));
    const count = Math.max(0, end - first);
    if (count > DEMO_MAX_REFERENCE_POINTS) {
      throw new RangeError(
        `El rango pedido tiene ${String(count)} días; el máximo es ${String(DEMO_MAX_REFERENCE_POINTS)}.`,
      );
    }
    const points: ReferencePoint[] = [];
    for (let day = first; day < end; day++) {
      points.push({
        dateLocal: businessDayLabel(day),
        atUtc: isoFromMs(sessionOpenMs(day) + SESSION_MS),
        value: reference.value(seriesId, day),
      });
    }
    return { points, provenance: provenance() };
  };

  return {
    mode: "DEMO",
    capabilities: () => ({ resolutions: [...RESOLUTIONS], realtime: false }),
    listInstruments: (filter: { assetClass?: AssetClass }) =>
      settle((): InstrumentMeta[] =>
        demoInstruments()
          .filter((instrument) => filter.assetClass === undefined || instrument.meta.assetClass === filter.assetClass)
          .map(cloneMeta),
      ),
    getQuotes: (keys: InstrumentKey[]) => settle(() => keys.map(quoteFor)),
    getBars: (key, resolution, fromUtc, toUtc) => settle(() => getBars(key, resolution, fromUtc, toUtc)),
    getSession: (dateLocal: string) =>
      settle(() => {
        const weekday = parseLocalDate(dateLocal);
        return {
          open: weekday >= 1 && weekday <= 5,
          opensAtUtc: `${dateLocal}T14:00:00.000Z`,
          closesAtUtc: `${dateLocal}T20:00:00.000Z`,
          timezone: "America/Argentina/Buenos_Aires" as const,
          provenance: provenance(),
        };
      }),
    listReferenceSeries: () => settle(() => referenceMetas.map((meta) => ({ ...meta }))),
    getReferenceSeries: (seriesId, fromDateLocal, toDateLocal) =>
      settle(() => getReferenceSeries(seriesId, fromDateLocal, toDateLocal)),
  };
}

/**
 * Una clave por instrumento, en el mismo orden que listInstruments({}): primero los diez locales y después
 * los tres ADR. No depende de la semilla.
 */
export function demoInstrumentKeys(): InstrumentKey[] {
  return demoInstruments().map(cloneKey);
}
