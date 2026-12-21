# features/

Módulos de interfaz por pantalla, cada uno con sus componentes y su lógica de presentación.

## Lo que existe

`terminal/`: la terminal DEMO que se ve en `/` (TAREA-05, ampliada en la TAREA-07 con E5). Ver [decisión 0009](../../docs/decisiones/0009-terminal-demo.md) y [decisión 0010](../../docs/decisiones/0010-referencias-adr-sectores-demo.md).

- `data.ts`: carga en el servidor. Empieza con `import "server-only"` y es el único archivo de `src/app` y `src/features` que importa el adaptador DEMO. Pasa a la terminal los 10 instrumentos de `BYMA` y, aparte, los 3 ADR (`EXTERIOR`).
- `config.ts`: semilla `42` y hora de referencia `2026-10-20T18:30:00.000Z`, fijas.
- `build.ts`: arma el modelo de vista con un `MarketDataProvider` y un `ReferenceDataProvider`, incluida la conversión a USD CCL. Se prueba con `node --test`.
- `types.ts`: el modelo de vista, serializable.
- `params.ts`: validación de los parámetros de URL, enlaces (`hrefFor`) y filtro del panel. Desde la TAREA-07, `moneda=ars|usd` (predeterminado `ars`; solo `usd` va en los enlaces).
- `ranges.ts`: resolución y cantidad de puntos de cada rango del gráfico.
- `format.ts` y `labels.ts`: formato es-AR y etiquetas de clase de activo y moneda.
- `components/`: componentes de la pantalla. Son Server Components, salvo `MainChart.tsx` (cursor del gráfico) y `PanelKeyboard.tsx` (flechas del panel). Los paneles de E5 son `FxPanel.tsx` (dólar y brecha), `CountryRisk.tsx` (riesgo país), `Sectors.tsx` (sectores hoy) y `AdrPanel.tsx` (ADR y CCL implícito); `NoData.tsx` muestra "Sin datos" en lugar de un valor ausente, nunca 0, y la fecha real de cada dato (`DateLabel`). `Ticker.tsx` suma al comienzo CCL, MEP, riesgo país e índice en USD CCL, y `ChartPanel.tsx`, el selector de moneda.

## Reglas

- Los componentes no importan adaptadores: reciben el modelo de vista. Solo `terminal/data.ts` importa `@/adapters/demo`. Lo verifica `tests/policy/ui-policy.test.ts`.
- Ningún archivo con `"use client"` importa `data.ts` ni `server-only`.
- Sin atributo `style`: la CSP lo bloquea. Clases CSS y, en SVG, atributos como `fill` y `stroke`.

## Futuro

Otras pantallas (por ejemplo, una ficha por instrumento o un radar de señales) todavía no existen ni están autorizadas.
