# engines/

Cálculo puro, sin acceso a red ni a la interfaz.

## Lo que existe

Desde la TAREA-05, los usa la terminal DEMO (`src/features/terminal/build.ts` y `MainChart.tsx`):

- `indicators.ts`: media móvil simple, media móvil exponencial (`ema`) y MACD (`macd`, TAREA-10), RSI, variación porcentual, beta, relación de volumen, último cruce y máximo. Definiciones, calentamiento y discontinuidades de EMA y MACD: [decisión 0011](../../docs/decisiones/0011-ema-macd.md).
- `signals.ts`: radar de señales (TAREA-12). Reglas versionadas sobre barras diarias completas (ruptura, volumen anormal, gap y cruce de EMA), validez de insumos, vencimiento, invalidación, `parameterHash` FNV-1a y calendario de lunes a viernes. Ver la [decisión 0012](../../docs/decisiones/0012-radar-de-senales.md).
- `insights.ts`: lectura descriptiva en siete tarjetas, con sus limitaciones. Describe la serie; nunca recomienda operar.
- `chart-geometry.ts`: escalas, marcas de eje, trazados SVG de línea y de área, bandas de velas y punto más cercano al cursor.
- `treemap.ts`: treemap "squarified" para el mapa de calor.
- `color.ts`: color de cada tile según la variación y contraste WCAG 2.x para el texto.
- `rebase.ts`: serie llevada a base 100 sobre su primer valor.

Desde la TAREA-07 (E5):

- `fx.ts`: brecha contra el oficial y conversión de pesos a USD CCL. Cada precio de una rueda se divide por el CCL del último cierre publicado en o antes de su apertura; sin CCL, el punto se omite. También el último punto en o antes de un instante y la agregación por clave (semanas después de convertir).
- `adr.ts`: CCL implícito (local × ratio ÷ ADR), desvío contra el promedio de los implícitos y lectura descriptiva con umbral de ±0,3 %.
- `sectors.ts`: variación del día por sector, ponderada por monto operado. Un sector sin datos queda en `null`, nunca en 0.
- `country-risk.ts`: cambio diario en pb, cierre de 252 ruedas antes y mínimo y máximo, cada uno con su fecha.

Desde la TAREA-08:

- `precision.ts`: decimales para mostrar precios, con 4 cifras significativas del valor más alto (entre 2 y 6). Lo usan el gráfico y las tarjetas de lectura en USD CCL, donde un precio puede valer 0,1236.

Las pruebas están en `tests/unit/engines/`; las de los motores de E5, en `reference.test.ts`, y la de `precision.ts`, en `precision.test.ts`. Ver [decisión 0009](../../docs/decisiones/0009-terminal-demo.md) y [decisión 0010](../../docs/decisiones/0010-referencias-adr-sectores-demo.md).

## Futuro

- `signals/`: motor de reglas versionado del radar. Todavía no existe ni está autorizado.
