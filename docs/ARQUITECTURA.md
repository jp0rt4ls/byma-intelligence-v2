# Arquitectura

Una sola aplicación Next.js con capas separadas por contratos de TypeScript. Sin microservicios. Redis, tareas programadas e IA entran solo cuando un problema medido lo justifique.

## Capas

| Capa                 | Carpeta                            | Regla                                                                                  |
| -------------------- | ---------------------------------- | -------------------------------------------------------------------------------------- |
| Interfaz             | `src/app`, `src/features`          | No importa adaptadores, salvo `features/terminal/data.ts`                              |
| Dominio              | `src/domain`                       | Solo tipos y reglas puras; sin red ni interfaz                                         |
| Adaptadores de datos | `src/adapters`                     | Implementan `MarketDataProvider` y `ReferenceDataProvider`; DEMO es el único permitido |
| Motores de cálculo   | `src/engines`                      | Funciones puras con pruebas contra series de referencia                                |
| Seguridad            | `src/lib/security`, `src/proxy.ts` | CSP con nonce y cabeceras                                                              |
| Configuración        | `src/lib/config`                   | Único lugar que lee el entorno                                                         |

## Flujo de un pedido

1. `src/proxy.ts` genera un nonce, arma la CSP y la agrega al pedido y a la respuesta.
2. `next.config.ts` agrega las cabeceras estáticas a todas las rutas, incluidos los archivos estáticos.
3. `src/app/layout.tsx` fuerza render dinámico (`connection()`) para que el nonce sea nuevo en cada pedido, y valida que `DATA_MODE` sea `DEMO`.
4. Next.js firma automáticamente sus scripts con el nonce.

## Contratos

`src/domain/contracts.ts` replica los contratos del documento de Etapa 1 (v2): clave de instrumento que no es solo el símbolo, procedencia de cada dato en UTC con demora real o simulada, y señales con reglas versionadas. En B0 eran solo tipos; B1 implementa el adaptador DEMO sobre ellos. La TAREA-07 los amplió en forma aditiva para E5 (series de referencia en `ReferenceDataProvider`, mercado `EXTERIOR`, clase `adr`, `meta.adr` y `meta.sector`); esas ampliaciones no salen del documento de Etapa 1: son ampliaciones DEMO posteriores, autorizadas por Juan. La TAREA-09 las comparó con ese documento y registró EMA y MACD como alcance pendiente del plan original ([decisión 0010](decisiones/0010-referencias-adr-sectores-demo.md)).

## Adaptador DEMO

Desde B1 existe `src/adapters/demo/`: un `MarketDataProvider` con datos 100 % sintéticos y deterministas. Desde la TAREA-07 también implementa `ReferenceDataProvider` (dólares oficial, MEP, CCL e informal, y riesgo país, en cierres diarios) y suma 3 ADR sintéticos a los 10 instrumentos locales, que no cambiaron. La misma `seed` y la misma `asOfUtc` dan siempre la misma salida, sin reloj del sistema, red ni archivos externos.

- API pública: [`src/adapters/demo/README.md`](../src/adapters/demo/README.md).
- Algoritmo, semilla y límites: [decisión 0007](decisiones/0007-generador-demo.md).
- Series de referencia, ADR, sectores y prueba de huella: [decisión 0010](decisiones/0010-referencias-adr-sectores-demo.md).
- Lo usa la terminal (TAREA-05). `src/features/terminal/data.ts` es el único archivo de `src/app` y `src/features` que importa el adaptador; empieza con `import "server-only"`. El resto de la interfaz recibe un modelo de vista armado sobre los contratos `MarketDataProvider` y `ReferenceDataProvider`.

## Terminal DEMO

Desde la TAREA-05, `/` es una terminal de mercado con datos DEMO: cinta de cotizaciones, panel lateral con búsqueda, gráfico central, lectura descriptiva, mapa de calor, comparador y procedencia. La TAREA-07 (E5) agregó dólares y brecha, riesgo país, sectores, ADR con CCL implícito, referencias al comienzo de la cinta y el selector de moneda del gráfico (Pesos o USD CCL). La TAREA-11 (B4) sumó el buscador global (Ctrl+K o `/`; Enter abre la ficha), y la TAREA-12 (B6) un radar de señales con reglas versionadas y su detalle ([decisión 0012](decisiones/0012-radar-de-senales.md)). La TAREA-10 (historia B5 de Etapa 1) reemplazó las medias simples del gráfico por EMA 9, 50 y 200 y sumó un panel de MACD (12, 26, 9), calentados y con cortes en las discontinuidades ([decisión 0011](decisiones/0011-ema-macd.md)). La TAREA-09 rotuló el dólar informal y el riesgo país como funciones DEMO sin fuente real autorizada, aclaró que el CCL implícito no contempla costos ni spread y rotuló el índice convertido a USD.

- `src/app/page.tsx` es un Server Component. Llama a `loadTerminal` (`data.ts`), que usa un proveedor DEMO con semilla `42` y hora de referencia `2026-10-20T18:30:00.000Z` (`config.ts`). La página es determinista y no usa el reloj del sistema.
- `build.ts` arma un modelo de vista serializable (`types.ts`). Los componentes de `src/features/terminal/components/` solo reciben ese modelo.
- El estado vive en la URL (`simbolo`, `rango`, `tipo`, `medias`, `buscar`, `comparar`, `moneda`), validado en `params.ts`. Enlaces y un formulario `GET`: funciona sin JavaScript.
- Gráficos en SVG propio, sin dependencias. Los cálculos están en `src/engines/`.
- Client Components solo para el cursor del gráfico (`MainChart.tsx`) y las flechas del panel (`PanelKeyboard.tsx`).
- `data.ts` pasa a la terminal existente solo los 10 instrumentos de `BYMA`; los 3 ADR (`EXTERIOR`) van solo a la tabla de ADR.
- Detalle, rangos y límites: [decisión 0009](decisiones/0009-terminal-demo.md). Paneles de E5 y regla de conversión a USD CCL: [decisión 0010](decisiones/0010-referencias-adr-sectores-demo.md).

## Consecuencias conocidas

- **Todo es dinámico.** La CSP con nonce impide la generación estática y el prerender parcial (`cacheComponents` queda apagado). Para una demo privada no es un problema; se revisa si el producto llega a producción con tráfico real. Ver [decisión 0002](decisiones/0002-csp-con-nonce.md).
- **Sin estilos inline.** `style-src` no permite `unsafe-inline`: los componentes usan clases CSS, no el atributo `style`. En los SVG, los colores calculados van como atributos (`fill`, `stroke`).
