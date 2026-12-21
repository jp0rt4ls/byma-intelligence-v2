import type { NextConfig } from "next";
import { SECURITY_HEADERS } from "./src/lib/security/headers.ts";

// cacheComponents y partialPrefetching quedan apagados a propósito:
// la CSP con nonce exige render dinámico y es incompatible con el prerender parcial
// (ver docs/decisiones/0002-csp-con-nonce.md).
const nextConfig: NextConfig = {
  reactStrictMode: true,
  // No anunciar el framework en una cabecera X-Powered-By.
  poweredByHeader: false,
  headers: () => Promise.resolve([{ source: "/:path*", headers: [...SECURITY_HEADERS] }]),
};

export default nextConfig;
