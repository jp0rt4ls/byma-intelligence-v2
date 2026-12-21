"use client";

import { ErrorScreen } from "@/features/terminal/components/ErrorScreen";

/** Límite de error de la página: franja DEMO y mensaje en español, sin trazas ni detalles internos. */
export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen retry={retry} />;
}
