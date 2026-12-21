# 0007 · Generador DEMO determinista

**Fecha:** 20/10/2026 · **Estado:** aceptada · **Origen:** TAREA-03 (B1)

## Contexto

B1 necesita un proveedor DEMO que cumpla `MarketDataProvider` (`src/domain/contracts.ts`) sin datos reales de BYMA ni de emisores. La TAREA-03 exige que la misma `seed` y la misma `asOfUtc` den exactamente la misma salida, y prohíbe en `src/adapters/demo/` la aleatoriedad del sistema, el reloj del sistema, la red y los archivos externos.

Además, el proveedor tiene que responder rápido a pedidos de cualquier rango, desde el 3 de enero de 2000 hasta `asOfUtc`, en resoluciones de `1m`, `5m`, `1D` y `1W`.

La API pública está fijada en `src/adapters/demo/README.md`. Esta decisión explica el algoritmo, la semilla, los parámetros y los límites. El código está en `src/adapters/demo/`: `prng.ts`, `generator.ts`, `instruments.ts` y `provider.ts`.

## Decisión

### Semilla y generador pseudoaleatorio (`prng.ts`)

- **PRNG:** `mulberry32`, con estado de 32 bits. Es corto, rápido y se escribe en pocas líneas sin dependencias.
- **Normales:** Box–Muller sobre dos uniformes de `mulberry32`. Usa `Math.sqrt`, `Math.log`, `Math.cos` y `Math.sin`, y aprovecha los dos valores de cada par.
- **Subsemillas:** cada flujo arranca de un hash FNV-1a de 32 bits sobre los bytes UTF-8 de un texto fijo:
  - `` `${seed}|${instrumentId}|daily` `` para la serie diaria de un instrumento.
  - `` `${seed}|${instrumentId}|${YYYY-MM-DD}` `` para el intradiario de un día.
- Así, cada instrumento y cada día tienen su propio flujo. Cambiar un instrumento o un día no altera los demás.
- `seed` es un entero entre 0 y 4294967295. Fuera de ese rango, `createDemoProvider` lanza `RangeError`.

### Universo (`instruments.ts`)

Diez instrumentos ficticios, fijos y que no dependen de la semilla. Los parámetros son por instrumento:

| Símbolo         | Clase            | Precio inicial | `dailyVol` | `gapVol` | Spread (bps) | Volumen medio por minuto |
| --------------- | ---------------- | -------------- | ---------- | -------- | ------------ | ------------------------ |
| `DEMOALFA`      | `equity`         | 1250           | 0,021      | 0,006    | 20           | 1800                     |
| `DEMOBETA`      | `equity`         | 640            | 0,024      | 0,007    | 20           | 2400                     |
| `DEMOGAMMA`     | `equity`         | 215            | 0,027      | 0,008    | 20           | 3100                     |
| `DEMODELTAC`    | `cedear`         | 4300           | 0,018      | 0,009    | 30           | 900                      |
| `DEMOEPSIC`     | `cedear`         | 2150           | 0,020      | 0,010    | 30           | 700                      |
| `DEMOZETA31`    | `sovereign_bond` | 72             | 0,009      | 0,003    | 15           | 5000                     |
| `DEMOETA36D`    | `sovereign_bond` | 58             | 0,011      | 0,004    | 20           | 3500                     |
| `DEMOTHETA28`   | `corporate_bond` | 94             | 0,006      | 0,002    | 25           | 1200                     |
| `DEMOALFAC1500` | `option`         | 95             | 0,045      | 0,015    | 80           | 300                      |
| `DEMOINDICE`    | `index`          | 10000          | 0,016      | 0,004    | —            | 0                        |

- `dailyVol` es la volatilidad diaria del logaritmo del precio, de cierre a cierre. `gapVol` es la del salto de apertura.
- El índice usa `settlement: "OTHER"`, porque no se liquida, y no tiene puntas, tamaños, volumen ni monto.
- La opción `DEMOALFAC1500` es una serie de precios propia: no se calcula a partir de `DEMOALFA` ni con un modelo de opciones.

### Serie diaria (`generator.ts`)

- Paseo aleatorio geométrico **sin deriva**, con un único flujo por instrumento, recorrido desde `DEMO_EPOCH_UTC` (lunes 2000-01-03).
- Por cada día hábil se sacan dos normales, `z1` y `z2`:
  - apertura = cierre anterior · e^(`gapVol` · `z1`)
  - cierre = cierre anterior · e^(`dailyVol` · `z2`)
- El "cierre anterior" del primer día es el precio inicial de la tabla.
- La serie diaria se guarda en memoria por instancia del proveedor y se extiende a medida que se piden días.

### Intradiario

- Las 360 barras de `1m` de cada día hábil (14:00 a 19:59 UTC) unen la apertura con el cierre del día por un puente browniano en logaritmo, con el flujo propio de ese día.
- El desvío de cada minuto es `dailyVol / √360`.
- Mechas: el máximo de cada minuto es `max(o, c)` por un factor e^(desvío · `wick` · U), y el mínimo, `min(o, c)` por e^(−desvío · `wick` · U), con U uniforme en [0, 1). `wick` va de 0,5 (índice) a 1 (opción).
- Volumen: el volumen medio por minuto, por una curva en forma de U (más actividad al abrir y al cerrar) y por un ruido uniforme entre 0,3 y 1,7. Redondeado a entero. En el índice es 0.
- Cada día se calcula sin generar al minuto los días anteriores: solo hace falta la serie diaria, que es barata.

### Agregación

- `5m`, `1D` y `1W` agregan las barras de `1m`: `o` es el primer `o`, `h` el máximo, `l` el mínimo, `c` el último `c` y `v` la suma.
- Por construcción, las invariantes OHLC de `1m` se conservan en las resoluciones mayores.

### Redondeo, tick y piso

- Precios redondeados a 2 decimales: el tick es 0,01.
- Piso de 0,01: ningún precio baja de ahí.
- Las invariantes OHLC se fuerzan sobre los valores ya redondeados: `h` es al menos `max(o, c)` y `l` es como mucho `min(o, c)`.

### Cotizaciones (`provider.ts`)

- Medio spread = `last · spreadBps / 20000`, redondeado a 2 decimales y nunca menor que 0,01.
- `bid` = `last` − medio spread, con piso de 0,01. `ask` = `last` + medio spread. Si el redondeo los igualara, `ask` pasa a `bid` + 0,01. Así siempre `0 < bid < ask`.
- `bidSize` y `askSize`: el volumen del último minuto más el volumen medio por minuto, por un factor entre 0,2 y 0,8 sacado del flujo del día. Enteros y al menos 1.

### Tiempo y versión

- `asOfUtc` es el "ahora" del dataset. Solo existen barras completas, cuyo fin es anterior o igual a `asOfUtc`. El proveedor nunca consulta el reloj del sistema.
- `datasetVersion` es `"1.0.0+seed.<seed>"`, por ejemplo `"1.0.0+seed.42"`.
- **Regla:** todo cambio del algoritmo o de los parámetros que cambie la salida obliga a subir `DEMO_DATASET_VERSION`.

### Casos límite

- **Cotización sin día de referencia:** si `asOfUtc` es anterior al fin de la primera barra (`2000-01-03T14:01:00.000Z`), todos los campos de precio y volumen son `null`. La clave y la procedencia se devuelven igual.
- **Índice:** `settlement: "OTHER"`. En sus cotizaciones, `bid`, `ask`, `bidSize`, `askSize`, `volume` y `turnover` son `null`.
- **Errores:** `createDemoProvider` lanza `RangeError` en forma sincrónica. Los métodos asíncronos (`listInstruments`, `getQuotes`, `getBars` y `getSession`) no lanzan: devuelven una promesa rechazada con `RangeError`.

## Límites

- **`asOfUtc` anterior a `DEMO_MAX_AS_OF_UTC` = `"2100-01-01T00:00:00.000Z"`, exclusivo.** Una `asOfUtc` igual o posterior lanza `RangeError`. Motivo: en la revisión de seguridad, `seguridad-politica` midió que una `asOfUtc` en el año 9999 llevaba el proceso a unos 873 MB y una llamada a `getBars` a 16 segundos. Todo se calcula en forma sincrónica y la serie diaria se recorre desde 2000, así que el costo crece con la distancia entre la época y `asOfUtc`.
- **Sin feriados.** Todo día de lunes a viernes es hábil. Los feriados argentinos quedan fuera de alcance en B1.
- **Sin horario de verano.** Argentina no lo usa: la sesión es siempre de 11:00 a 17:00 en Buenos Aires, es decir de 14:00 a 20:00 UTC.
- **Máximo de 50 000 barras por llamada** (`DEMO_MAX_BARS`). Un pedido más grande lanza `RangeError`. Por ejemplo, un año de `1m` son unas 94 000 barras y hay que pedirlo en partes.
- **No es un modelo de mercado realista.** No hay deriva, saltos por noticias, volatilidad que cambie con el tiempo, correlación entre instrumentos, dividendos, cortes de cupón, vencimientos ni subastas. Los bonos no convergen a la par y la opción no depende de su subyacente. Sirve para probar pantallas y motores, no para sacar conclusiones de mercado.
- **Determinismo con el mismo motor JS.** La salida es idéntica entre corridas con el mismo motor de JavaScript. Las operaciones de 32 bits (`mulberry32` y FNV-1a, con `Math.imul`) son exactas en cualquier motor. Pero el generador usa `Math.log`, `Math.exp`, `Math.sqrt`, `Math.cos` y `Math.sin`, cuya precisión la especificación de JavaScript no fija: podrían diferir en el último bit entre motores distintos. No se garantiza la igualdad bit a bit entre, por ejemplo, Node y un navegador.

## Consecuencias

- Las pruebas pueden comparar salidas completas con `JSON.stringify`, sin tolerancias.
- Una captura de pantalla o un informe se reproduce con solo anotar `seed` y `asOfUtc`.
- El costo de un pedido intradiario crece con el largo de la serie diaria desde 2000, no con los minutos desde 2000. El tope de 2100 acota ese costo.
- Cambiar el algoritmo o los parámetros cambia los datos: obliga a subir `DEMO_DATASET_VERSION` y a revisar las pruebas que fijan valores.

## Alternativas descartadas

- **Aleatoriedad del sistema:** no es reproducible y la TAREA-03 la prohíbe.
- **Datos reales o grabados:** violan la regla de no usar datos, tickers ni APIs de BYMA o de emisores, y un archivo grabado sería una fuente externa.
- **Generar cada minuto desde la época:** también es determinista, pero un pedido de un día reciente obligaría a recorrer millones de minutos desde 2000. El puente browniano por día evita ese costo.
