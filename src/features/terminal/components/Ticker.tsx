import { formatBps, formatPct, formatPrice } from "@/lib/format";
import { hrefFor } from "../params";
import type { InstrumentRow, TerminalParams, TickerReference } from "../types";
import { Change } from "./Change";
import { CintaAutomatica } from "./CintaAutomatica";
import { DateLabel, NoData } from "./NoData";

/** Valor de una referencia en su unidad: el riesgo país en pb enteros, el resto con 2 decimales. */
function referenceValue(ref: TickerReference, copy: boolean) {
  if (ref.value === null) return <NoData copy={copy} />;
  const text = ref.unitLabel === "pb" ? formatBps(ref.value) : formatPrice(ref.value);
  return (
    <>
      {text} <span className="unit">{ref.unitLabel}</span>
    </>
  );
}

/**
 * Ítems de la cinta. La copia (`copy`) solo sirve para que el bucle del desplazamiento no tenga saltos: no lleva las
 * marcas data-* de las pruebas y sus enlaces no reciben el foco; el contenedor la oculta a los lectores de pantalla.
 */
function TickerItems({
  rows,
  references,
  params,
  copy,
}: {
  rows: InstrumentRow[];
  references: TickerReference[];
  params: TerminalParams;
  copy: boolean;
}) {
  return (
    <>
      {references.map((ref) => (
        <li key={ref.id} data-ref={copy ? undefined : ref.id} className="ticker-ref">
          <span className="ticker-symbol">{ref.label}</span>
          <span className="ticker-last">{referenceValue(ref, copy)}</span>
          {/* Sin valor ya dice "Sin datos": no se repite para la variación. */}
          {ref.changePct !== null ? (
            <Change value={ref.changePct} className="ticker-pct">
              {formatPct(ref.changePct)}
            </Change>
          ) : ref.value !== null ? (
            <NoData copy={copy} />
          ) : null}
          <DateLabel copy={copy}>{ref.dateLabel}</DateLabel>
          {ref.demoFunctionLabel === null ? null : (
            <span className="demo-badge" data-rotulo={copy ? undefined : "funcion-demo"}>
              {ref.demoFunctionLabel}
            </span>
          )}
        </li>
      ))}
      {rows.map((row) => (
        <li key={row.symbol} data-symbol={copy ? undefined : row.symbol}>
          <a href={hrefFor(params, { symbol: row.symbol })} tabIndex={copy ? -1 : undefined}>
            <span className="ticker-symbol">{row.symbol}</span>
            <span className="ticker-last">
              {formatPrice(row.last)} <span className="unit">{row.currencyLabel}</span>
            </span>
            <Change value={row.changePct} className="ticker-pct">
              {formatPct(row.changePct)}
            </Change>
          </a>
        </li>
      ))}
    </>
  );
}

/**
 * Cinta de cotizaciones. Empieza con las referencias (dólares, riesgo país e índice en USD), cada una con la fecha
 * real de su dato, y sigue con todos los instrumentos. Con movimiento permitido, CintaAutomatica la hace avanzar sola
 * en bucle (TAREA-17); sin JavaScript o con prefers-reduced-motion queda quieta, con scroll horizontal propio.
 */
export function Ticker({
  rows,
  references,
  params,
}: {
  rows: InstrumentRow[];
  references: TickerReference[];
  params: TerminalParams;
}) {
  return (
    // Quieta, la cinta tiene scroll horizontal propio: es enfocable para desplazarla con el teclado (TAREA-13).
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <section aria-label="Cinta de cotizaciones" data-panel="cinta" className="ticker" tabIndex={0}>
      {/* Primero en el orden del teclado, para pausar antes de recorrer los enlaces; el CSS lo muestra a la derecha. */}
      <CintaAutomatica />
      <div className="ticker-track">
        <ul>
          <TickerItems rows={rows} references={references} params={params} copy={false} />
        </ul>
        <ul className="ticker-copia" aria-hidden="true">
          <TickerItems rows={rows} references={references} params={params} copy />
        </ul>
      </div>
    </section>
  );
}
