import { formatDateLocal, formatDateTimeLocal, formatPct, formatPrice, formatSigned, formatVolume } from "@/lib/format";
import { hrefFor } from "../params";
import type { ChartModel, ChartType, InstrumentRow, RangeId, TerminalParams } from "../types";
import { Change } from "./Change";
import { ScrollRegion } from "./ScrollRegion";
import { MainChart } from "./MainChart";

const RANGES: readonly RangeId[] = ["1D", "1S", "1M", "3M", "1A", "5A"];
const TYPES: readonly { id: ChartType; label: string }[] = [
  { id: "area", label: "Área" },
  { id: "linea", label: "Línea" },
  { id: "velas", label: "Velas" },
];

/** Gráfico central: encabezado con la cotización, controles como enlaces, gráfico interactivo y tabla equivalente. */
export function ChartPanel({
  chart,
  selected,
  params,
}: {
  chart: ChartModel;
  selected: InstrumentRow;
  params: TerminalParams;
}) {
  const intraday = chart.resolution === "1m" || chart.resolution === "5m";
  const formatT = intraday ? formatDateTimeLocal : formatDateLocal;
  // En 5A las barras son semanales: los períodos son semanas, no ruedas.
  const unit = chart.periodUnit;
  const hasMacd = chart.indicatorsAvailable && chart.points.some((p) => p.macd !== null);
  // En USD CCL el precio grande es el último punto convertido; las puntas siguen en la moneda de negociación.
  const inUsd = chart.currency === "usd";
  const lastPoint = chart.points[chart.points.length - 1];
  const headlineLast = inUsd ? (lastPoint?.c ?? null) : selected.last;
  const bookUnit = inUsd ? ` (${selected.currencyLabel})` : "";
  // El índice cotiza en puntos: "Pesos" solo si el precio está en ARS.
  const nativeLabel = selected.currencyLabel === "ARS" ? "Pesos" : "Moneda de negociación";

  return (
    <section
      aria-labelledby="grafico-titulo"
      data-panel="grafico"
      data-symbol={chart.symbol}
      data-range={chart.range}
      data-type={chart.type}
      className="panel"
    >
      <div className="chart-head">
        <div>
          <div className="chart-title">
            <h2 id="grafico-titulo" tabIndex={-1}>
              {chart.symbol}
            </h2>
            <span className="tag">{selected.assetClassLabel}</span>
            <span className="tag" data-plazo>
              {selected.currencyLabel} · plazo {selected.settlementLabel}
            </span>
            <span className="chart-name">{chart.name}</span>
          </div>
          {chart.conversionLabel === null ? null : (
            <p className="demo-badge" data-rotulo="indice-usd">
              {chart.conversionLabel}
            </p>
          )}
          <p className="chart-price">
            <span className="chart-last" data-field="last">
              {formatPrice(headlineLast, chart.priceDecimals)}
            </span>
            <span className="chart-currency">{chart.currencyLabel}</span>
            <Change value={chart.change} className="chart-change">
              {formatSigned(chart.change, chart.priceDecimals)} ({formatPct(chart.changePct)})
            </Change>
            <span className="muted">{chart.rangeLabel}</span>
          </p>
        </div>
        <dl className="chart-book">
          <dt>Punta compradora{bookUnit}</dt>
          <dd>{formatPrice(selected.bid)}</dd>
          <dt>Punta vendedora{bookUnit}</dt>
          <dd>{formatPrice(selected.ask)}</dd>
          <dt>Variación del día</dt>
          <dd>
            <Change value={selected.changePct}>{formatPct(selected.changePct)}</Change>
          </dd>
        </dl>
      </div>

      <div className="controls">
        <nav aria-label="Rango" className="seg">
          {RANGES.map((r) => (
            <a key={r} href={hrefFor(params, { range: r })} aria-current={r === chart.range ? "true" : undefined}>
              {r}
            </a>
          ))}
        </nav>
        <nav aria-label="Tipo de gráfico" className="seg">
          {TYPES.map((t) => (
            <a
              key={t.id}
              href={hrefFor(params, { type: t.id })}
              aria-current={t.id === chart.type ? "true" : undefined}
            >
              {t.label}
            </a>
          ))}
        </nav>
        {chart.currencyAvailable ? (
          <nav data-control="moneda" aria-label="Moneda del gráfico" className="seg">
            <a
              data-moneda="ars"
              href={hrefFor(params, { currency: "ars" })}
              aria-current={chart.currency === "ars" ? "true" : undefined}
            >
              {nativeLabel}
            </a>
            <a
              data-moneda="usd"
              href={hrefFor(params, { currency: "usd" })}
              aria-current={chart.currency === "usd" ? "true" : undefined}
            >
              USD CCL
            </a>
          </nav>
        ) : (
          <span data-control="moneda" className="sma-control" aria-disabled="true">
            {chart.currencyReason ?? "USD CCL no disponible para este instrumento"}
          </span>
        )}
        {chart.indicatorsAvailable ? (
          <a data-control="medias" className="sma-control" href={hrefFor(params, { sma: !params.sma })}>
            {chart.showEma ? "Ocultar" : "Mostrar"} EMA 9, 50 y 200 {unit}
          </a>
        ) : (
          <span data-control="medias" className="sma-control" aria-disabled="true">
            EMA y MACD: no se calculan en {chart.range}, que usa barras de 5 minutos
          </span>
        )}
        {chart.showEma ? (
          <span className="sma-legend" data-legend="ema">
            <span className="legend-line ema9" aria-hidden="true" /> EMA 9 {unit}
            <span className="legend-line ema50 dashed" aria-hidden="true" /> EMA 50 {unit}
            <span className="legend-line ema200 dotted" aria-hidden="true" /> EMA 200 {unit}
          </span>
        ) : null}
        {hasMacd ? (
          <span className="sma-legend" data-legend="macd">
            <span className="legend-line macd" aria-hidden="true" /> MACD (12, 26, 9)
            <span className="legend-line signal dashed" aria-hidden="true" /> Señal
            <span className="legend-bar" aria-hidden="true" /> Histograma
          </span>
        ) : null}
      </div>

      <MainChart chart={chart} />

      {chart.indicatorNote !== null ? (
        <p data-indicadores className="chart-note">
          {chart.indicatorNote}
        </p>
      ) : null}
      {chart.currencyAvailable && chart.currencyReason !== null ? (
        <p className="chart-note currency-reason" role="status">
          {chart.currencyReason}
        </p>
      ) : null}
      {chart.conversionNote !== null ? (
        <p data-conversion className="chart-note">
          {chart.conversionNote}
        </p>
      ) : null}

      {chart.lastPointFromQuote ? (
        <p className="chart-note">El último punto es la rueda en curso, armada con la cotización del día.</p>
      ) : null}

      <details className="chart-data">
        <summary>Ver datos del gráfico</summary>
        {/* Con EMA y MACD la tabla es ancha: el scroll local es una región con nombre (TAREA-10). */}
        <ScrollRegion data-scroll-grafico label="Datos del gráfico">
          <table data-chart-table className="table">
            <caption>
              {chart.symbol}, {chart.range}: {chart.points.length} puntos en {chart.currencyLabel}
            </caption>
            <thead>
              <tr>
                <th scope="col">Fecha</th>
                <th scope="col">Apertura</th>
                <th scope="col">Máximo</th>
                <th scope="col">Mínimo</th>
                <th scope="col">Cierre</th>
                <th scope="col">Volumen</th>
                {chart.showEma ? (
                  <>
                    <th scope="col">EMA 9 {unit}</th>
                    <th scope="col">EMA 50 {unit}</th>
                    <th scope="col">EMA 200 {unit}</th>
                  </>
                ) : null}
                {chart.indicatorsAvailable ? (
                  <>
                    <th scope="col">MACD</th>
                    <th scope="col">Señal</th>
                    <th scope="col">Histograma</th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {chart.points.map((p) => (
                <tr key={p.t}>
                  <th scope="row">
                    <time dateTime={p.t}>{formatT(p.t)}</time>
                  </th>
                  <td>{formatPrice(p.o, chart.priceDecimals)}</td>
                  <td>{formatPrice(p.h, chart.priceDecimals)}</td>
                  <td>{formatPrice(p.l, chart.priceDecimals)}</td>
                  <td>{formatPrice(p.c, chart.priceDecimals)}</td>
                  <td>{chart.volumeAvailable ? formatVolume(p.v) : "—"}</td>
                  {chart.showEma ? (
                    <>
                      <td>{formatPrice(p.ema9, chart.priceDecimals)}</td>
                      <td>{formatPrice(p.ema50, chart.priceDecimals)}</td>
                      <td>{formatPrice(p.ema200, chart.priceDecimals)}</td>
                    </>
                  ) : null}
                  {chart.indicatorsAvailable ? (
                    <>
                      <td>{formatPrice(p.macd, chart.macdDecimals)}</td>
                      <td>{formatPrice(p.macdSignal, chart.macdDecimals)}</td>
                      <td>{formatPrice(p.macdHistogram, chart.macdDecimals)}</td>
                    </>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </details>
    </section>
  );
}
