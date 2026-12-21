/** Constantes públicas del proveedor DEMO (ver README.md de esta carpeta). */
export const DEMO_PROVIDER_ID = "jmg-demo";
/** 1.1.0 (TAREA-07): agrega series de referencia, sectores y ADR. Las series de 1.0.0 no cambian. */
export const DEMO_DATASET_VERSION = "1.1.0";
/** Primera fecha con datos: lunes 2000-01-03. */
export const DEMO_EPOCH_UTC = "2000-01-03T00:00:00.000Z";
/** Máximo de barras que devuelve una sola llamada a getBars. */
export const DEMO_MAX_BARS = 50000;
/** Máximo de días que devuelve una sola llamada a getReferenceSeries. */
export const DEMO_MAX_REFERENCE_POINTS = 10000;
/** Límite exclusivo de asOfUtc: acota la memoria y el CPU del generador. */
export const DEMO_MAX_AS_OF_UTC = "2100-01-01T00:00:00.000Z";
