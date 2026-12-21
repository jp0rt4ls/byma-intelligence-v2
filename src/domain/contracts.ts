/**
 * Contratos de datos del dominio (solo tipos, sin lógica).
 *
 * Fuente: documento "BYMA Intelligence — Etapa 1 (v2)", sección Contratos de datos.
 * B0 los deja definidos y compilando para que B1 (motor DEMO) y las etapas siguientes
 * se construyan sobre ellos sin reestructurar. No hay implementación acá.
 */

// ---------- Identidad: nunca solo el símbolo ----------
export type TradingCurrency = "ARS" | "USD" | "EUR" | "OTHER";
/** Dónde se liquida un precio en USD. No es una moneda. */
export type FxSettlementVenue = "LOCAL" | "MEP" | "CCL";
export type SettlementCode = "CI" | "24H" | "48H" | "OTHER";
/** "EXTERIOR": ampliación DEMO posterior a Etapa 1 para los ADR, autorizada por Juan en la TAREA-07 (decisión 0010). */
export type Market = "BYMA" | "SENEBI" | "EXTERIOR";

/** Clave única de una cotización: instrumentId + market + tradingCurrency + fxVenue + settlement. */
export interface InstrumentKey {
  instrumentId: string;
  symbol: string;
  market: Market;
  tradingCurrency: TradingCurrency;
  fxVenue?: FxSettlementVenue;
  settlement: SettlementCode;
}

/** "adr": ampliación DEMO posterior a Etapa 1, autorizada por Juan en la TAREA-07 (decisión 0010). */
export type AssetClass =
  "equity" | "cedear" | "sovereign_bond" | "lecap" | "boncap" | "corporate_bond" | "repo" | "option" | "index" | "adr";

export interface AmortizationRow {
  dateUtc: string;
  /** Porcentaje del valor nominal que amortiza en esa fecha. */
  percent: number;
}

export interface InstrumentMeta {
  instrumentId: string;
  assetClass: AssetClass;
  name: string;
  metadataVersion: string;
  validFromUtc: string;
  // Campos solo de su clase: si no aplican, no existen (nunca 0).
  bond?: {
    maturity: string;
    couponType: "fixed" | "step_up" | "zero";
    law: "AR" | "NY";
    dayCount: string;
    amortization: AmortizationRow[];
  };
  cedear?: { underlying: string; ratio: number; ratioSource: string; ratioAsOfUtc: string };
  option?: { underlying: string; strike: number; expiryUtc: string; kind: "call" | "put" };
  // Ampliación DEMO posterior a Etapa 1, autorizada por Juan en la TAREA-07 (decisión 0010).
  /** Solo en `adr`. `ratio`: acciones locales por cada ADR. Un ADR no lleva `fxVenue` en su clave. */
  adr?: { localInstrumentId: string; ratio: number; ratioSource: string; ratioAsOfUtc: string };
  /** Solo en `equity` y `cedear`. */
  sector?: { sectorId: string; name: string };
}

// ---------- Procedencia: todo dato dice de dónde viene ----------
export type DataProvenanceMode = "DEMO" | "DELAYED" | "INSTITUTIONAL";

export interface DataProvenance {
  mode: DataProvenanceMode;
  /** true en DEMO, siempre. */
  synthetic: boolean;
  provider: string;
  eventAtUtc: string;
  receivedAtUtc: string;
  publishedAtUtc: string;
  /** La demora simulada nunca se confunde con una real. */
  delay: { kind: "real"; seconds: number } | { kind: "simulated"; seconds: number } | { kind: "none" };
  quality: "ok" | "stale" | "partial" | "error";
  /** Obligatorio fuera de DEMO. */
  licenseId?: string;
  /** En DEMO: versión del dataset + semilla. */
  datasetVersion: string;
}

export interface Quote {
  key: InstrumentKey;
  last: number | null;
  bid: number | null;
  ask: number | null;
  bidSize: number | null;
  askSize: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  prevClose: number | null;
  volume: number | null;
  turnover: number | null;
  provenance: DataProvenance;
}

export interface Bar {
  barId: string;
  startUtc: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export type Resolution = "1m" | "5m" | "1D" | "1W";

export interface MarketDataProvider {
  readonly mode: DataProvenanceMode;
  capabilities(): { resolutions: Resolution[]; realtime: boolean };
  listInstruments(filter: { assetClass?: AssetClass }): Promise<InstrumentMeta[]>;
  getQuotes(keys: InstrumentKey[]): Promise<Quote[]>;
  getBars(
    key: InstrumentKey,
    resolution: Resolution,
    fromUtc: string,
    toUtc: string,
  ): Promise<{ bars: Bar[]; provenance: DataProvenance }>;
  getSession(dateLocal: string): Promise<{
    open: boolean;
    opensAtUtc: string;
    closesAtUtc: string;
    timezone: "America/Argentina/Buenos_Aires";
    provenance: DataProvenance;
  }>;
}

// ---------- Series de referencia: dólares y riesgo país ----------
// Ampliación DEMO posterior a Etapa 1, autorizada por Juan en la TAREA-07 (decisión 0010).
// No son instrumentos (sin puntas, volumen ni liquidación): van en una interfaz aparte de MarketDataProvider.
export type ReferenceSeriesId = "fx_official" | "fx_mep" | "fx_ccl" | "fx_informal" | "country_risk";

export interface ReferenceSeriesMeta {
  seriesId: ReferenceSeriesId;
  name: string;
  /** "ARS_per_USD" en los dólares; "bps" (puntos básicos) en el riesgo país. */
  unit: "ARS_per_USD" | "bps";
  frequency: "1D";
  metadataVersion: string;
  validFromUtc: string;
}

/** Un cierre diario. Solo existe para días completos: el día en curso no se publica. */
export interface ReferencePoint {
  /** Día hábil local, YYYY-MM-DD. */
  dateLocal: string;
  /** Instante al que corresponde el valor: el cierre de la sesión de ese día, en ISO UTC. */
  atUtc: string;
  value: number;
}

export interface ReferenceDataProvider {
  readonly mode: DataProvenanceMode;
  listReferenceSeries(): Promise<ReferenceSeriesMeta[]>;
  /** Cierres de los días hábiles completos entre las dos fechas locales, ambas incluidas. */
  getReferenceSeries(
    seriesId: ReferenceSeriesId,
    fromDateLocal: string,
    toDateLocal: string,
  ): Promise<{ points: ReferencePoint[]; provenance: DataProvenance }>;
}

// ---------- Señales: evidencia versionada, sin tasa de acierto ----------
export interface SignalRule {
  ruleId: string;
  ruleVersion: string;
  universe: string;
  frequency: "1D" | "intradiaria";
  referencePrice: "close" | "last" | "vwap";
  parameters: Record<string, number>;
  parameterHash: string;
  invalidation: string;
  /** Si faltan barras, no se evalúa. */
  minBars: number;
}

export interface SignalEvidence {
  signalId: string;
  instrument: InstrumentKey;
  ruleId: string;
  ruleVersion: string;
  parameterHash: string;
  detectedAtUtc: string;
  validUntilUtc: string;
  status: "active" | "expired" | "invalidated";
  inputBarIds: string[];
  conditions: string[];
  explanation: string;
  limitations: string[];
  provenance: DataProvenance;
  /** Solo en DEMO, nunca como señal accionable. */
  syntheticScenario?: {
    entry: number;
    stop: number;
    targets: number[];
    label: "Escenario sintético · no es recomendación";
  };
}
