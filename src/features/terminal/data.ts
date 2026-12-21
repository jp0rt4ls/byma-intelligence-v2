import "server-only";

/**
 * Carga de datos de la terminal, solo en el servidor.
 *
 * Es el único archivo de src/app y src/features que importa adaptadores. Usa un único proveedor DEMO
 * a nivel de módulo, con semilla y hora de referencia fijas (ver config.ts): la página es determinista.
 */
import { createDemoProvider, demoInstrumentKeys } from "@/adapters/demo";
import { buildTerminalModel } from "./build.ts";
import { TERMINAL_AS_OF_UTC, TERMINAL_SEED } from "./config.ts";
import { parseParams, type SearchParamsInput } from "./params.ts";
import type { TerminalModel } from "./types.ts";

const provider = createDemoProvider({ seed: TERMINAL_SEED, asOfUtc: TERMINAL_AS_OF_UTC });
// La terminal existente muestra solo los 10 instrumentos de BYMA; los ADR van aparte (TAREA-07).
const keys = demoInstrumentKeys().filter((k) => k.market === "BYMA");
const adrKeys = demoInstrumentKeys().filter((k) => k.market === "EXTERIOR");
let indexSymbolPromise: Promise<string> | null = null;

function indexSymbol(): Promise<string> {
  indexSymbolPromise ??= provider.listInstruments({ assetClass: "index" }).then((metas) => {
    const id = metas[0]?.instrumentId;
    return keys.find((k) => k.instrumentId === id)?.symbol ?? "";
  });
  return indexSymbolPromise;
}

export async function loadTerminal(search: SearchParamsInput): Promise<TerminalModel> {
  const parsed = parseParams(
    search,
    keys.map((k) => k.symbol),
    await indexSymbol(),
  );
  return buildTerminalModel(provider, keys, parsed, adrKeys);
}
