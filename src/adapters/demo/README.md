# adapters/demo/

Proveedor DEMO de `MarketDataProvider` y de `ReferenceDataProvider` (`src/domain/contracts.ts`): datos 100 % sintéticos y deterministas. Construido en B1 (TAREA-03) y ampliado en E5 (TAREA-07) con series de referencia, ADR y sectores. El mercado `EXTERIOR`, la clase `adr` y las series de referencia son ampliaciones DEMO posteriores a Etapa 1, autorizadas por Juan en la TAREA-07; el dólar informal y el riesgo país no tienen fuente real autorizada ([decisión 0010](../../../docs/decisiones/0010-referencias-adr-sectores-demo.md)). Este archivo es la **API pública**. El código de esta carpeta la implementa tal cual, y las pruebas se escriben contra ella, no contra detalles internos.

## Entrada

Archivo `src/adapters/demo/index.ts`. Exporta:

```ts
export interface DemoProviderOptions {
  /** Entero entre 0 y 4294967295. */
  seed: number;
  /** "Ahora" del dataset, en ISO UTC con Z (por ejemplo "2026-10-20T18:30:00Z" o "2026-10-20T18:30:00.000Z"). */
  asOfUtc: string;
}

export const DEMO_PROVIDER_ID: "jmg-demo";
/** 1.1.0 desde la TAREA-07. Los precios, barras y claves de los 10 instrumentos de 1.0.0 no cambiaron. */
export const DEMO_DATASET_VERSION: "1.1.0";
/** Primera fecha con datos: lunes 2000-01-03. */
export const DEMO_EPOCH_UTC: "2000-01-03T00:00:00.000Z";
/** Límite exclusivo de asOfUtc: acota la memoria y el CPU del generador. */
export const DEMO_MAX_AS_OF_UTC: "2100-01-01T00:00:00.000Z";
/** Máximo de barras que devuelve una sola llamada a getBars. */
export const DEMO_MAX_BARS: 50000;
/** Máximo de días que devuelve una sola llamada a getReferenceSeries. */
export const DEMO_MAX_REFERENCE_POINTS: 10000;

export type DemoProvider = MarketDataProvider & ReferenceDataProvider;
export function createDemoProvider(options: DemoProviderOptions): DemoProvider;
/** Una clave por instrumento, en el mismo orden que listInstruments({}): los 10 locales y después los 3 ADR. */
export function demoInstrumentKeys(): InstrumentKey[];
```

`createDemoProvider` lanza `RangeError` si `seed` no es un entero en ese rango, o si `asOfUtc` no es ISO UTC válido con `Z` (`YYYY-MM-DDTHH:mm:ss`, fracción opcional de 1 a 3 dígitos), es anterior a `DEMO_EPOCH_UTC` o es igual o posterior a `DEMO_MAX_AS_OF_UTC`. Los métodos asíncronos no lanzan: devuelven una promesa rechazada con `RangeError`.

El proveedor devuelto tiene `mode: "DEMO"` y `capabilities()` devuelve `{ resolutions: ["1m", "5m", "1D", "1W"], realtime: false }`.

## Formatos comunes

- Toda fecha y hora que devuelve el proveedor tiene el formato `YYYY-MM-DDTHH:mm:ss.sssZ`, en UTC y con milisegundos.
- Precios con 2 decimales. Volúmenes enteros y mayores o iguales a 0.
- **Determinismo:** con la misma `seed` y la misma `asOfUtc`, cada método devuelve exactamente lo mismo. Comparar con `JSON.stringify` da igual. Con otra `seed`, cambian los precios y los volúmenes, pero no el universo de instrumentos.
- **Nada posterior a `asOfUtc`:** solo existen barras completas, cuyo fin es anterior o igual a `asOfUtc`.

## Procedencia

Todo `DataProvenance` (barras, cotizaciones, sesión y series de referencia) es:

```ts
{
  mode: "DEMO",
  synthetic: true,
  provider: "jmg-demo",
  eventAtUtc: asOf,       // asOfUtc normalizado al formato común
  receivedAtUtc: asOf,
  publishedAtUtc: asOf,
  delay: { kind: "none" },
  quality: "ok",
  datasetVersion: `${DEMO_DATASET_VERSION}+seed.${seed}`, // por ejemplo "1.1.0+seed.42"
}
```

Sin `licenseId`: la propiedad no existe.

## Instrumentos (`listInstruments`, `demoInstrumentKeys`)

- 13 instrumentos fijos: los 10 locales de B1 (de al menos estas clases: `equity`, `cedear`, `sovereign_bond` e `index`) y, al final, 3 ADR (`adr`): `DEMOALFAADR`, `DEMOBETAADR` y `DEMOGAMMAADR`.
- `symbol` empieza con `DEMO`. `instrumentId` empieza con `demo-`. `name` termina en `(sintético)`. Ningún ticker, emisor ni nombre real.
- `bond` existe solo en las clases de bono, `cedear` solo en `cedear`, `option` solo en `option` y `adr` solo en `adr`. Si no aplica, la propiedad no existe. Los subyacentes de CEDEAR y opciones también son ficticios y empiezan con `DEMO`.
- `listInstruments({ assetClass })` filtra por clase; `listInstruments({})` devuelve todos.
- **Sector** (`sector`, sintético): solo en `demo-alfa` (Finanzas), `demo-beta` y `demo-gamma` (Energía), y `demo-delta-cedear` y `demo-epsilon-cedear` (Tecnología). Bonos, opción, índice y ADR no lo tienen.
- Los 10 locales tienen `market: "BYMA"`. Los ADR tienen `market: "EXTERIOR"`, `tradingCurrency: "USD"`, `settlement: "OTHER"` y no tienen `fxVenue`. En todos, el `instrumentId` de la clave coincide con el del instrumento. El índice usa `settlement: "OTHER"`, porque no se liquida. Una clave es válida solo si coincide exactamente, sin campos de más ni de menos.

## Barras (`getBars`)

- **Sesión:** de lunes a viernes, de 14:00 a 20:00 UTC (11:00 a 17:00 en Buenos Aires, que no tiene horario de verano). No hay feriados.
- **Comienzo de cada barra (`startUtc`):**
  - `1m`: cada minuto, de 14:00 a 19:59. Son 360 por día.
  - `5m`: cada 5 minutos, de 14:00 a 19:55. Son 72 por día.
  - `1D`: `YYYY-MM-DDT14:00:00.000Z` de cada día hábil.
  - `1W`: el lunes de cada semana a las 14:00 UTC. La barra cubre de lunes a viernes.
- **Agregación:** `5m`, `1D` y `1W` agregan las barras de `1m`. `o` es el primer `o`, `h` el máximo, `l` el mínimo, `c` el último `c` y `v` la suma.
- **Rango:** se devuelven las barras completas con `fromUtc ≤ startUtc < toUtc`, ordenadas por `startUtc` ascendente.
  - Si `fromUtc > toUtc`, o alguna fecha no es ISO UTC válida, se lanza `RangeError`.
  - Si `fromUtc === toUtc`, se devuelve una lista vacía.
  - Antes de `DEMO_EPOCH_UTC` no hay barras.
  - Si el resultado superaría `DEMO_MAX_BARS` barras, se lanza `RangeError`.
- **Invariantes:** `l ≤ min(o, c)`, `max(o, c) ≤ h`, todos los precios mayores que 0, y `v` entero mayor o igual a 0. En `index`, `v` es 0.
- **`barId`:** `` `${instrumentId}:${resolution}:${startUtc}` ``. Es estable y único.
- Una clave que no coincide exactamente con una de `demoInstrumentKeys()` lanza `RangeError`.

## Cotizaciones (`getQuotes`)

- Devuelve una cotización por clave, en el mismo orden. Una clave desconocida lanza `RangeError`.
- **Día de referencia `D`:** el último día hábil con al menos una barra de `1m` completa hasta `asOfUtc`.
- **Campos:**
  - `last`: el `c` de la última barra de `1m` completa de `D`.
  - `open`, `high` y `low`: el `o` de la primera barra, el máximo y el mínimo de las barras de `1m` de `D` hasta ese momento.
  - `volume`: la suma de los `v`. `turnover`: la suma de `v × c`, con 2 decimales.
  - `prevClose`: el `c` del último `1m` del día hábil anterior a `D`. Es `null` solo si `D` es el primer día del dataset.
  - `bid` y `ask`, alrededor de `last`, con `0 < bid < ask`. `bidSize` y `askSize` son enteros mayores que 0.
- **Consecuencia:** `low ≤ last ≤ high`, y la cotización coincide con la barra de `1m` más reciente.
- **`index`:** `bid`, `ask`, `bidSize`, `askSize`, `volume` y `turnover` son `null`, porque un índice no se negocia. En las demás clases, ningún campo es `null`, salvo el caso de `prevClose` de arriba.
- **Sin día de referencia:** si `asOfUtc` es anterior al fin de la primera barra (`2000-01-03T14:01:00.000Z`), no hay día `D`. En ese caso todos los campos de precio y volumen son `null`, y la clave y la procedencia se devuelven igual.

## ADR

- `meta.adr`: `localInstrumentId` (la acción local), `ratio` (acciones locales por ADR: 100, 20 y 25) y la fuente del ratio, también sintética.
- **Precio:** cada barra de `1m` del ADR es la de su acción local en el mismo minuto × `ratio` ÷ CCL del día × e^(diferencia), redondeada a 2 decimales con los invariantes OHLC de siempre. La diferencia es un AR(1) diario propio del ADR, con desvío cercano al 0,4 %. El volumen es el de la local ÷ `ratio`. Las puntas usan los mismos factores que la local.
- **Mismo instante:** la cotización de un ADR y la de su acción local salen del mismo minuto de referencia, así que el CCL implícito (local × ratio ÷ ADR) compara precios del mismo instante.
- El CCL del día en curso se usa para formar el precio del ADR, pero no se publica hasta el cierre: `getReferenceSeries` sigue devolviendo solo días completos.
- **Simplificación:** el ADR usa la misma sesión y el mismo calendario que BYMA.

## Series de referencia (`listReferenceSeries`, `getReferenceSeries`)

- **Series:** `fx_official`, `fx_mep`, `fx_ccl` y `fx_informal`, en `ARS_per_USD` con 2 decimales, y `country_risk`, en puntos básicos enteros y nunca menor que 100. Todas diarias y con nombre terminado en `(sintético)`.
- `getReferenceSeries(seriesId, fromDateLocal, toDateLocal)` devuelve un punto por día hábil completo entre las dos fechas, ambas incluidas: `{ dateLocal, atUtc, value }`, donde `atUtc` es el cierre de la sesión de ese día (`${dateLocal}T20:00:00.000Z`).
  - **Solo días completos:** un día aparece cuando su sesión cerró en `asOfUtc`. A las 15:30 del 20/10/2026, el último punto es el del 19/10/2026.
  - Fines de semana, días anteriores a `DEMO_EPOCH_UTC` y días futuros no tienen punto. Nada se rellena con 0.
  - **Validación:** `RangeError` si la serie no existe, si una fecha no es `YYYY-MM-DD` válida, si `fromDateLocal > toDateLocal` o si el resultado superaría `DEMO_MAX_REFERENCE_POINTS` días.
- **Modelo:**
  - Oficial: paseo geométrico sin deriva desde 1000, con volatilidad diaria de 0,4 %.
  - MEP: oficial × e^(brecha), con una brecha AR(1) que vuelve al 5 %.
  - CCL: oficial × e^(brecha MEP + diferencial), con un diferencial AR(1) que vuelve al 1 %.
  - Informal: oficial × e^(brecha), con una brecha AR(1) propia que vuelve al 4 %.
  - Riesgo país: AR(1) en logaritmo alrededor de 800 pb.
- **Flujos:** cada proceso usa la subsemilla `` `${seed}|ref|${nombre}|daily` ``, y la diferencia de cada ADR, `` `${seed}|${instrumentId}|basis` ``. Ninguno comparte flujo con los instrumentos de B1, así que estos no cambiaron.

## Sesión (`getSession`)

- `dateLocal` es `YYYY-MM-DD`, la fecha de Buenos Aires. Si no es una fecha válida, se lanza `RangeError`.
- `open` es `true` de lunes a viernes y `false` los sábados y domingos. Es un atributo del día: no depende de `asOfUtc`.
- `opensAtUtc` es `${dateLocal}T14:00:00.000Z` y `closesAtUtc` es `${dateLocal}T20:00:00.000Z`, también en los días cerrados, como horario nominal.
- `timezone` es `"America/Argentina/Buenos_Aires"`.
- Feriados: fuera de alcance en B1. Todo día de lunes a viernes cuenta como hábil.

## Generador

Las reglas son fijas y la decisión `docs/decisiones/0007-generador-demo.md` las documenta:

- **PRNG:** `mulberry32`, con estado de 32 bits. Cada flujo usa una subsemilla de FNV-1a de 32 bits sobre el texto `` `${seed}|${instrumentId}|${YYYY-MM-DD}` ``, o `` `${seed}|${instrumentId}|daily` `` para la serie diaria.
- **Serie diaria:** el cierre de cada día sale del anterior, por un paseo aleatorio geométrico con volatilidad propia de cada instrumento. Se recorre desde `DEMO_EPOCH_UTC` con un único flujo por instrumento. La apertura de cada día parte del cierre anterior con un pequeño salto.
- **Intradiario:** las 360 barras de `1m` de cada día unen la apertura con el cierre del día por un puente browniano, con su propio flujo por día. Así cada día se calcula sin generar los anteriores al minuto.
- **Sin fuentes externas:** no se usa la aleatoriedad del sistema, el reloj del sistema, la red ni archivos externos. Todo sale de `seed` y `asOfUtc`.

## Restricciones de código

- TypeScript que Node ejecuta quitando los tipos: sin `enum`, `namespace` ni propiedades de parámetro en constructores. Los imports relativos llevan la extensión `.ts` y los tipos se importan con `import type`.
- Sin dependencias nuevas. Solo `src/domain/contracts.ts` y la biblioteca estándar.
