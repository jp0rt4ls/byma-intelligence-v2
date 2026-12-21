/** Etiquetas de interfaz para clases de activo y monedas. Puro: lo usan el servidor y las pruebas. */
import type { AssetClass, InstrumentKey } from "../../domain/contracts.ts";

/** Política DEMO de Etapa 1: "DATOS SINTÉTICOS" en toda pantalla, textual (TAREA-14). La usan la terminal y la de error. */
export const DEMO_NOTICE = "DEMO · DATOS SINTÉTICOS · No es tiempo real";

const ASSET_CLASS_LABELS: Readonly<Record<AssetClass, string>> = {
  equity: "Acciones",
  cedear: "CEDEARs",
  sovereign_bond: "Bonos soberanos",
  lecap: "LECAP",
  boncap: "BONCAP",
  corporate_bond: "Obligaciones negociables",
  repo: "Cauciones",
  option: "Opciones",
  index: "Índices",
  adr: "ADRs",
};

export function assetClassLabel(c: AssetClass): string {
  return ASSET_CLASS_LABELS[c];
}

/**
 * Plazo de liquidación (TAREA-14, B3 de Etapa 1): "CI", "24H", "48H" u "otro plazo". Un índice no se liquida:
 * "sin plazo".
 */
export function settlementLabel(key: InstrumentKey, assetClass: AssetClass): string {
  if (assetClass === "index") return "sin plazo";
  return key.settlement === "OTHER" ? "otro plazo" : key.settlement;
}

/** "ARS", "USD MEP", "USD CCL", "USD exterior"… Para un índice, "puntos". */
export function currencyLabel(key: InstrumentKey, assetClass: AssetClass): string {
  if (assetClass === "index") return "puntos";
  if (key.market === "EXTERIOR") return `${key.tradingCurrency} exterior`;
  if (key.tradingCurrency === "USD" && (key.fxVenue === "MEP" || key.fxVenue === "CCL")) {
    return `USD ${key.fxVenue}`;
  }
  return key.tradingCurrency;
}
