# 0009 · Terminal DEMO en una página de servidor con gráficos SVG propios

**Fecha:** 21/10/2026 · **Estado:** aceptada · **Origen:** TAREA-05 (E1 a E4)

## Contexto

La TAREA-05 autoriza una entrega funcional completa de la terminal de mercado con datos DEMO, en cuatro partes: E1 (estructura oscura, cinta, panel lateral, búsqueda, selección y procedencia), E2 (gráfico central con rangos, tipos, volumen y medias), E3 (cursor del gráfico y navegación con el teclado) y E4 (lectura descriptiva, mapa de calor y comparador).

La referencia visual y funcional es el diseño "Terminal Merval improvements" que Juan entregó el 21/10/2026. La TAREA fija además:

- se mantienen los 10 instrumentos y los símbolos DEMO, la marca y el aviso permanente de datos sintéticos;
- se conservan Next.js, el proveedor DEMO y los contratos actuales;
- CSS propio y SVG, sin dependencias nuevas ni cambios en la CSP;
- Client Components solo para las interacciones necesarias;
- el mapa de calor se pondera por monto operado y lo dice expresamente.

El borrador de planificación de la tarea proponía `lightweight-charts` para el gráfico. La TAREA autorizada no permite dependencias nuevas.

## Decisión

### Una página de servidor y un modelo de vista

- `src/app/page.tsx` es la única página. Es un Server Component: lee `searchParams`, llama a `loadTerminal` y pinta `<Terminal model={model} />`.
- `src/features/terminal/data.ts` es el único archivo de `src/app` y `src/features` que importa el adaptador (`@/adapters/demo`). Empieza con `import "server-only"`. Crea un único proveedor DEMO a nivel de módulo.
- `src/features/terminal/build.ts` arma el modelo de vista con cualquier `MarketDataProvider`. No lleva `server-only` para poder probarlo con `node --test`. Si el proveedor no es DEMO, o si alguna procedencia no es DEMO sintética, lanza y no se pinta nada.
- `src/features/terminal/types.ts` define el modelo (`TerminalModel`). Todo es serializable (números, textos y listas), porque una parte llega a Client Components. Los textos ya vienen formateados en es-AR.
- La prueba de política `tests/policy/ui-policy.test.ts` verifica que solo `data.ts` importa el adaptador, que empieza con `import "server-only"` y que ningún archivo con `"use client"` importa `data.ts` ni `server-only`.

### Dataset fijo y página determinista

- `src/features/terminal/config.ts` fija la semilla `42` y la hora de referencia `2026-10-20T18:30:00.000Z` (martes 20/10/2026, 15:30 en Buenos Aires, con la rueda en curso).
- El panel de procedencia muestra el modo, la versión del dataset, que incluye la semilla (`1.0.0+seed.42`), la hora de referencia en Buenos Aires y en UTC, el proveedor, la demora y el mercado. La demora figura como "No aplica: datos sintéticos" y el mercado como "BYMA (simulado)".
- La página no usa el reloj del sistema: la hora de referencia sale de la procedencia de las cotizaciones. El mismo pedido devuelve siempre los mismos datos.

### Estado en la URL

- El estado vive en la URL: `simbolo`, `rango`, `tipo`, `medias`, `buscar` y `comparar`. Lo valida `params.ts` contra listas cerradas.
- Un valor inválido no rompe la página: se ignora, se usa el predeterminado y queda un aviso visible, con un enlace "Quitar parámetros". Los textos citados en los avisos se recortan a 40 caracteres.
- Predeterminados: `DEMOALFA`, rango `1A`, tipo `area`, medias visibles, sin búsqueda y sin especies elegidas para comparar.
- `comparar` admite hasta 3 símbolos, sin repetir. El índice no se elige: siempre está en el comparador.
- Toda la navegación son enlaces (`hrefFor`) y la búsqueda es un formulario `GET`. Funcionan sin JavaScript.
- **Actualización: buscador global, B4 (TAREA-11).**
  - **Sin `ir`,** la búsqueda filtra la lista sin cambiar la selección, como antes.
  - **Enter en el buscador** envía también `ir=1`, que es una intención del pedido: no está en `TerminalParams` y `hrefFor` nunca la genera.
  - **Resolución en el servidor** (`resolveSearch`), sobre el universo completo y antes de fijar la selección:
    - primero, un símbolo exacto, sin distinguir mayúsculas ni tildes;
    - si no lo hay, el único resultado;
    - con varios o ninguno se conserva la ficha, y un estado (`role="status"`, asociado al campo con `aria-describedby`) dice qué pasó.
  - **Al abrir una ficha,** la página redirige (307) a `hrefFor(parámetros efectivos)` + `#grafico-titulo`, sin `buscar` ni `ir`.
  - **Atajos** (`SearchShortcuts`, componente cliente):
    - Ctrl+K o Cmd+K, y la tecla que escribe `/` (sin Ctrl, Alt ni Meta) fuera de un editable. Desde la TAREA-14 se admite Shift, por decisión de Juan: en un teclado en español `/` es Shift+7;
    - las reglas de teclas y de la preferencia están en `search-keys.ts`, que es puro y tiene pruebas;
    - `/` se puede desactivar (WCAG 2.1.4) y la preferencia queda en `localStorage`;
    - en el campo, ↓ va al primer resultado y Escape vuelve al elemento que invocó el atajo, conservando la búsqueda.
  - **Foco al cargar:** va al título del gráfico después de abrir una ficha, y al campo con varios resultados o ninguno.
  - **Sin JavaScript:** el servidor solo promete Tab y Enter; los atajos se anuncian después de la hidratación.

### Gráficos en SVG propio

- El gráfico central, los minigráficos, el mapa de calor y el comparador se dibujan en SVG con código propio. No se agrega `lightweight-charts` ni ninguna otra dependencia.
- No se usa el atributo `style`, porque la CSP no permite `unsafe-inline` en `style-src`. Los colores calculados se pasan como atributos SVG (`fill`, `stroke`).
- El gráfico tiene una tabla de datos equivalente dentro de un `<details>` ("Ver datos del gráfico").

### Client Components

Solo dos componentes de la terminal son Client Components:

- `MainChart.tsx`: cursor del gráfico con el puntero y con el teclado (flechas, Mayús + flechas, RePág y AvPág, Inicio, Fin y Escape). Es un `role="slider"` y anuncia el punto activo en una región `aria-live`.
- `PanelKeyboard.tsx`: navegación de la lista del panel con ↑ y ↓, Inicio y Fin. Enter navega porque cada fila ya es un enlace.

`src/app/error.tsx` también es Client Component, porque Next.js lo exige para los límites de error.

### Rangos y resoluciones

`src/features/terminal/ranges.ts`:

| Rango | Resolución | Puntos como máximo | Medias 20 y 50 |
| ----- | ---------- | ------------------ | -------------- |
| `1D`  | `5m`       | 72                 | No             |
| `1S`  | `5m`       | 360 (5 ruedas)     | No             |
| `1M`  | `1D`       | 21                 | Sí             |
| `3M`  | `1D`       | 63                 | Sí             |
| `1A`  | `1D`       | 252                | Sí             |
| `5A`  | `1W`       | 260                | Sí             |

- En `1D` y `1S` el control de medias se muestra deshabilitado, con su motivo.
- Se piden barras anteriores al rango para que las medias tengan valor desde el primer punto: 520 ruedas en los rangos diarios y 260 + 52 semanas en `5A`.
- **Actualización (TAREA-10):** el gráfico reemplazó las medias simples de 20 y 50 por EMA 9, 50 y 200 y un panel de MACD, con más historia pedida. Ver la [decisión 0011](0011-ema-macd.md). La lectura descriptiva sigue con medias simples.
- El proveedor solo entrega barras completas. En los rangos diarios (`1M`, `3M` y `1A`), el último punto es la rueda en curso, armada con la cotización del día. En `5A`, la semana en curso se agrega a partir de esas ruedas diarias, incluida la de la cotización. La pantalla lo aclara debajo del gráfico.

### Motores puros

En `src/engines/`, sin red ni interfaz:

- `indicators.ts`: media móvil simple, RSI, variación porcentual, beta, relación de volumen, último cruce y máximo.
- `insights.ts`: las siete tarjetas de la lectura descriptiva y sus limitaciones.
- `chart-geometry.ts`: escalas, marcas de eje, trazados de línea y de área, bandas de velas y punto más cercano al cursor.
- `treemap.ts`: treemap "squarified" para el mapa de calor.
- `color.ts`: color de cada tile según la variación y elección del texto por contraste WCAG 2.x.
- `rebase.ts`: serie llevada a base 100 sobre su primer valor.

Los seis motores tienen pruebas en `tests/unit/engines/`: `treemap` se prueba en `geometry.test.ts` y `rebase`, en `indicators.test.ts`.

### Lectura, mapa de calor y comparador

- **Lectura descriptiva:** siete tarjetas en orden fijo (tendencia, cruce de medias, RSI, distancia al máximo de 52 semanas, retorno a un año, beta contra el índice y volumen). Se calculan sobre cierres diarios. Describen la serie y nunca recomiendan comprar ni vender. Si falta información, el valor es "—" y el texto lo explica. Debajo se muestran las limitaciones, entre ellas que son datos sintéticos y que no es una recomendación de inversión.
- **Mapa de calor:** el tamaño de cada tile es el monto operado del día y el color, la variación diaria, con tope de color en ±4 %. Solo entran instrumentos en ARS. El índice queda fuera porque no tiene monto operado. Los que cotizan en otra moneda quedan fuera porque el contrato no tiene tipo de cambio para sumarlos con los montos en ARS. La pantalla lista los excluidos con su motivo y explica la ponderación.
- **Comparador:** el índice más hasta 3 especies, en base 100 al inicio del período, sobre las fechas comunes a todas las series (las últimas 252 ruedas más la de referencia). Cada serie queda en su moneda de negociación; no se convierte.

## Fuera de alcance

- E5: sector y peso de cada instrumento, series de referencia como el dólar o el riesgo país, e instrumentos del exterior. Requieren ampliar el contrato.
- Datos reales.
- Tiempo real: la página muestra un dataset fijo y no se actualiza sola.

## Consecuencias

- Cada interacción, salvo el cursor y las flechas del panel, es una navegación completa con un pedido nuevo al servidor. Es simple y funciona sin JavaScript, a cambio de recargar la página.
- Las pruebas pueden fijar valores: `tests/unit/terminal/build.test.ts` prueba el modelo con el proveedor DEMO y `tests/ui/terminal.spec.ts` prueba el HTML servido por `next start`, incluido que dos pedidos iguales den el mismo HTML salvo nonces e ids de React.
- Los gráficos propios cubren solo lo que la terminal necesita. Un gráfico con zoom, desplazamiento o más indicadores obligaría a ampliar el código o a revisar esta decisión.
- Cambiar la semilla o la hora de referencia cambia lo que se ve y las capturas. Se hace solo en `config.ts`.
- Mientras el contrato no tenga tipo de cambio, el mapa de calor no puede mostrar los instrumentos en USD.

## Alternativas descartadas

- **`lightweight-charts`:** la proponía el borrador de planificación. Es una dependencia nueva y la TAREA-05 no la autoriza.
- **Estado en el cliente:** perdería los enlaces compartibles y el funcionamiento sin JavaScript, y obligaría a llevar el adaptador o una ruta de datos al cliente.
- **Leer el reloj del sistema para la hora de referencia:** haría la página no determinista y las capturas no reproducibles.

## Actualización: TAREA-14 (diferencias de B3 con Etapa 1)

- **Franja:** "DEMO · DATOS SINTÉTICOS · No es tiempo real", con "DATOS SINTÉTICOS" textual, como pide la política DEMO de Etapa 1.
- **Plazo de liquidación** (`settlementLabel`): "CI", "24H", "48H", "otro plazo" o "sin plazo" en el índice. Va junto a la moneda en la lista de instrumentos y en la ficha.
- **Amplitud del día** (`breadth`): cuántas especies suben, bajan y no cambian, sin el índice. Está en el panel lateral.
- **Estado de la rueda DEMO** (`session`), en la barra superior. `getSession` dice si el día es hábil, y la rueda está abierta si además la hora de referencia cae entre la apertura (incluida) y el cierre (excluido). El horario va en hora local y rotulado como simulado.
- **Ícono propio** (`src/app/icon.svg`): sin el 404 de `/favicon.ico` que Lighthouse marcaba en buenas prácticas.
