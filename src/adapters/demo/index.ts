/**
 * Proveedor DEMO de MarketDataProvider y ReferenceDataProvider: datos 100 % sintéticos y deterministas.
 * La API pública está en README.md de esta carpeta.
 */
export {
  DEMO_DATASET_VERSION,
  DEMO_EPOCH_UTC,
  DEMO_MAX_AS_OF_UTC,
  DEMO_MAX_BARS,
  DEMO_MAX_REFERENCE_POINTS,
  DEMO_PROVIDER_ID,
} from "./constants.ts";
export { createDemoProvider, demoInstrumentKeys } from "./provider.ts";
export type { DemoProvider, DemoProviderOptions } from "./provider.ts";
