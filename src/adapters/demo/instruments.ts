/**
 * Universo fijo del proveedor DEMO: diez instrumentos locales ficticios y tres ADR ficticios (TAREA-07).
 *
 * Ningún símbolo, nombre, emisor, sector ni subyacente es real. Todo `symbol` empieza con `DEMO`,
 * todo `instrumentId` con `demo-` y todo `name` termina en "(sintético)".
 * El universo no depende de la semilla. Los diez locales van primero y en su orden de B1.
 */
import type { InstrumentKey, InstrumentMeta } from "../../domain/contracts.ts";
import { INSTRUMENT_KEY_FIELDS } from "../../domain/instrument-key.ts";
import { EPOCH_ISO } from "./calendar.ts";

const METADATA_VERSION = "1.0.0";

/** Parámetros del generador para un instrumento. */
export interface GeneratorParams {
  /** Precio de partida del paseo aleatorio, el día anterior a DEMO_EPOCH_UTC. */
  basePrice: number;
  /** Volatilidad diaria del logaritmo del precio (cierre contra cierre). */
  dailyVol: number;
  /** Volatilidad del salto de apertura contra el cierre anterior. */
  gapVol: number;
  /** Amplitud de las mechas de cada minuto, en múltiplos del desvío por minuto. */
  wick: number;
  /** Volumen medio por minuto (0 en índices). */
  minuteVolume: number;
  /** Diferencia entre punta compradora y vendedora, en puntos básicos del último precio. */
  spreadBps: number;
  /** false en índices: sin puntas, tamaños, volumen ni monto. */
  tradable: boolean;
}

/** Sectores sintéticos (TAREA-07): solo en acciones y CEDEARs. */
const SECTOR_FINANZAS = { sectorId: "demo-finanzas", name: "Finanzas (sintético)" };
const SECTOR_ENERGIA = { sectorId: "demo-energia", name: "Energía (sintético)" };
const SECTOR_TECNOLOGIA = { sectorId: "demo-tecnologia", name: "Tecnología (sintético)" };

const RATIO_SOURCE = "Tabla de ratios del dataset sintético jmg-demo";

/**
 * Parámetros de un ADR. Su precio se deriva de la acción local (ver provider.ts): del generador
 * solo usa `minuteVolume` (tamaño de las puntas), `spreadBps` y `tradable`.
 */
const adrParams = (minuteVolume: number): GeneratorParams => ({
  basePrice: 0,
  dailyVol: 0,
  gapVol: 0,
  wick: 0,
  minuteVolume,
  spreadBps: 15,
  tradable: true,
});

export interface DemoInstrument {
  meta: InstrumentMeta;
  key: InstrumentKey;
  params: GeneratorParams;
}

const equity = (minuteVolume: number): Pick<GeneratorParams, "wick" | "minuteVolume" | "spreadBps" | "tradable"> => ({
  wick: 0.8,
  minuteVolume,
  spreadBps: 20,
  tradable: true,
});

const DEMO_INSTRUMENTS: readonly DemoInstrument[] = [
  {
    meta: {
      instrumentId: "demo-alfa",
      assetClass: "equity",
      name: "Acción Demo Alfa (sintético)",
      metadataVersion: METADATA_VERSION,
      validFromUtc: EPOCH_ISO,
      sector: { ...SECTOR_FINANZAS },
    },
    key: { instrumentId: "demo-alfa", symbol: "DEMOALFA", market: "BYMA", tradingCurrency: "ARS", settlement: "24H" },
    params: { basePrice: 1250, dailyVol: 0.021, gapVol: 0.006, ...equity(1800) },
  },
  {
    meta: {
      instrumentId: "demo-beta",
      assetClass: "equity",
      name: "Acción Demo Beta (sintético)",
      metadataVersion: METADATA_VERSION,
      validFromUtc: EPOCH_ISO,
      sector: { ...SECTOR_ENERGIA },
    },
    key: { instrumentId: "demo-beta", symbol: "DEMOBETA", market: "BYMA", tradingCurrency: "ARS", settlement: "24H" },
    params: { basePrice: 640, dailyVol: 0.024, gapVol: 0.007, ...equity(2400) },
  },
  {
    meta: {
      instrumentId: "demo-gamma",
      assetClass: "equity",
      name: "Acción Demo Gamma (sintético)",
      metadataVersion: METADATA_VERSION,
      validFromUtc: EPOCH_ISO,
      sector: { ...SECTOR_ENERGIA },
    },
    key: { instrumentId: "demo-gamma", symbol: "DEMOGAMMA", market: "BYMA", tradingCurrency: "ARS", settlement: "24H" },
    params: { basePrice: 215, dailyVol: 0.027, gapVol: 0.008, ...equity(3100) },
  },
  {
    meta: {
      instrumentId: "demo-delta-cedear",
      assetClass: "cedear",
      name: "CEDEAR Demo Delta (sintético)",
      metadataVersion: METADATA_VERSION,
      validFromUtc: EPOCH_ISO,
      sector: { ...SECTOR_TECNOLOGIA },
      cedear: {
        underlying: "DEMODELTA-EXT",
        ratio: 10,
        ratioSource: "Tabla de ratios del dataset sintético jmg-demo",
        ratioAsOfUtc: EPOCH_ISO,
      },
    },
    key: {
      instrumentId: "demo-delta-cedear",
      symbol: "DEMODELTAC",
      market: "BYMA",
      tradingCurrency: "ARS",
      settlement: "24H",
    },
    params: {
      basePrice: 4300,
      dailyVol: 0.018,
      gapVol: 0.009,
      wick: 0.8,
      minuteVolume: 900,
      spreadBps: 30,
      tradable: true,
    },
  },
  {
    meta: {
      instrumentId: "demo-epsilon-cedear",
      assetClass: "cedear",
      name: "CEDEAR Demo Épsilon (sintético)",
      metadataVersion: METADATA_VERSION,
      validFromUtc: EPOCH_ISO,
      sector: { ...SECTOR_TECNOLOGIA },
      cedear: {
        underlying: "DEMOEPSILON-EXT",
        ratio: 25,
        ratioSource: "Tabla de ratios del dataset sintético jmg-demo",
        ratioAsOfUtc: EPOCH_ISO,
      },
    },
    key: {
      instrumentId: "demo-epsilon-cedear",
      symbol: "DEMOEPSIC",
      market: "BYMA",
      tradingCurrency: "ARS",
      settlement: "24H",
    },
    params: {
      basePrice: 2150,
      dailyVol: 0.02,
      gapVol: 0.01,
      wick: 0.8,
      minuteVolume: 700,
      spreadBps: 30,
      tradable: true,
    },
  },
  {
    meta: {
      instrumentId: "demo-bono-zeta",
      assetClass: "sovereign_bond",
      name: "Bono Demo Zeta 2031 (sintético)",
      metadataVersion: METADATA_VERSION,
      validFromUtc: EPOCH_ISO,
      bond: {
        maturity: "2031-03-15T00:00:00.000Z",
        couponType: "step_up",
        law: "AR",
        dayCount: "30/360",
        amortization: [
          { dateUtc: "2029-09-15T00:00:00.000Z", percent: 25 },
          { dateUtc: "2030-03-15T00:00:00.000Z", percent: 25 },
          { dateUtc: "2030-09-15T00:00:00.000Z", percent: 25 },
          { dateUtc: "2031-03-15T00:00:00.000Z", percent: 25 },
        ],
      },
    },
    key: {
      instrumentId: "demo-bono-zeta",
      symbol: "DEMOZETA31",
      market: "BYMA",
      tradingCurrency: "ARS",
      settlement: "24H",
    },
    params: {
      basePrice: 72,
      dailyVol: 0.009,
      gapVol: 0.003,
      wick: 0.6,
      minuteVolume: 5000,
      spreadBps: 15,
      tradable: true,
    },
  },
  {
    meta: {
      instrumentId: "demo-bono-eta",
      assetClass: "sovereign_bond",
      name: "Bono Demo Eta 2036 (sintético)",
      metadataVersion: METADATA_VERSION,
      validFromUtc: EPOCH_ISO,
      bond: {
        maturity: "2036-11-20T00:00:00.000Z",
        couponType: "fixed",
        law: "NY",
        dayCount: "30/360",
        amortization: [{ dateUtc: "2036-11-20T00:00:00.000Z", percent: 100 }],
      },
    },
    key: {
      instrumentId: "demo-bono-eta",
      symbol: "DEMOETA36D",
      market: "BYMA",
      tradingCurrency: "USD",
      fxVenue: "MEP",
      settlement: "24H",
    },
    params: {
      basePrice: 58,
      dailyVol: 0.011,
      gapVol: 0.004,
      wick: 0.6,
      minuteVolume: 3500,
      spreadBps: 20,
      tradable: true,
    },
  },
  {
    meta: {
      instrumentId: "demo-on-theta",
      assetClass: "corporate_bond",
      name: "Obligación Negociable Demo Theta 2028 (sintético)",
      metadataVersion: METADATA_VERSION,
      validFromUtc: EPOCH_ISO,
      bond: {
        maturity: "2028-05-10T00:00:00.000Z",
        couponType: "zero",
        law: "NY",
        dayCount: "ACT/365",
        amortization: [{ dateUtc: "2028-05-10T00:00:00.000Z", percent: 100 }],
      },
    },
    key: {
      instrumentId: "demo-on-theta",
      symbol: "DEMOTHETA28",
      market: "BYMA",
      tradingCurrency: "USD",
      fxVenue: "CCL",
      settlement: "24H",
    },
    params: {
      basePrice: 94,
      dailyVol: 0.006,
      gapVol: 0.002,
      wick: 0.6,
      minuteVolume: 1200,
      spreadBps: 25,
      tradable: true,
    },
  },
  {
    meta: {
      instrumentId: "demo-opcion-kappa",
      assetClass: "option",
      name: "Opción Demo Kappa sobre DEMOALFA (sintético)",
      metadataVersion: METADATA_VERSION,
      validFromUtc: EPOCH_ISO,
      option: { underlying: "DEMOALFA", strike: 1500, expiryUtc: "2026-12-18T20:00:00.000Z", kind: "call" },
    },
    key: {
      instrumentId: "demo-opcion-kappa",
      symbol: "DEMOALFAC1500",
      market: "BYMA",
      tradingCurrency: "ARS",
      settlement: "24H",
    },
    params: {
      basePrice: 95,
      dailyVol: 0.045,
      gapVol: 0.015,
      wick: 1,
      minuteVolume: 300,
      spreadBps: 80,
      tradable: true,
    },
  },
  {
    meta: {
      instrumentId: "demo-indice-panel",
      assetClass: "index",
      name: "Índice Demo (sintético)",
      metadataVersion: METADATA_VERSION,
      validFromUtc: EPOCH_ISO,
    },
    key: {
      instrumentId: "demo-indice-panel",
      symbol: "DEMOINDICE",
      market: "BYMA",
      tradingCurrency: "ARS",
      settlement: "OTHER",
    },
    params: {
      basePrice: 10000,
      dailyVol: 0.016,
      gapVol: 0.004,
      wick: 0.5,
      minuteVolume: 0,
      spreadBps: 0,
      tradable: false,
    },
  },
  {
    meta: {
      instrumentId: "demo-alfa-adr",
      assetClass: "adr",
      name: "ADR Demo Alfa (sintético)",
      metadataVersion: METADATA_VERSION,
      validFromUtc: EPOCH_ISO,
      adr: { localInstrumentId: "demo-alfa", ratio: 100, ratioSource: RATIO_SOURCE, ratioAsOfUtc: EPOCH_ISO },
    },
    key: {
      instrumentId: "demo-alfa-adr",
      symbol: "DEMOALFAADR",
      market: "EXTERIOR",
      tradingCurrency: "USD",
      settlement: "OTHER",
    },
    params: adrParams(18),
  },
  {
    meta: {
      instrumentId: "demo-beta-adr",
      assetClass: "adr",
      name: "ADR Demo Beta (sintético)",
      metadataVersion: METADATA_VERSION,
      validFromUtc: EPOCH_ISO,
      adr: { localInstrumentId: "demo-beta", ratio: 20, ratioSource: RATIO_SOURCE, ratioAsOfUtc: EPOCH_ISO },
    },
    key: {
      instrumentId: "demo-beta-adr",
      symbol: "DEMOBETAADR",
      market: "EXTERIOR",
      tradingCurrency: "USD",
      settlement: "OTHER",
    },
    params: adrParams(120),
  },
  {
    meta: {
      instrumentId: "demo-gamma-adr",
      assetClass: "adr",
      name: "ADR Demo Gamma (sintético)",
      metadataVersion: METADATA_VERSION,
      validFromUtc: EPOCH_ISO,
      adr: { localInstrumentId: "demo-gamma", ratio: 25, ratioSource: RATIO_SOURCE, ratioAsOfUtc: EPOCH_ISO },
    },
    key: {
      instrumentId: "demo-gamma-adr",
      symbol: "DEMOGAMMAADR",
      market: "EXTERIOR",
      tradingCurrency: "USD",
      settlement: "OTHER",
    },
    params: adrParams(124),
  },
];

export function demoInstruments(): readonly DemoInstrument[] {
  return DEMO_INSTRUMENTS;
}

/** Copias nuevas: quien las recibe puede modificarlas sin alterar el universo. */
export function cloneMeta(instrument: DemoInstrument): InstrumentMeta {
  return structuredClone(instrument.meta);
}

export function cloneKey(instrument: DemoInstrument): InstrumentKey {
  return { ...instrument.key };
}

/** Busca el instrumento cuya clave coincide exactamente con `key`. Lanza `RangeError` si no hay ninguno. */
export function findInstrument(key: unknown): DemoInstrument {
  if (typeof key === "object" && key !== null) {
    const candidate = key as Record<string, unknown>;
    const ownKeys = Object.keys(candidate);
    for (const instrument of DEMO_INSTRUMENTS) {
      const expected = instrument.key as unknown as Record<string, unknown>;
      const expectedKeys = Object.keys(expected);
      const sameShape =
        ownKeys.length === expectedKeys.length && expectedKeys.every((field) => Object.hasOwn(candidate, field));
      if (sameShape && INSTRUMENT_KEY_FIELDS.every((field) => candidate[field] === expected[field])) {
        return instrument;
      }
    }
  }
  throw new RangeError("La clave no corresponde a ningún instrumento DEMO.");
}
