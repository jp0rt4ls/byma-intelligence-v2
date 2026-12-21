# 0012 · Radar de señales con reglas versionadas (B6)

**Fecha:** 22/10/2026 · **Estado:** aceptada · **Origen:** TAREA-12

## Contexto

La historia B6 de Etapa 1 es "Radar: motor de reglas versionado y detalle de señal". Su criterio dice: "Cada señal muestra regla, versión, parámetros, barras usadas, hora UTC y local, y limitaciones; sin tasa de acierto". Está en P, sección "Backlog priorizado y criterios de aceptación".

En O, la historia 5 nombra rupturas, volumen anormal, gaps y cruces de medias, y el anexo "P0 · Validez de señales" pide:

- parámetros versionados;
- universo, frecuencia, fuente y precio de referencia;
- reglas de invalidación;
- sin win-rate;
- escenarios solo como simulación.

El contrato ya tenía `SignalRule` y `SignalEvidence`, y **no cambia**. El plan lo revisaron Claude y Codex.

## Decisión

### Motor (`src/engines/signals.ts`)

- **Puro.** La hora de referencia y el calendario llegan como argumentos.
- **Calendario `weekdayCalendar`:** de lunes a viernes, sin feriados, como el proveedor DEMO. La rueda cierra 6 horas después de su `startUtc`, a las 20:00 UTC.
- **Solo barras diarias completas**, cerradas antes de la hora de referencia.
- **Ventana fija por regla,** que termina en la barra D. El resultado no depende de cuánto historial se pidió.
- **Cuatro reglas, versión 1.0.0:**
  - `ruptura`;
  - `volumen-anormal`;
  - `gap`;
  - `cruce-ema`, con 201 barras: la EMA 50 calentada en D−1 y en D, con la semántica de `lastCross`.
- **Parámetros, condiciones, bordes e invalidación:** están en `src/engines/signals.ts` y en sus pruebas.
- **`parameterHash`:** FNV-1a de 32 bits sobre el JSON canónico (claves ordenadas), en 8 dígitos hexadecimales. No es criptográfico.
- **`signalId`:** `sig-` + FNV-1a de `instrumentId|ruleId|ruleVersion|parameterHash|datasetVersion|barId`.
- **Validez de insumos:** finitos, precios positivos, OHLC coherente, volumen ≥ 0, orden, duplicados, huecos del calendario y calidad `ok`. Una barra defectuosa deja la regla "no evaluada", con el motivo, nunca se descarta en silencio.

### Tiempos y estados

- `detectedAtUtc` es el cierre de D.
- `validUntilUtc` es el cierre de D + `validitySessions`.
- La invalidación se mira solo en los cierres de D+1 a D+`validitySessions`−1.
- **El cruce de EMA se invalida con la misma ventana fija de la regla:** las 201 barras que terminan en cada rueda posterior, no una ventana que crezca desde la detección. Corregido en la ronda 2 de la auditoría.
- **Si una barra de ese tramo, o de la ventana que pide la regla, no sirve, el estado no se puede resolver.** La señal no se publica y queda "no evaluada", con el motivo "no se pudo resolver el estado de la señal: …". No se muestra como vigente sin comprobarlo.
- **Precedencia:** `invalidated` gana; si no, `expired` cuando T ≥ vencimiento; si no, `active`. En la pantalla, `active` se lee "Vigente".

### Modelo y pantalla

- **`radar.ts`:**
  - pide al proveedor las `Bar` diarias completas, con su `barId` y su procedencia, aparte del gráfico;
  - arma `SignalRule` y `SignalEvidence` sin `syntheticScenario`;
  - agrupa los motivos de no evaluación.
- **Panel "Radar de señales (DEMO)":**
  - va en una fila propia, debajo de la lectura, el mapa de calor y el comparador;
  - orden cronológico;
  - estados en color neutro;
  - notas sobre lo sintético y sobre "Vigente";
  - lista de reglas no evaluadas, con las barras disponibles como rango ("276 a 280") cuando varían por rueda;
  - sin señales, el texto distingue tres casos: no hay ruedas completas, no se pudo evaluar ninguna regla, o ninguna se cumplió (y, en ese caso, si algunas no se pudieron evaluar).
- **Detalle con `?senal=`:**
  - es una intención de vista: no está en `TerminalParams` y navegar lo cierra;
  - se valida después de construir las señales, y un valor vacío, desconocido o repetido deja un aviso;
  - muestra todos los campos de B6 y el rótulo fijo;
  - el foco va a `#senal-titulo` al abrir y a `#radar-titulo` al cerrar (`FocusFromHash`).

### Lo que no hace

- Escenarios de entrada, stop u objetivos.
- Tasa de acierto o estadística histórica (B13, P2).
- Ranking de conveniencia.
- Vocabulario de operación: una prueba de interfaz lo controla en el panel y en el detalle.

## Consecuencias

- El radar no cambia con la moneda, el rango, el tipo, las medias ni la ficha seleccionada. Hay una prueba de modelo.
- Cada página pide unas 280 barras diarias por instrumento para el radar.
- Para usar datos reales (G3) harían falta:
  - el calendario de feriados;
  - el ajuste por eventos corporativos;
  - una fuente con calidad declarada.
  - Con calidad distinta de `ok`, el motor ya no evalúa.
- B13, la estadística de señales, partiría de los `signalId` y `parameterHash` estables.
