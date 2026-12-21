import type { Metadata } from "next";
import type { ReactNode } from "react";
import { connection } from "next/server";
import { readServerConfig } from "@/lib/config/env";
import "./globals.css";

export const metadata: Metadata = {
  title: "BYMA Intelligence · Prototipo JMG Studio",
  description: "Prototipo conceptual independiente de JMG Studio. Sin afiliación con BYMA. Solo datos sintéticos.",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  // La CSP con nonce exige render dinámico en cada pedido.
  await connection();
  // Falla al arrancar si alguien intenta un modo de datos distinto de DEMO.
  readServerConfig();

  return (
    <html lang="es-AR">
      <body>{children}</body>
    </html>
  );
}
