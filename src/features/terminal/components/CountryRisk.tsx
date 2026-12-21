import { extent, linePath, linearScale, niceTicks } from "@/engines/chart-geometry";
import { formatBps, formatPct, formatSignedBps } from "@/lib/format";
import type { CountryRiskModel, DatedValueLabel } from "../types";
import { toneOf } from "./Change";
import { ScrollRegion } from "./ScrollRegion";
import { DateLabel, NoData } from "./NoData";

const VW = 360;
const VH = 150;
const AXIS_W = 40;
const TOP = 8;
const BOTTOM = 8;
const LINE = "#82b5f7";
const MIN_DOT = "#4fd18b";
const MAX_DOT = "#f2757a";

/** Valor en pb con su fecha, o "Sin datos". */
function Dated({ item }: { item: DatedValueLabel | null }) {
  if (item === null) return <NoData />;
  return (
    <>
      <span className="ref-value">
        {formatBps(item.value)} <span className="unit">pb</span>
      </span>{" "}
      <DateLabel>{item.dateLabel}</DateLabel>
    </>
  );
}

/**
 * Riesgo país sintético: último cierre en pb, cambio del día en pb y el último año de cierres.
 * En el riesgo país una suba es un deterioro: el color se invierte (suba en rojo, baja en verde),
 * y la flecha sigue el signo del cambio.
 */
export function CountryRisk({ countryRisk }: { countryRisk: CountryRiskModel }) {
  const { quote, yearAgo, min, max } = countryRisk;
  const values = quote.spark;
  const tone = toneOf(quote.change);
  const colorTone = tone === "up" ? "down" : tone === "down" ? "up" : "neutral";
  const arrow = tone === "up" ? "▲" : tone === "down" ? "▼" : "";

  const plotW = VW - AXIS_W;
  const hasChart = values.length >= 2;
  const domain = extent(hasChart ? values : [0, 1], 0.08);
  const y = linearScale(domain, [VH - BOTTOM, TOP]);
  const x = linearScale([0, Math.max(1, values.length - 1)], [0, plotW]);
  const ticks = niceTicks(domain[0], domain[1], 3);
  const minIndex = min === null ? -1 : values.lastIndexOf(min.value);
  const maxIndex = max === null ? -1 : values.lastIndexOf(max.value);

  const chartLabel = hasChart
    ? `Riesgo país, últimos ${String(values.length)} cierres: ${
        yearAgo === null ? "sin dato de hace un año" : `${formatBps(yearAgo.value)} pb el ${yearAgo.dateLabel}`
      }, ${quote.value === null ? "sin último cierre" : `${formatBps(quote.value)} pb el ${quote.dateLabel}`}; mínimo ${
        min === null ? "sin datos" : `${formatBps(min.value)} pb`
      } y máximo ${max === null ? "sin datos" : `${formatBps(max.value)} pb`}. Los valores están en la tabla «Ver datos del riesgo país».`
    : "Riesgo país: sin cierres suficientes para el gráfico";

  return (
    <section aria-labelledby="riesgo-titulo" data-panel="riesgo-pais" className="panel">
      <div className="panel-heading">
        <h2 id="riesgo-titulo">Riesgo país</h2>
        <p className="panel-note">{quote.name}</p>
      </div>

      {quote.demoFunctionLabel === null ? null : (
        <p className="demo-badge" data-rotulo="funcion-demo">
          {quote.demoFunctionLabel}
        </p>
      )}

      <p className="risk-quote">
        {quote.value === null ? (
          <NoData />
        ) : (
          <span className="risk-value">
            {formatBps(quote.value)} <span className="unit">{quote.unitLabel}</span>
          </span>
        )}
        {quote.change === null ? (
          quote.value === null ? null : (
            <NoData />
          )
        ) : (
          <span className={`risk-change ${colorTone}`}>
            {arrow === "" ? null : <span aria-hidden="true">{arrow} </span>}
            {formatSignedBps(quote.change)} pb ({formatPct(quote.changePct)}) en el día
          </span>
        )}
        <DateLabel>{quote.dateLabel}</DateLabel>
      </p>

      <svg className="risk-svg" viewBox={`0 0 ${String(VW)} ${String(VH)}`} role="img" aria-label={chartLabel}>
        {hasChart ? (
          <>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={0} x2={plotW} y1={y(t)} y2={y(t)} stroke="rgba(233,233,237,0.10)" strokeWidth={1} />
                <text x={plotW + 6} y={y(t) + 4}>
                  {formatBps(t)}
                </text>
              </g>
            ))}
            <path
              d={linePath(values.map((v, i) => ({ x: x(i), y: y(v) })))}
              fill="none"
              stroke={LINE}
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
            {minIndex >= 0 ? <circle cx={x(minIndex)} cy={y(values[minIndex] ?? 0)} r={3} fill={MIN_DOT} /> : null}
            {maxIndex >= 0 ? <circle cx={x(maxIndex)} cy={y(values[maxIndex] ?? 0)} r={3} fill={MAX_DOT} /> : null}
          </>
        ) : null}
      </svg>

      <p className="panel-note">Punto verde: mínimo del año. Punto rojo: máximo del año.</p>

      <dl className="risk-stats">
        <div>
          <dt>Hace 1 año</dt>
          <dd>
            <Dated item={yearAgo} />
          </dd>
        </div>
        <div>
          <dt>Mínimo 1 año</dt>
          <dd>
            <Dated item={min} />
          </dd>
        </div>
        <div>
          <dt>Máximo 1 año</dt>
          <dd>
            <Dated item={max} />
          </dd>
        </div>
      </dl>

      <p className="chart-note">{countryRisk.note}</p>

      <details className="chart-data">
        <summary>Ver datos del riesgo país</summary>
        <ScrollRegion label="Datos del riesgo país">
          <table data-table="riesgo-pais" className="table">
            <caption>Riesgo país sintético, en puntos básicos, con la fecha de cada cierre</caption>
            <thead>
              <tr>
                <th scope="col">Dato</th>
                <th scope="col">Valor (pb)</th>
                <th scope="col">Fecha</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Último cierre</th>
                <td>{quote.value === null ? <NoData /> : formatBps(quote.value)}</td>
                <td>
                  <DateLabel>{quote.dateLabel}</DateLabel>
                </td>
              </tr>
              <tr>
                <th scope="row">Cambio del día</th>
                <td>{quote.change === null ? <NoData /> : formatSignedBps(quote.change)}</td>
                <td>
                  <DateLabel>{quote.dateLabel}</DateLabel>
                </td>
              </tr>
              {(
                [
                  ["Hace 1 año", yearAgo],
                  ["Mínimo 1 año", min],
                  ["Máximo 1 año", max],
                ] as const
              ).map(([label, item]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td>{item === null ? <NoData /> : formatBps(item.value)}</td>
                  <td>{item === null ? <NoData /> : <DateLabel>{item.dateLabel}</DateLabel>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </details>
    </section>
  );
}
