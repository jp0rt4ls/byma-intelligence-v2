import { createElement as h, type ReactElement } from "react";
import { DEMO_NOTICE } from "../labels.ts";

/**
 * Contenido de la pantalla de error (`src/app/error.tsx`): la franja DEMO, un mensaje en español y "Reintentar".
 * No recibe el error, así que no puede mostrar trazas ni detalles internos. Va sin JSX para que
 * tests/unit/terminal/error-screen.test.ts lo renderice con node:test, que no transforma JSX (D-4 y D-6).
 */
export function ErrorScreen({ retry }: { retry: () => void }): ReactElement {
  return h(
    "main",
    { id: "contenido", className: "error-box" },
    h("p", { className: "demo-tag" }, h("span", { className: "demo-dot", "aria-hidden": "true" }), DEMO_NOTICE),
    h("h1", null, "No se pudo mostrar la terminal DEMO"),
    h("p", null, "Ocurrió un error al armar la pantalla con los datos sintéticos. Podés reintentar."),
    h(
      "button",
      {
        type: "button",
        className: "btn",
        onClick: () => {
          retry();
        },
      },
      "Reintentar",
    ),
  );
}
