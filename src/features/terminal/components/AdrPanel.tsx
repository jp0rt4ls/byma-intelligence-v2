import { formatPct, formatPrice, formatRatio } from "@/lib/format";
import type { AdrModel } from "../types";
import { ScrollRegion } from "./ScrollRegion";
import { DateLabel, NoData } from "./NoData";

function price(v: number | null) {
  return v === null ? <NoData /> : formatPrice(v);
}

/**
 * ADR y CCL implícito: cada ADR contra su acción local, con los dos precios del mismo instante.
 * La lectura dice si el implícito está por encima o por debajo del promedio; no sugiere operar.
 */
export function AdrPanel({ adrs }: { adrs: AdrModel }) {
  return (
    <section aria-labelledby="adr-titulo" data-panel="adr" className="panel">
      <div className="panel-heading">
        <h2 id="adr-titulo">ADR y CCL implícito</h2>
        <p className="panel-note">{adrs.formula}</p>
      </div>

      <dl className="adr-summary">
        <div>
          <dt>Promedio del CCL implícito</dt>
          <dd>
            {adrs.averageImplied === null ? (
              <NoData />
            ) : (
              <>
                {formatPrice(adrs.averageImplied)} <span className="unit">ARS por USD</span>
              </>
            )}
          </dd>
        </div>
        <div>
          <dt>Precios del instante</dt>
          <dd>
            <DateLabel>{adrs.atLabel}</DateLabel>
          </dd>
        </div>
        <div>
          <dt>Umbral de la lectura</dt>
          <dd>{adrs.thresholdLabel}</dd>
        </div>
        <div>
          <dt>CCL publicado (contexto)</dt>
          <dd>
            {adrs.publishedCcl === null ? (
              <NoData />
            ) : (
              <>
                {formatPrice(adrs.publishedCcl.value)} <span className="unit">ARS por USD</span>{" "}
                <DateLabel>{adrs.publishedCcl.dateLabel}</DateLabel>
              </>
            )}
          </dd>
        </div>
      </dl>

      {/* En pantallas angostas la tabla se desplaza dentro de su contenedor, no la página. */}
      <ScrollRegion className="table-scroll table-wide" label="Datos de los ADR">
        <table data-table="adr" className="table">
          <caption>
            ADR sintéticos y su CCL implícito, con precios del <DateLabel>{adrs.atLabel}</DateLabel>
          </caption>
          <thead>
            <tr>
              <th scope="col">ADR</th>
              <th scope="col">Local</th>
              <th scope="col">Ratio</th>
              <th scope="col">ADR (USD)</th>
              <th scope="col">Local (ARS)</th>
              <th scope="col">CCL implícito</th>
              <th scope="col">Desvío vs. promedio</th>
              <th scope="col">Lectura</th>
            </tr>
          </thead>
          <tbody>
            {adrs.rows.map((row) => (
              <tr key={row.adrSymbol} data-adr={row.adrSymbol}>
                <th scope="row">
                  <span className="adr-symbol">{row.adrSymbol}</span>
                  <span className="adr-name">{row.adrName}</span>
                </th>
                <td>
                  <a href={row.href}>{row.localSymbol}</a>
                </td>
                <td>{formatRatio(row.ratio)}</td>
                <td>{price(row.adrPrice)}</td>
                <td>{price(row.localPrice)}</td>
                <td>{price(row.impliedCcl)}</td>
                <td>{row.deviationPct === null ? <NoData /> : formatPct(row.deviationPct)}</td>
                <td>{row.reading === null ? <NoData /> : row.readingLabel}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>

      <p className="adr-costs" data-rotulo="costos-adr">
        {adrs.costsNote}
      </p>
      <p className="chart-note">{adrs.note}</p>
    </section>
  );
}
