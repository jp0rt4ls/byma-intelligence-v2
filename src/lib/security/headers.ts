/**
 * Cabeceras de seguridad estáticas, aplicadas a todas las rutas desde next.config.ts.
 * La CSP no está acá: necesita un nonce por pedido y la arma src/proxy.ts.
 */

export interface HeaderEntry {
  key: string;
  value: string;
}

export const SECURITY_HEADERS: readonly HeaderEntry[] = [
  // HTTPS obligatorio por dos años, incluidos subdominios.
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  // El navegador no adivina tipos de contenido.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Respaldo de frame-ancestors 'none' para navegadores viejos.
  { key: "X-Frame-Options", value: "DENY" },
  // No filtrar rutas internas a otros sitios.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // La demo no usa cámara, micrófono, ubicación ni pagos.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  },
  // Aislamiento de contexto de navegación y de recursos.
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  // Sin prefetch de DNS hacia dominios externos.
  { key: "X-DNS-Prefetch-Control", value: "off" },
];
