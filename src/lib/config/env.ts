/**
 * Configuración de entorno.
 *
 * Separación pública / secreta:
 * - Solo las variables con prefijo NEXT_PUBLIC_ llegan al navegador. Nunca se usa ese prefijo para secretos.
 * - Todo lo demás se lee únicamente en el servidor, desde este módulo.
 * - Los archivos .env* están excluidos del control de versiones; .env.example documenta las variables sin valores reales.
 *
 * En B0 el único modo de datos permitido es DEMO (datos sintéticos). Los modos DELAYED e INSTITUTIONAL
 * requieren contrato con BYMA y la compuerta G3; cualquier otro valor detiene el arranque.
 */

export type DataMode = "DEMO";

export interface ServerConfig {
  dataMode: DataMode;
}

export function readServerConfig(env: Readonly<Record<string, string | undefined>> = process.env): ServerConfig {
  const raw = env["DATA_MODE"] ?? "DEMO";
  if (raw !== "DEMO") {
    throw new Error(
      `DATA_MODE="${raw}" no está permitido: solo DEMO hasta tener contrato con BYMA y aprobar la compuerta G3.`,
    );
  }
  return { dataMode: raw };
}
