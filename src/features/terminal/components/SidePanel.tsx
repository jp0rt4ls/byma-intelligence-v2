import { formatPct, formatPrice } from "@/lib/format";
import { hrefFor } from "../params";
import type { BreadthModel, InstrumentRow, SearchOutcome, TerminalParams } from "../types";
import { Change, toneOf } from "./Change";
import { PanelKeyboard } from "./PanelKeyboard";
import { SearchShortcuts } from "./SearchShortcuts";
import { Sparkline } from "./Sparkline";

/** Parámetros que la búsqueda conserva como campos ocultos. */
function hiddenFields(params: TerminalParams): [string, string][] {
  // Se derivan del mismo hrefFor que arma los enlaces, así la búsqueda conserva exactamente el estado
  // (incluido «comparar=ninguna»). Va siempre el símbolo para no perder la selección.
  const href = hrefFor(params, { query: "" });
  const fields = [...new URLSearchParams(href.startsWith("/?") ? href.slice(2) : "").entries()];
  return fields.some(([name]) => name === "simbolo") ? fields : [["simbolo", params.symbol], ...fields];
}

/** Estado del buscador después de un Enter con varios resultados o ninguno (TAREA-11). */
function statusText(search: SearchOutcome, symbol: string): string | null {
  if (search.kind === "multiple") {
    return `«${search.query}»: ${String(search.count)} especies coinciden. Elegí una de la lista con Tab y Enter.`;
  }
  if (search.kind === "none") return `«${search.query}»: ninguna especie coincide; se mantiene ${symbol}.`;
  return null;
}

/**
 * Panel lateral: búsqueda por GET y lista de instrumentos como enlaces. El envío lleva `ir=1`: con un símbolo
 * exacto o un único resultado, el servidor abre esa ficha (B4, TAREA-11).
 */
export function SidePanel({
  rows,
  params,
  search,
  breadth,
}: {
  rows: InstrumentRow[];
  params: TerminalParams;
  search: SearchOutcome | null;
  breadth: BreadthModel;
}) {
  const status = search === null ? null : statusText(search, params.symbol);
  return (
    <nav aria-label="Instrumentos" data-panel="instrumentos" className="panel side">
      <h2 className="panel-title">Instrumentos DEMO</h2>
      <p className="side-hint" data-amplitud>
        {breadth.label}
      </p>
      <form role="search" method="get" action="/" className="side-search">
        <label htmlFor="buscar">Buscar por símbolo o nombre</label>
        <div className="search-row">
          <input
            id="buscar"
            name="buscar"
            type="search"
            defaultValue={params.query}
            placeholder="DEMO…"
            maxLength={40}
            autoComplete="off"
            aria-describedby="buscar-ayuda buscar-estado buscar-atajos"
          />
          {hiddenFields(params).map(([name, value]) => (
            <input key={name} type="hidden" name={name} value={value} />
          ))}
          <input type="hidden" name="ir" value="1" />
          <button type="submit" className="btn">
            Buscar
          </button>
        </div>
        <p id="buscar-ayuda" className="side-hint">
          Enter abre la ficha si la búsqueda deja una sola especie. Con Tab se recorre la lista y Enter abre cada una.
        </p>
        <p id="buscar-estado" role="status" data-search-status={status === null ? undefined : search?.kind}>
          {status}
        </p>
      </form>
      <SearchShortcuts />
      {rows.length === 0 ? (
        <p data-empty className="side-empty">
          <span>Ninguna especie coincide con «{params.query}».</span>
          <a href={hrefFor(params, { query: "" })}>Quitar búsqueda</a>
        </p>
      ) : (
        <>
          <PanelKeyboard>
            <ul>
              {rows.map((row) => {
                const isSelected = row.symbol === params.symbol;
                return (
                  <li key={row.symbol}>
                    <a
                      data-symbol={row.symbol}
                      href={hrefFor(params, { symbol: row.symbol })}
                      aria-current={isSelected ? "true" : undefined}
                    >
                      <span className="row-id">
                        <span className="row-symbol">{row.symbol}</span>
                        <span className="row-name">{row.name}</span>
                      </span>
                      <Sparkline values={row.spark} tone={toneOf(row.changePct)} />
                      <span className="row-quote">
                        <span className="row-last">
                          {formatPrice(row.last)}{" "}
                          <span className="unit">
                            {row.currencyLabel} · {row.settlementLabel}
                          </span>
                        </span>
                        <Change value={row.changePct} className="row-pct">
                          {formatPct(row.changePct)}
                        </Change>
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </PanelKeyboard>
        </>
      )}
    </nav>
  );
}
