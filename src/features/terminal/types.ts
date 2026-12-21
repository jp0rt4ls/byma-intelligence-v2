/**
 * Modelo de vista de la terminal: lo que el servidor arma con el proveedor DEMO y entrega a los componentes.
 *
 * Todo es serializable (números, textos y listas), porque una parte llega a Client Components.
 * Los textos de interfaz ya vienen formateados en es-AR, salvo los números que el cliente necesita
 * para dibujar o para la lectura del cursor.
 */
import type {
  AssetClass,
  ReferenceSeriesId,
  Resolution,
  SignalEvidence,
  SignalRule,
  TradingCurrency,
} from "../../domain/contracts.ts";

export type RangeId = "1D" | "1S" | "1M" | "3M" | "1A" | "5A";
export type ChartType = "area" | "linea" | "velas";
/**
 * Moneda del gráfico (`?moneda=`, TAREA-07). "ars": la moneda de negociación, sin convertir (pesos en los
 * instrumentos en ARS). "usd": dividido por el CCL; solo para instrumentos que cotizan en ARS.
 */
export type CurrencyMode = "ars" | "usd";

/** Parámetros de URL ya validados. Un valor inválido se reemplaza por el predeterminado y deja un aviso. */
export interface TerminalParams {
  /** Símbolo seleccionado (`?simbolo=`). */
  symbol: string;
  /** `?rango=` */
  range: RangeId;
  /** `?tipo=` */
  type: ChartType;
  /** `?medias=0` las oculta. Predeterminado: visibles. */
  sma: boolean;
  /** `?buscar=`, recortado. Vacío si no hay búsqueda. */
  query: string;
  /** `?comparar=` separado por comas, hasta 3 símbolos válidos y sin repetir. */
  compare: string[];
  /**
   * true con `?comparar=ninguna`: el usuario quitó todas las especies y el comparador muestra solo el índice.
   * Con false y `compare` vacío, el comparador usa el instrumento seleccionado.
   */
  compareNone: boolean;
  /** `?moneda=ars|usd`. Predeterminado: "ars". */
  currency: CurrencyMode;
}

/** Resultado de resolver el buscador con `ir=1` (TAREA-11). */
export type SearchOutcome =
  | { kind: "opened"; query: string; symbol: string }
  | { kind: "multiple"; query: string; count: number }
  | { kind: "none"; query: string };

export interface ParsedParams {
  params: TerminalParams;
  /** Avisos en español por parámetros inválidos que se ignoraron. */
  notices: string[];
  /**
   * true con `?ir=1`: el envío del buscador pide abrir la ficha (TAREA-11). Es una intención del pedido,
   * no estado: no está en `TerminalParams` y `hrefFor` nunca la genera.
   */
  open: boolean;
  /**
   * `?senal=` crudo (TAREA-12): intención de ver el detalle de una señal. No está en `TerminalParams`, así que
   * navegar lo cierra. Se valida contra las señales del radar después de construirlas. null si no vino.
   */
  signal: string | null;
}

export interface InstrumentRow {
  symbol: string;
  name: string;
  assetClass: AssetClass;
  /** "Acciones", "CEDEARs", "Bonos soberanos", "Obligaciones negociables", "Opciones", "Índices"… */
  assetClassLabel: string;
  /** Plazo de liquidación: "CI", "24H", "48H", "otro plazo" o "sin plazo" en el índice (TAREA-14). */
  settlementLabel: string;
  tradingCurrency: TradingCurrency;
  /** Etiqueta de la moneda del precio: "ARS", "USD MEP", "USD CCL"; para el índice, "puntos". */
  currencyLabel: string;
  last: number | null;
  prevClose: number | null;
  /** last − prevClose. null si falta alguno. */
  change: number | null;
  /** (last / prevClose − 1) × 100. null si falta alguno. */
  changePct: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  bid: number | null;
  ask: number | null;
  volume: number | null;
  turnover: number | null;
  /** Cierres de las barras de 5m del día de referencia, para el minigráfico. */
  spark: number[];
}

export interface ChartPoint {
  /** `startUtc` de la barra. */
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
  /** true si antes de este punto se omitió una rueda o una semana (en USD, sin CCL válido): el trazo se corta. */
  gapBefore: boolean;
  /** EMA calentadas (4 × período observaciones seguidas detrás); null si no lo están. Decisión 0011. */
  ema9: number | null;
  ema50: number | null;
  ema200: number | null;
  /** MACD (12, 26, 9): línea, señal e histograma, calentados; null si no lo están. */
  macd: number | null;
  macdSignal: number | null;
  macdHistogram: number | null;
}

export interface ChartModel {
  symbol: string;
  name: string;
  currencyLabel: string;
  range: RangeId;
  type: ChartType;
  resolution: Resolution;
  points: ChartPoint[];
  /** EMA 9, 50 y 200 pedidas por el usuario (`medias`) y disponibles en el rango (no en 1D ni 1S). */
  showEma: boolean;
  /** false en 1D y 1S (barras de 5 minutos): EMA y MACD no se calculan y el control se deshabilita. */
  indicatorsAvailable: boolean;
  /** Unidad de los períodos: "ruedas" con barras diarias, "semanas" en 5A. */
  periodUnit: "ruedas" | "semanas";
  /** Qué indicador no está calentado en parte del rango. null si todos lo están o no aplica. */
  indicatorNote: string | null;
  /** Decimales de los valores de MACD. */
  macdDecimals: number;
  /** false en el índice: no tiene volumen. */
  volumeAvailable: boolean;
  /** Variación del rango: último cierre contra el primer cierre del rango. */
  change: number | null;
  changePct: number | null;
  /** "hoy", "en la semana", "en el mes", "en 3 meses", "en el año", "en 5 años". */
  rangeLabel: string;
  /**
   * true si el último punto se completó con la cotización del día en curso,
   * porque el proveedor solo entrega barras completas.
   */
  lastPointFromQuote: boolean;
  /**
   * Moneda en la que están `points`. Puede ser "ars" aunque se pidió "usd": ver `currencyReason`.
   * Con "usd", `currencyLabel` es "USD CCL" y precios y medias están convertidos; el volumen no.
   */
  currency: CurrencyMode;
  /** false si el instrumento no cotiza en ARS: el selector de moneda se muestra deshabilitado. */
  currencyAvailable: boolean;
  /** Por qué no se muestra en USD (no cotiza en ARS, o no hay CCL publicado). null si no aplica. */
  currencyReason: string | null;
  /**
   * Con "usd": la regla de conversión y las fechas de los CCL usados, incluido el último cierre disponible
   * para la rueda en curso, y cuántas ruedas se omitieron por no tener CCL. null en "ars".
   */
  conversionNote: string | null;
  /** «Índice DEMO convertido a USD mediante CCL sintético» con el índice convertido a USD; null en el resto. */
  conversionLabel: string | null;
  /**
   * Decimales de los precios del gráfico: 2 en la moneda de negociación; en USD CCL, los necesarios para que
   * el precio más alto conserve 4 cifras significativas (por ejemplo 0,1243), con un máximo de 6.
   */
  priceDecimals: number;
}

export type InsightId = "tendencia" | "cruce" | "rsi" | "maximo52" | "retorno1a" | "beta" | "volumen";
export type Tone = "up" | "down" | "neutral";

export interface InsightCard {
  id: InsightId;
  title: string;
  /** Valor corto ya formateado, por ejemplo "51" o "−20,6 %". "—" si no aplica. */
  value: string;
  tone: Tone;
  /** Lectura descriptiva. Nunca recomienda comprar ni vender. */
  text: string;
}

export interface InsightsModel {
  symbol: string;
  cards: InsightCard[];
  /** Limitaciones visibles debajo de las tarjetas. */
  limitations: string[];
}

export interface HeatTile {
  symbol: string;
  name: string;
  changePct: number | null;
  /** Monto operado del día, en la moneda de `HeatmapModel.currency`. */
  turnover: number;
  /** Rectángulo normalizado entre 0 y 1 dentro del mapa. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Color de relleno en hexadecimal, calculado por el motor. */
  fill: string;
  /** Color de texto legible sobre `fill`. */
  textFill: string;
}

export interface HeatmapModel {
  /** Moneda común de los montos ponderados. */
  currency: TradingCurrency;
  tiles: HeatTile[];
  /** Instrumentos que no entran en el mapa y por qué (índice sin monto, otra moneda). */
  excluded: { symbol: string; reason: string }[];
  /** Texto obligatorio que explica la ponderación por monto operado. */
  weightingNote: string;
}

export interface ComparatorSeries {
  symbol: string;
  /** Valores base 100 sobre el primer cierre común. */
  points: { t: string; v: number }[];
  /** El índice se dibuja punteado y en gris. */
  isIndex: boolean;
  /** 0 para el índice; 1, 2 y 3 para las especies elegidas. */
  colorIndex: 0 | 1 | 2 | 3;
  last: number;
}

export interface ComparatorModel {
  fromUtc: string;
  toUtc: string;
  series: ComparatorSeries[];
  /** Símbolos que se pueden elegir (todos menos el índice). */
  selectable: string[];
  selected: string[];
  note: string;
}

// ---------- TAREA-07: series de referencia, sectores y ADR ----------

/** Último cierre publicado de una serie de referencia, con su fecha real. Sin datos: valores null, nunca 0. */
export interface ReferenceQuote {
  seriesId: ReferenceSeriesId;
  /** "Oficial", "MEP", "CCL", "Informal" o "Riesgo país". */
  label: string;
  /** Nombre del proveedor, por ejemplo "Dólar CCL (sintético)". */
  name: string;
  /** "ARS por USD" o "pb". */
  unitLabel: string;
  value: number | null;
  /** Día local del último cierre (YYYY-MM-DD), o null sin datos. */
  dateLocal: string | null;
  /** "cierre del 19/10/2026", o "sin cierres publicados". */
  dateLabel: string;
  /** Cierre anterior y cambio contra él (en la unidad de la serie: pb en el riesgo país). */
  previous: number | null;
  change: number | null;
  changePct: number | null;
  /** Brecha contra el oficial del mismo día, en %. null en el oficial, en el riesgo país o si falta un dato. */
  gapPct: number | null;
  /** Últimos cierres, del más viejo al más nuevo: 60 en los dólares y 253 en el riesgo país. */
  spark: number[];
  /** «Función DEMO: sin fuente real autorizada» en el dólar informal y el riesgo país; null en el resto. */
  demoFunctionLabel: string | null;
}

export interface FxModel {
  /** Oficial, MEP, CCL e informal, en ese orden. */
  rows: ReferenceQuote[];
  note: string;
}

export interface DatedValueLabel {
  value: number;
  /** "cierre del 21/10/2025". */
  dateLabel: string;
}

export interface CountryRiskModel {
  quote: ReferenceQuote;
  /** Cierre de 252 ruedas antes del último. */
  yearAgo: DatedValueLabel | null;
  /** Mínimo y máximo de las últimas 253 ruedas. */
  min: DatedValueLabel | null;
  max: DatedValueLabel | null;
  note: string;
}

/** Ítems de referencia al comienzo de la cinta. */
export interface TickerReference {
  id: "fx_ccl" | "fx_mep" | "country_risk" | "index_usd";
  /** "CCL", "MEP", "Riesgo país" o «Índice DEMO convertido a USD mediante CCL sintético». */
  label: string;
  value: number | null;
  /** "ARS", "pb", "USD CCL". */
  unitLabel: string;
  changePct: number | null;
  /**
   * Fecha real del dato. Un cierre: "cierre del 19/10/2026". El índice en USD: su cotización del
   * 20/10/2026 15:30 dividida por el CCL del cierre del 19/10/2026, y lo dice.
   */
  dateLabel: string;
  /** «Función DEMO: sin fuente real autorizada» en el riesgo país; null en el resto. */
  demoFunctionLabel: string | null;
}

export interface SectorRow {
  sectorId: string;
  name: string;
  /** Variación ponderada del día en %, o null sin datos. */
  changePct: number | null;
  /** Monto operado que pesó, en ARS. */
  turnover: number;
  members: string[];
  excluded: string[];
}

export interface SectorsModel {
  rows: SectorRow[];
  currency: TradingCurrency;
  /** Texto obligatorio: ponderado por monto operado, no por capitalización. */
  weightingNote: string;
  /** Instante de las cotizaciones usadas: "20/10/2026 15:30 (rueda en curso)". */
  dateLabel: string;
  /** Limitación visible: pocos instrumentos por sector en el universo DEMO. */
  limitation: string;
}

export interface AdrRow {
  adrSymbol: string;
  adrName: string;
  localSymbol: string;
  ratio: number;
  /** Último del ADR, en USD. */
  adrPrice: number | null;
  /** Último de la acción local, en ARS, del mismo instante. */
  localPrice: number | null;
  impliedCcl: number | null;
  deviationPct: number | null;
  reading: "above" | "below" | "inline" | null;
  /** "Local por encima del promedio", "Local por debajo del promedio", "En línea" o "Sin datos". */
  readingLabel: string;
  /** Enlace a la acción local en la terminal. */
  href: string;
}

export interface AdrModel {
  rows: AdrRow[];
  averageImplied: number | null;
  /** Instante común de las dos cotizaciones de cada fila: "20/10/2026 15:30 (Buenos Aires)". */
  atLabel: string;
  /** CCL publicado, como contexto (no entra en la cuenta), con su fecha real. */
  publishedCcl: DatedValueLabel | null;
  formula: string;
  thresholdLabel: string;
  note: string;
  /** Aclaración fija: el CCL implícito no contempla costos ni spread y no es una oportunidad de operación. */
  costsNote: string;
}

export interface ProvenanceModel {
  mode: "DEMO";
  synthetic: true;
  provider: string;
  datasetVersion: string;
  asOfUtc: string;
  /** "20/10/2026 15:30 (Buenos Aires)". */
  asOfLocalLabel: string;
  /** "18:30 UTC". */
  asOfUtcLabel: string;
  /** Siempre "No aplica: datos sintéticos" en DEMO. */
  delayLabel: string;
  marketLabel: string;
  /** "Dólares y riesgo país: cierres diarios sintéticos; último publicado, 19/10/2026." */
  referenceLabel: string;
  /** "Dólar informal y riesgo país. Función DEMO: sin fuente real autorizada." */
  demoFunctionsLabel: string;
}

/** Calidad de los datos recibidos (D-4). En DEMO siempre está al día; la pantalla igual sabe mostrar lo contrario. */
export interface DataQualityModel {
  ok: boolean;
  /** "Al día: todos los datos llegaron completos", o la calidad más grave: "Dato con error", "Dato viejo"… */
  label: string;
  /** Un aviso por calidad, con los datos afectados. Vacío si todo está al día. */
  notices: string[];
}

export interface TerminalModel {
  /** Parámetros efectivos: con una búsqueda resuelta, el símbolo abierto y la búsqueda vacía. */
  params: TerminalParams;
  notices: string[];
  /** Resultado del buscador con `ir=1`; null sin `ir` o con búsqueda vacía. */
  search: SearchOutcome | null;
  /** Radar de señales (TAREA-12). */
  radar: RadarModel;
  /** Amplitud del día, sin el índice (TAREA-14, B3). */
  breadth: BreadthModel;
  /** Estado de la rueda DEMO (TAREA-14, B3). */
  session: SessionModel;
  /** Todos los instrumentos, en el orden del proveedor. Los usa la cinta. */
  rows: InstrumentRow[];
  /** Filas del panel lateral después de aplicar la búsqueda. */
  panelRows: InstrumentRow[];
  selected: InstrumentRow;
  chart: ChartModel;
  insights: InsightsModel;
  heatmap: HeatmapModel;
  comparator: ComparatorModel;
  provenance: ProvenanceModel;
  quality: DataQualityModel;
  references: TickerReference[];
  fx: FxModel;
  countryRisk: CountryRiskModel;
  sectors: SectorsModel;
  adrs: AdrModel;
}

// ---------- TAREA-12: radar de señales (B6) ----------

export interface RadarRow {
  signalId: string;
  symbol: string;
  ruleId: string;
  ruleLabel: string;
  /** "al alza", "a la baja" o "volumen alto". */
  directionLabel: string;
  detectedAtUtc: string;
  /** Fecha local de la rueda que confirmó la condición. */
  detectedLabel: string;
  status: SignalEvidence["status"];
  /** "Vigente", "Vencida" o "Invalidada". */
  statusLabel: string;
  /** Detalle: conserva el resto del estado y lleva `#senal-titulo`. */
  href: string;
}

/** Una regla que no se evaluó para un instrumento, con su motivo y las ruedas afectadas. */
export interface RadarNotEvaluatedRow {
  symbol: string;
  ruleLabel: string;
  reason: string;
  required: number;
  /** Barras disponibles en las ruedas afectadas: "276", o "276 a 280" si varía por rueda. */
  availableLabel: string;
  dates: string[];
}

export interface SignalDetailModel {
  signalId: string;
  /** `instrumentId|ruleId|ruleVersion|parameterHash|datasetVersion|barId`, de donde sale el id. */
  composition: string;
  symbol: string;
  name: string;
  ruleLabel: string;
  directionLabel: string;
  rule: SignalRule;
  parameters: { name: string; value: number }[];
  inputBars: { barId: string; dateLabel: string }[];
  detectedUtcLabel: string;
  detectedLocalLabel: string;
  validUntilUtcLabel: string;
  validUntilLocalLabel: string;
  evaluatedUtcLabel: string;
  evaluatedLocalLabel: string;
  status: SignalEvidence["status"];
  statusLabel: string;
  invalidationLabel: string | null;
  conditions: string[];
  explanation: string;
  limitations: string[];
  provenanceLabel: string;
  /** Vuelve a la lista con `#radar-titulo`. */
  closeHref: string;
}

export interface RadarModel {
  rules: SignalRule[];
  /** Evidencia con el contrato de Etapa 1, sin escenario sintético. */
  signals: SignalEvidence[];
  rows: RadarRow[];
  notEvaluated: RadarNotEvaluatedRow[];
  windowLabel: string;
  note: string;
  statusHelp: string;
  disclaimer: string;
  /**
   * Texto sin señales: distingue "no se cumplió ninguna regla", "algunas no se pudieron evaluar" y "no se pudo
   * evaluar ninguna". null si hay señales.
   */
  emptyLabel: string | null;
  detail: SignalDetailModel | null;
}

// ---------- TAREA-14: amplitud y estado de la rueda (B3) ----------

export interface BreadthModel {
  up: number;
  down: number;
  unchanged: number;
  /** Instrumentos con variación conocida, sin el índice. */
  total: number;
  /** "Amplitud del día: 4 suben · 5 bajan · 0 sin cambio (9 especies, sin el índice)". */
  label: string;
}

export interface SessionModel {
  open: boolean;
  /** "Rueda DEMO abierta (simulada) · de 11:00 a 17:00". */
  label: string;
}
