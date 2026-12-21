# 0011 · EMA 9/50/200 y MACD en el gráfico (B5)

**Fecha:** 22/10/2026 · **Estado:** aceptada · **Origen:** TAREA-10

## Contexto

La historia B5 del documento de Etapa 1 (P, sección "Backlog priorizado y criterios de aceptación") es la "Ficha con gráfico, EMA 9/50/200 y MACD", "P0 — MVP demo". Su criterio de aceptación dice: "Indicadores probados contra series de referencia; reglas explícitas para períodos insuficientes, splits y discontinuidades de la serie; solo temporalidades declaradas". El anexo de O pide lo mismo.

Hasta la TAREA-09, el gráfico tenía medias simples de 20 y 50 ([decisión 0009](0009-terminal-demo.md)), y la [decisión 0010](0010-referencias-adr-sectores-demo.md) registró EMA y MACD como alcance pendiente. El plan lo revisaron Claude y Codex en conjunto.

## Decisión

### Definiciones (`src/engines/indicators.ts`)

Las funciones son puras y devuelven una salida del mismo largo que la entrada. Las posiciones se cuentan desde 1.

- **`ema(valores, n)`:**
  - α = 2 / (n + 1);
  - la semilla es la media simple de los primeros `n` valores;
  - es válida desde la barra `n`.
- **`macd(cierres, 12, 26, 9)`:**
  - la línea es EMA 12 − EMA 26, válida desde la barra 26;
  - la señal es la EMA 9 de la línea, válida desde la barra 34. Se siembra con la media de los primeros 9 valores de la línea;
  - el histograma es línea − señal, también desde la barra 34;
  - la línea existe antes que la señal.
- **Casos especiales:**
  - con un período inválido, toda la salida es `null`. En `macd` basta con que lo sea cualquiera de los tres;
  - un `null` o un valor no finito es una **discontinuidad**: esa posición queda `null` y la media vuelve a sembrarse con los `n` valores siguientes;
  - nunca se rellena con 0.

### Calculable y calentado

- **Calculable:** un indicador lo es desde su primera posición válida.
- **Calentado:** el gráfico lo muestra solo cuando tiene detrás **4 × período observaciones seguidas**, es decir 3 × período actualizaciones después de la semilla. La semilla queda pesando (1 − α)^(3n) ≈ e^−6, cerca del 0,25 %. Los umbrales son:
  - EMA 9: 36 observaciones;
  - EMA 50: 200;
  - EMA 200: 800.
- **MACD:** se exige a la vez la EMA lenta calentada (4 × 26 = 104) y 36 valores de línea (26 − 1 + 36 = 61). Se muestra desde la observación 104.
- **Antes de calentarse,** el punto queda sin valor: el trazo no se dibuja y la tabla muestra "—". Una nota (`indicatorNote`) dice qué indicador no tiene historia suficiente y cuántas observaciones seguidas pide.
- **Prueba:** contra una historia desde 2005, la EMA 200 y el MACD del gráfico difieren menos del 0,3 %, y la EMA 9 es igual con una tolerancia de 1e-9.

### Historia que se pide

| Constante (`build.ts`) | Antes | Ahora | Por qué                                                                                                                   |
| ---------------------- | ----- | ----- | ------------------------------------------------------------------------------------------------------------------------- |
| `DAILY_LOOKBACK`       | 520   | 1060  | 1A (252 ruedas) + 800 de calentamiento + margen                                                                           |
| Semanas de 5A          | 312   | 1064  | 260 + 800 + 4                                                                                                             |
| `REFERENCE_YEARS`      | 7     | 21    | Cubre los CCL de las ~20,4 años de días que se convierten en 5A en USD (unos 5300 por serie, debajo del límite de 10.000) |

- **Con la hora de referencia de la terminal,** las EMA y el MACD están calentados desde el primer punto de 1M, 3M, 1A y 5A, en pesos y en USD. Lo prueban las pruebas de modelo y la de interfaz 38.
- **El resto del modelo no cambia:** la lectura, el comparador, los paneles y la cinta dan la misma huella que con el código de la TAREA-09. Lo prueba `ema-macd-model.test.ts`.
- **Con una hora de referencia cercana a la época del proveedor** (enero de 2000) no hay historia suficiente. Los indicadores empiezan más tarde y la nota lo dice.

### Temporalidades declaradas

- **Barras diarias** (1M, 3M y 1A): los períodos son ruedas.
- **Barras semanales** (5A): los períodos son semanas. El rótulo lo dice: "EMA 9 semanas".
- **Barras de 5 minutos** (1D y 1S): no se calculan. Es una decisión de alcance: B5 habla de la ficha, y con barras de 5 minutos una EMA 200 abarca menos de 3 ruedas. El control queda deshabilitado y dice "EMA y MACD: no se calculan en 1D, que usa barras de 5 minutos".

### Splits

- El proveedor DEMO no genera splits. La evidencia principal es el generador (`src/adapters/demo/generator.ts`): la serie diaria es un "paseo aleatorio geométrico sin deriva", donde cada apertura y cada cierre salen del cierre anterior, y no hay ningún paso de eventos corporativos.
- Lo complementa el contrato: no tiene eventos corporativos, y las barras solo traen precio y volumen (`barId`, `startUtc`, `o`, `h`, `l`, `c` y `v`). Una prueba verifica las claves de las barras.
- No se infieren splits por saltos de precio, y no hay un ajuste que prometer.
- Con datos reales, el ajuste por eventos corporativos es un requisito de la compuerta G3.

### Discontinuidades en USD

- **Ruedas omitidas.** La conversión omite las ruedas que no tienen un CCL publicado antes de su apertura (decisión 0010). `breaksAfterDrops` marca el punto siguiente a cada omisión. `windowed` agrega ahí un `null`, para que los indicadores se reinicien, y marca el punto con `gapBefore`. El gráfico corta en ese punto el precio (línea y área, con `segmentedLinePath` y `segmentedAreaPath`) y los indicadores: no une los extremos de una omisión. Las omisiones del comienzo de la serie no cortan nada.
- **5A.** Cada día se convierte con su CCL antes de agregar. Una semana entra si tiene al menos un día convertido, y se arma con esos días. Si una semana no tiene ninguno, la siguiente lleva un corte.
- **Falta de un cierre de CCL.** Si hay uno anterior utilizable, la rueda se convierte con él y no se omite nada.
- **Fines de semana.** No son discontinuidades: no son ruedas.
- **Hora de referencia de la terminal.** No hay omisiones dentro de la historia pedida. La conversión también omite una rueda cuando el último CCL publicado no es mayor que 0 (0, negativo o `NaN`: `convertToUsd` exige `value > 0`), aunque haya uno anterior. Las pruebas lo usan con un proveedor de prueba que envuelve al DEMO, sin cambiarlo, y le pone en 0 el CCL de algunas fechas. Así recorren la conversión, la agregación y el modelo:
  - en diario (1A): una semana completa y una rueda suelta omitidas. Faltan las ruedas, el punto siguiente abre un tramo y los indicadores se reinician;
  - en semanal (5A): la semana completa falta y corta. La semana parcial entra sin corte, con apertura, máximo, mínimo y cierre de sus días convertidos;
  - el motor (`macd` con un corte) y los trazos (`segments`) tienen pruebas propias.

### Gráfico

- **EMA 9, 50 y 200** sobre el precio. Cada una tiene su color y su trazo: sólido, guiones y puntos. `medias=0` las oculta, solo a ellas.
- **Panel de MACD (12, 26, 9),** debajo del volumen:
  - comparte el eje temporal con el precio;
  - tiene un eje propio con el cero siempre visible;
  - la línea es continua, la señal va con guiones, y el histograma va en verde o en rojo;
  - la precisión es de 4 cifras significativas (`macdDecimals`): en USD, el MACD de DEMOALFA vale unos 0,003.
- **Leyendas, lectura del cursor, anuncios y etiqueta del SVG:** nombran los indicadores visibles.
- **Tabla alternativa:**
  - suma las columnas de EMA, cuando se muestran, y de MACD, señal e histograma;
  - su scroll local es una región con nombre ("Datos del gráfico"). En Chrome se llega con Tab y se desplaza con las flechas: se comprobó con Chrome sin interfaz.

### Lectura descriptiva

Las tarjetas siguen con **medias simples**: tendencia con 50 y 200, y cruce de 20 y 50. No se migran. B6 no exige esa migración.

## Consecuencias

- **Observación de la auditoría (ronda 2), fuera del alcance de la TAREA-10:** `convertToUsd` (`src/engines/fx.ts`, TAREA-07) acepta un CCL `Infinity`, porque `Infinity > 0`. La rueda no se omite y sus precios quedan en 0. El proveedor DEMO no genera ese valor. Corregirlo requiere una TAREA que autorice cambiar el motor de conversión.

- Cada página pide más barras. Se midió con `next start` del build de producción, en Windows, con 3 pedidos por URL. `/` tarda de 0,09 a 0,12 s, y `/?rango=5A&moneda=usd` de 0,13 a 0,15 s. El índice en USD en 5A tarda 0,33 s en el primer pedido y de 0,16 a 0,20 s en los siguientes.
- B6, el radar, puede usar `ema` y `macd` del motor.
- Si cambia el factor de calentamiento, cambian la historia pedida y los umbrales de la nota. Todo sale de `WARM_FACTOR`.

## Alternativas descartadas

- **Mostrar la EMA desde que es calculable:** la semilla de la EMA 200 pesaría mucho en los primeros puntos, y el trazo cambiaría según cuánta historia se pidió.
- **Calcular sobre toda la historia desde la época del proveedor:** es exacto, pero pide unas 6800 barras diarias por instrumento en cada página, sin una mejora visible frente al calentamiento.
- **Calcular en 1D y 1S:** con barras de 5 minutos, las EMA largas mezclarían varias ruedas y la apertura. B5 no lo pide.
