# 0010 · Series de referencia, ADR y sectores en el proveedor DEMO

**Fecha:** 22/10/2026 · **Estado:** aceptada · **Origen:** TAREA-07 (E5) · **Actualizada:** TAREA-09, con la comparación con Etapa 1 y los rótulos

## Contexto

La TAREA-05 dejó afuera E5 porque necesitaba ampliar el contrato ([decisión 0009](0009-terminal-demo.md)). La TAREA-07 lo autoriza: dólares y brecha (oficial, MEP, CCL e informal), riesgo país, selector de moneda del gráfico (Pesos o USD CCL), sectores y ADR con CCL implícito. Todo con datos sintéticos y deterministas del proveedor DEMO.

Juan decidió:

- **D1:** se mantienen los 10 instrumentos locales y se agregan solo tres ADR: `DEMOALFAADR`, `DEMOBETAADR` y `DEMOGAMMAADR`.
- **D2:** se incluye «Dólar informal (sintético)».
- **D3:** se autoriza tocar `src/domain/contracts.ts` y `src/adapters/demo/`, solo con ampliaciones aditivas.

La TAREA fija además cinco precisiones obligatorias: preservación de los 10 instrumentos, fecha real de cada dato, reglas de conversión, validación sin rellenos con cero y reparto entre subagentes.

`src/domain/contracts.ts` declara como fuente el documento de Etapa 1, que no está en el repositorio. Ninguna de estas ampliaciones sale de ese documento: son ampliaciones DEMO posteriores, autorizadas por Juan. La TAREA-09 las comparó con él (última sección).

## Decisión

### Ampliaciones aditivas del contrato

Todas agregan miembros o campos opcionales. Ninguna cambia un campo existente. Cada una lleva en el código un comentario. Desde la TAREA-09 dice "Ampliación DEMO posterior a Etapa 1, autorizada por Juan en la TAREA-07 (decisión 0010)"; antes decía "Contrastar con el documento de Etapa 1".

- **`ReferenceDataProvider`**, una interfaz aparte de `MarketDataProvider`, con `listReferenceSeries()` y `getReferenceSeries(seriesId, fromDateLocal, toDateLocal)`. Tipos nuevos: `ReferenceSeriesId` (`fx_official`, `fx_mep`, `fx_ccl`, `fx_informal` y `country_risk`), `ReferenceSeriesMeta` (unidad `ARS_per_USD` o `bps`, frecuencia `1D`) y `ReferencePoint` (`dateLocal`, `atUtc` y `value`).
  - Las series no son instrumentos: no tienen puntas, volumen ni liquidación.
  - `MarketDataProvider` no cambia: ni métodos ni firmas.
  - No hay método de "último valor": el último valor es el último punto, y el cambio diario es la resta de los dos últimos.
  - Brecha y conversión no están en el contrato: las calcula un motor puro (`src/engines/fx.ts`).
- **`Market`** suma `"EXTERIOR"`. Es genérico a propósito: no nombra una bolsa real.
- **`AssetClass`** suma `"adr"`.
- **`meta.adr`:** `{ localInstrumentId, ratio, ratioSource, ratioAsOfUtc }`, con la misma forma que `cedear`. `ratio` es la cantidad de acciones locales por cada ADR. Un ADR no lleva `fxVenue` en su clave.
- **`meta.sector`:** `{ sectorId, name }`, solo en `equity` y `cedear`.

El proveedor DEMO implementa las dos interfaces en la misma instancia (`DemoProvider = MarketDataProvider & ReferenceDataProvider`), porque el precio de los ADR depende del CCL. Es un supertipo de lo que devolvía antes: los usos existentes no cambian.

### Modelo sintético

Lo detalla la API pública del adaptador ([`src/adapters/demo/README.md`](../../src/adapters/demo/README.md)). En resumen:

| Serie       | Modelo                                                                             |
| ----------- | ---------------------------------------------------------------------------------- |
| Oficial     | Paseo geométrico sin deriva desde 1000, con volatilidad diaria de 0,4 %            |
| MEP         | Oficial × e^(brecha), con una brecha AR(1) que vuelve al 5 %                       |
| CCL         | Oficial × e^(brecha MEP + diferencial), con un diferencial AR(1) que vuelve al 1 % |
| Informal    | Oficial × e^(brecha), con una brecha AR(1) propia que vuelve al 4 %                |
| Riesgo país | AR(1) en logaritmo alrededor de 800 pb, con piso de 100 pb y valores enteros       |

- Los dólares se redondean a 2 decimales. Todos los nombres terminan en "(sintético)".
- El CCL se arma sobre el MEP para que los dos queden cerca entre sí.
- **ADR:** cada barra de `1m` es la de su acción local en el mismo minuto × `ratio` ÷ CCL del día × e^(diferencia). La diferencia es un AR(1) diario propio de cada ADR, alrededor de 0 y con un desvío cercano al 0,4 %. El volumen es el de la local ÷ `ratio`. Ratios: 100 (`DEMOALFAADR`), 20 (`DEMOBETAADR`) y 25 (`DEMOGAMMAADR`).
  - El CCL del día en curso entra en el precio del ADR, pero no se publica hasta el cierre.
  - Simplificación: el ADR usa la misma sesión y el mismo calendario que BYMA.
- **Flujos propios:** cada proceso usa la subsemilla `` `${seed}|ref|${nombre}|daily` ``, y la diferencia de cada ADR, `` `${seed}|${instrumentId}|basis` ``. Ninguno comparte flujo con los 10 instrumentos de B1, así que sus valores no cambian ([decisión 0007](0007-generador-demo.md)).
- **Sectores sintéticos:** "Finanzas (sintético)" en `DEMOALFA`; "Energía (sintético)" en `DEMOBETA` y `DEMOGAMMA`; "Tecnología (sintético)" en `DEMODELTAC` y `DEMOEPSIC`. Bonos, opción, índice y ADR no tienen sector.
- **Universo:** `listInstruments({})` pasa de 10 a 13 instrumentos; los ADR van al final. La terminal filtra por `market`: `data.ts` pasa los 10 de `BYMA` a todo lo existente y los 3 de `EXTERIOR` solo a la tabla de ADR.

### Versión 1.1.0 y prueba de huella

- `DEMO_DATASET_VERSION` pasa de `1.0.0` a `1.1.0`: el dataset creció, pero las series existentes no cambiaron.
- `tests/unit/demo/preservation.test.ts` fija la huella de los 10 instrumentos originales, calculada sobre `main` (`9a94595`) antes de tocar el proveedor, con las semillas 42 y 7. Son hashes SHA-256 de las claves, los metadatos, las cotizaciones y las barras de `1m`, `5m`, `1D` y `1W`.
- La huella se calcula sin los dos campos que la TAREA permite cambiar: `sector` en los metadatos y `datasetVersion` en la procedencia. Una prueba aparte verifica esos cambios: la versión es `1.1.0+seed.42`, solo los cinco instrumentos autorizados tienen `sector` y ninguno de los 10 agregó `adr`.

### Publicación y fechas

- **Solo días completos:** `getReferenceSeries` devuelve un punto por día hábil cuya sesión cerró en `asOfUtc`. A las 15:30 del 20/10/2026, el último punto es el del 19/10/2026. `atUtc` es el cierre de la sesión de ese día (`20:00 UTC`).
- **Cada panel muestra la fecha real de su dato:**
  - dólares y riesgo país: "cierre del 19/10/2026", con la brecha contra el oficial del mismo día;
  - sectores: "20/10/2026 15:30 (rueda en curso)";
  - ADR: el instante común de las dos cotizaciones, y el CCL publicado como contexto con su propia fecha;
  - índice en USD CCL de la cinta: su cotización del 20/10/2026 15:30 con el CCL del cierre del 19/10/2026, y lo dice.
- Una cotización intradiaria del 20/10 nunca se rotula como cierre del 19/10.

### Conversión a USD CCL

La aplica `?moneda=usd` (predeterminado `ars`) en el gráfico y en la lectura descriptiva. Solo se convierten los instrumentos que cotizan en ARS; en los demás el selector aparece deshabilitado con su motivo.

- **Regla:** cada precio de la rueda D se divide por el CCL del último cierre publicado en o antes de la apertura de D. Es el último CCL disponible cuando se formó ese precio: nunca uno posterior. Vale igual para barras de `5m`, barras diarias y la cotización de la rueda en curso.
- **Último cierre explicado:** la rueda en curso usa el CCL del cierre anterior, el último publicado. La nota del gráfico lo dice, junto con las fechas del primer y el último CCL usados.
- **`5A`:** se piden barras diarias, se convierte cada día con su CCL y recién después se agregan por semana. No se usan las barras `1W` del proveedor.
- **Medias:** se recalculan sobre los precios convertidos.
- **Volumen:** no se convierte; conserva su unidad.
- **Sin CCL:** un punto sin un CCL publicado antes de su rueda se omite y la nota dice cuántas ruedas se omitieron. Si no queda ningún punto, el gráfico se muestra en pesos con el motivo. No se inventa una conversión ni se divide por cero.
- **Decimales adaptativos:** en USD CCL, el gráfico usa los decimales necesarios para que el precio más alto conserve 4 cifras significativas, entre 2 y 6. En la moneda de negociación siguen siendo 2. Desde la TAREA-08, las tarjetas de lectura usan la misma regla (`src/engines/precision.ts`).
- **Lectura descriptiva en USD:** las series del instrumento y del índice se convierten con la misma regla, y las limitaciones agregan que cada rueda se convirtió con el CCL del cierre anterior.

### Validación y límites

- `getReferenceSeries` rechaza con `RangeError` una serie que no existe, una fecha que no es `YYYY-MM-DD` válida, `fromDateLocal > toDateLocal` y un resultado de más de `DEMO_MAX_REFERENCE_POINTS = 10000` días. Como el resto de los métodos asíncronos, devuelve una promesa rechazada y no lanza.
- Fines de semana, días anteriores a `DEMO_EPOCH_UTC` y días futuros no tienen punto. Nada se rellena con 0.
- La terminal pide 7 años de cada serie: cubren `5A` en USD con el calentamiento de las medias y quedan muy por debajo del límite.
- Una serie sin cierres muestra "sin cierres publicados" y valores `null`. Brecha, cambio, implícito, desvío y variación de sector son `null` si falta un dato; nunca 0.

### ADR y CCL implícito

- **CCL implícito** = precio local (ARS) × ratio ÷ precio del ADR (USD).
- **Mismo instante:** la cotización del ADR y la de su acción local salen del mismo minuto de referencia. `build.ts` lo verifica comparando `eventAtUtc`; si no coinciden, la fila queda sin datos.
- **Desvío:** contra el promedio de los CCL implícitos disponibles, no contra el CCL publicado, que es un cierre anterior.
- **Lectura**, con umbral de ±0,3 % (un desvío de exactamente ±0,3 % cuenta como "En línea"): "Local por encima del promedio", "Local por debajo del promedio" y "En línea". Se evitó "cara/barata" porque suena a recomendación, y la terminal no recomienda.
- Cada fila enlaza a la acción local, conservando el resto de los parámetros.
- **Aclaración visible (TAREA-09):** «El CCL implícito no contempla costos de operación ni spread y no representa una oportunidad de operación.» Documenta una limitación. **No implementa** costos ni spread: ese requisito sigue pendiente (ver la última sección).

### Rótulos de la TAREA-09

- **«Función DEMO: sin fuente real autorizada»** en el dólar informal (fila del panel de dólares) y en el riesgo país (panel e ítem de la cinta). La procedencia nombra las dos series.
- **«Índice DEMO convertido a USD mediante CCL sintético»** en el ítem de la cinta y en el gráfico, este último solo con el índice seleccionado y la moneda USD. Si no hay un CCL publicado, el gráfico queda en pesos y no lleva el rótulo.
- Los textos salen del modelo de vista (`build.ts`). El contrato y el proveedor DEMO no cambian.

### Sectores

- Variación del día por sector, ponderada por monto operado (`sectorChanges` en `src/engines/sectors.ts`). Solo pesan los instrumentos con variación conocida y monto positivo en ARS; los demás se listan como excluidos.
- No se pondera por capitalización: exige un dato nuevo, las acciones en circulación, y en los CEDEAR mezclaría capitalizaciones del exterior. El monto operado ya existe en el contrato y es la misma ponderación del mapa de calor.
- **Limitación visible:** con 3 sectores y 5 instrumentos, el panel es ilustrativo. La pantalla lo dice.

### Motores nuevos

En `src/engines/`, puros y probados en `tests/unit/engines/reference.test.ts`:

- `fx.ts`: brecha, conversión a USD CCL con la regla de arriba, último cierre en o antes de un instante y agregación por clave.
- `adr.ts`: CCL implícito, desvío contra el promedio y lectura con umbral.
- `sectors.ts`: variación por sector ponderada por monto operado.
- `country-risk.ts`: cambio diario en pb, cierre de 252 ruedas antes y mínimo y máximo de las últimas 253, cada uno con su fecha.

## Fuera de alcance

- Caución: requiere la clase `repo`, que el proveedor no genera.
- Movimiento en vivo, feriados y sesión propia del mercado exterior.
- Más instrumentos locales (D1).
- Datos reales y APIs, incluidas las fuentes del ZIP de referencia.

## Consecuencias

- `MarketDataProvider` sigue igual. Un proveedor futuro puede no implementar `ReferenceDataProvider`; hoy `buildTerminalModel` pide las dos interfaces.
- La prueba de huella cubre los 10 instrumentos originales: cualquier cambio futuro del generador que altere sus valores la rompe. Los ADR y las series nuevas no entran en ella; los cubren `tests/unit/demo/reference.test.ts` y las demás pruebas del adaptador.
- Los ADR dependen del CCL interno del día, incluido el del día en curso que todavía no se publica. Si cambia el modelo del CCL, cambian los ADR.
- El mapa de calor sigue sin instrumentos en USD: los sectores y la conversión no lo cambiaron.
- La conversión puede omitir ruedas al comienzo del dataset, donde no hay un CCL anterior. Con la hora de referencia actual no pasa, pero la nota del gráfico lo cuenta si ocurre.

## Alternativas descartadas

- **Series de referencia dentro de `MarketDataProvider`:** obligaría a todo proveedor de mercado a darlas y mezclaría series sin puntas ni volumen con instrumentos.
- **Convertir con el CCL del mismo día:** el cierre de D se publica después de los precios de D. Usarlo sería mostrar un dato posterior al precio que convierte.
- **Ponderar sectores por capitalización:** necesita acciones en circulación, que el contrato no tiene, y en los CEDEAR mezcla capitalizaciones del exterior.
- **Agregar instrumentos para tener más sectores y ADR:** cambia el panel lateral, el mapa de calor y la cinta, y no hace falta para E5. Juan decidió mantener los 10 (D1).

## Comparación con el documento de Etapa 1 (TAREA-09)

Esta sección reemplaza la lista "Para contrastar con el documento de Etapa 1" de la TAREA-07. Los documentos se leyeron sin modificarlos y no se copiaron al repositorio.

| Sigla | Archivo                                                           | Título interno                                                                                                                                             |
| ----- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **P** | `BYMA Intelligence — Etapa 1 Auditoría, arquitectura y plan.docx` | "BYMA Intelligence — Etapa 1: Auditoría, arquitectura y plan (v2)". Es la referencia principal y la versión que cita `contracts.ts`                        |
| **O** | `BYMA_Intelligence_Etapa_1_Auditada_v2.docx`                      | "BYMA Intelligence — Etapa 1: Auditoría, arquitectura y plan", es decir, la versión original, seguida del "Anexo de auditoría independiente · versión 2.0" |

Cada afirmación lleva el documento, la sección y un fragmento textual breve.

**Punto de partida.** E5 (TAREA-07) es una **ampliación DEMO autorizada posteriormente por Juan**. Etapa 1 no prevé algunas cosas: eso no es un incumplimiento de la demo. Una función DEMO sin fuente real es válida si se rotula como tal. Pasa a ser un requisito recién para usar datos reales:

- P, "Política DEMO y licencias": los adaptadores reales "se habilitan únicamente con contrato firmado, revisión legal y la compuerta G3".

### 1. Incompatibilidades reales

**No quedan incompatibilidades sin autorizar.** El borrador de la TAREA-09 había clasificado dos diferencias como incompatibilidades. Las dos se reclasifican:

- **CCL implícito.** El borrador decía que Etapa 1 no menciona el CCL implícito y, al mismo tiempo, lo trataba como una regla incumplida. Etapa 1 contempla el valor relativo para más adelante, en P1. El CCL implícito de los ADR es una ampliación que Etapa 1 no menciona. Ver las secciones 2 y 3.
- **EMA y MACD.** Son alcance pendiente del plan, no un defecto de la terminal DEMO autorizada (sección 2).

Los cambios del contrato (`EXTERIOR`, `adr`, `meta.adr` y `meta.sector`) difieren del contrato de P. Son ampliaciones aditivas autorizadas por Juan en la TAREA-07 (D3), y figuran en la sección 3.

### 2. Lo que Etapa 1 contempla y sigue pendiente

| #   | Qué contempla Etapa 1                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Situación en la demo                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C1  | **EMA y MACD.** P, "Backlog priorizado y criterios de aceptación", historia B5: "Ficha con gráfico, EMA 9/50/200 y MACD", "P0 — MVP demo", con "Indicadores probados contra series de referencia". En O, el anexo, sección "3. Criterios de aceptación ampliados", pide "pruebas de EMA/MACD contra series de referencia"                                                                                                                                                                                               | **Alcance pendiente del plan original.** La terminal autorizada en la TAREA-05 usa medias simples de 20 y 50 ruedas. EMA y MACD no se implementaron, ni se implementan en la TAREA-09                                                                                                                                                                                                                                                   |
| C2  | **Valor relativo.** En P, sección "Benchmark y matriz comparativa", la fila "Valor relativo" dice "CEDEAR contra subyacente, caución contra LECAP". En la sección "Backlog priorizado y criterios de aceptación", la historia B10 es "Renta fija y valor relativo", "P1 — después del MVP", y depende de "B1 y reunión con BYMA". En O, la historia 9, "Valor relativo CEDEAR y caución contra LECAP", fija esta regla: "Sin ratio verificado no hay cálculo; costos y spread incluidos; nunca rotulado como arbitraje" | **Contemplado para después del MVP.** La demo no tiene ese módulo. El CCL implícito de los ADR se le parece, pero Etapa 1 no lo menciona (A3). La TAREA-09 agregó la aclaración «El CCL implícito no contempla costos de operación ni spread y no representa una oportunidad de operación.»: documenta una limitación y **no implementa** costos ni spread. "Arbitraje" no aparece en la interfaz, y una prueba de política lo controla |

### 3. Ampliaciones posteriores autorizadas (TAREA-07)

Etapa 1 no las menciona. No son incumplimientos: se documentan como ampliaciones DEMO.

| #   | Ampliación                                                                    | Relación con Etapa 1                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | `ReferenceDataProvider`, con dólar oficial, MEP, CCL e informal y riesgo país | Ninguno de los dos documentos tiene estas series. P menciona "Índice Dólar, Índice CCL, caución (3 filas)" solo como algo observado en Open BYMA (sección "Auditoría de Open BYMA"). Es compatible con O, sección "Contratos de datos": "Un proveedor implementa solo lo que su licencia cubre"                                                                                                                                                                       |
| A2  | `Market: "EXTERIOR"`, clase `adr` y `meta.adr`                                | P, "Contratos de datos": `type Market = 'BYMA' \| 'SENEBI'`, y `AssetClass` no incluye `adr`. Es una ampliación aditiva autorizada (D3). Los ratios siguen la regla de P, "Riesgos y dependencias": "Tabla de ratios versionada con fuente y fecha; sin ratio verificado no se calcula"                                                                                                                                                                               |
| A3  | ADR y CCL implícito                                                           | Etapa 1 no lo menciona. El "tipo de cambio implícito (MEP, CCL)" del anexo de O ("P0 · Identidad de instrumentos") es otra cosa: dónde se liquida un precio en USD ("que no son monedas"). En la demo, `fxVenue` se omite en los ADR, y P lo permite ("Contratos de datos": "`fxVenue?: FxSettlementVenue; // solo para especies en USD`"). Lo más cercano es el valor relativo de C2                                                                                 |
| A4  | Sectores (`meta.sector`) ponderados por monto operado                         | Etapa 1 no habla de sectores. Es la conclusión de revisar los dos textos completos: ni P ni O contienen la palabra "sector". En P, la sección "Contratos de datos" define `InstrumentMeta` con "`instrumentId`, `assetClass`, `name`, `metadataVersion`, `validFromUtc`" y "Campos solo de su clase", sin sector. La sección "Benchmark y matriz comparativa" enumera las capacidades, desde búsqueda y ficha hasta valor relativo y carteras, y ninguna es sectorial |
| A5  | Series publicadas solo para días completos                                    | Compatible con P, "Fuentes de datos y licencias": «Si la fuente falla, el último precio se muestra como "desactualizado" con su hora, nunca como actual»                                                                                                                                                                                                                                                                                                              |
| A6  | Gráfico e índice en USD CCL, con el CCL del cierre anterior                   | Etapa 1 no lo menciona. Es compatible con el anexo de O, "P0 · Semántica de tiempo": "bloquear cálculos sensibles cuando falten insumos". Sin CCL publicado, no se convierte. El índice convertido se rotula «Índice DEMO convertido a USD mediante CCL sintético» (TAREA-09)                                                                                                                                                                                         |
| A7  | Umbral de ±0,3 % y lecturas descriptivas del ADR                              | Etapa 1 no fija umbrales. Es la conclusión de revisar los dos textos completos: ni P ni O contienen "umbral", "desvío" ni "±". Lo más cercano está en P, sección "Backlog priorizado y criterios de aceptación", historia B6: "Cada señal muestra regla, versión, parámetros [...]; sin tasa de acierto". Pide parámetros visibles, sin fijar valores. Las lecturas del ADR no recomiendan, y el umbral es visible en el panel                                        |

### 4. Requisitos pendientes para datos reales (compuerta G3)

No afectan la demo. Son condiciones para salir del modo DEMO: P, "Plan de ejecución y decisiones de Juan", "G3 · Datos reales": "Contrato con BYMA, revisión legal, controles de licencia y seguridad".

| #   | Función                           | Qué falta                                                                                                                                                                                                                                                                                                        |
| --- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1  | Dólar informal                    | Una fuente real autorizada. No está en el catálogo de BYMA que releva P ("Fuentes de datos y licencias"): "seis APIs (Snapshot en tiempo real, Delay de 20 minutos, EOD de cierre, Índices, Instruments y News)" más "Primarias Placements". En la terminal se rotula «Función DEMO: sin fuente real autorizada» |
| R2  | Riesgo país                       | Una fuente real autorizada y una metodología. Tampoco está en ese catálogo. Se rotula igual que R1                                                                                                                                                                                                               |
| R3  | Dólar oficial, MEP y CCL          | Una fuente y su licencia                                                                                                                                                                                                                                                                                         |
| R4  | Precio de los ADR                 | Se negocian en el exterior, fuera del catálogo de BYMA                                                                                                                                                                                                                                                           |
| R5  | Ratios de ADR                     | Una tabla verificada con fuente y fecha (regla de A2)                                                                                                                                                                                                                                                            |
| R6  | Sectores                          | Una taxonomía y una fuente reales                                                                                                                                                                                                                                                                                |
| R7  | CCL implícito como valor relativo | Costos y spread incluidos, según la regla de C2                                                                                                                                                                                                                                                                  |

### 5. Diferencias previas

- **Símbolos.** P, en "Política DEMO y licencias", dice: "Los símbolos son reales para que la demo se entienda". Desde B1, el repositorio usa símbolos ficticios `DEMO*`. Es más restrictivo que el documento, no lo contradice.
