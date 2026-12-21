/**
 * Content Security Policy con nonce por pedido.
 *
 * Referencia: guía oficial de Next.js 16 (node_modules/next/dist/docs/01-app/02-guides/content-security-policy.md)
 * y OWASP ASVS 5.0, capítulo de configuración de seguridad del navegador.
 *
 * Reglas:
 * - Sin 'unsafe-inline' para scripts ni estilos: todo inline debe llevar el nonce.
 * - 'unsafe-eval' solo en desarrollo (React lo usa para reconstruir trazas de error).
 * - Sin orígenes externos: la demo no carga fuentes, scripts ni datos de terceros.
 */

export interface CspOptions {
  nonce: string;
  isDev: boolean;
}

/** Bytes aleatorios del nonce: 16 bytes = 128 bits de entropía real. */
export const NONCE_BYTES = 16;

/**
 * Genera un nonce impredecible y único por pedido: 16 bytes de crypto.getRandomValues, en base64.
 * No se usa crypto.randomUUID: un UUID v4 tiene 128 bits, pero solo 122 son aleatorios.
 */
export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  return btoa(String.fromCharCode(...bytes));
}

export function buildCsp({ nonce, isDev }: CspOptions): string {
  if (!/^[A-Za-z0-9+/=]{16,}$/.test(nonce)) {
    throw new Error("Nonce inválido para la CSP");
  }

  const directives: readonly (readonly [string, ...string[]])[] = [
    ["default-src", "'self'"],
    ["script-src", "'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(isDev ? ["'unsafe-eval'"] : [])],
    ["style-src", "'self'", `'nonce-${nonce}'`],
    ["img-src", "'self'", "blob:", "data:"],
    ["font-src", "'self'"],
    ["connect-src", "'self'", ...(isDev ? ["ws:"] : [])],
    ["object-src", "'none'"],
    ["base-uri", "'self'"],
    ["form-action", "'self'"],
    ["frame-ancestors", "'none'"],
    ["manifest-src", "'self'"],
    ["worker-src", "'self'"],
  ];

  const policy = directives.map((d) => d.join(" ")).join("; ");
  // upgrade-insecure-requests rompe http://localhost en desarrollo; solo en producción.
  return isDev ? policy : `${policy}; upgrade-insecure-requests`;
}
