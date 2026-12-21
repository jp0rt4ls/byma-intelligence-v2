import { formatPct, formatPct1, formatPrice } from "@/lib/format";
import type { FxModel, ReferenceQuote } from "../types";
import { Change, toneOf } from "./Change";
import { DateLabel, NoData } from "./NoData";
import { ScrollRegion } from "./ScrollRegion";
import { Sparkline } from "./Sparkline";

function minOf(values: number[]): number | null {
  return values.length === 0 ? null : Math.min(...values);
}

function maxOf(values: number[]): number | null {
  return values.length === 0 ? null : Math.max(...values);
}

/** La brecha se mide contra el oficial: el oficial no la tiene. */
function hasGap(row: ReferenceQuote): boolean {
  return row.seriesId !== "fx_official";
}

/** Descripción del minigráfico para lectores de pantalla: el SVG en sí es decorativo. */
function sparkLabel(row: ReferenceQuote): string {
  if (row.spark.length < 2) return `${row.label}: sin cierres suficientes para el minigráfico`;
  const first = row.spark[0] ?? null;
  const last = row.spark[row.spark.length - 1] ?? null;
  return `${row.label}, últimos ${String(row.spark.length)} cierres: de ${formatPrice(first)} a ${formatPrice(
    last,
  )} ${row.unitLabel}; mínimo ${formatPrice(minOf(row.spark))} y máximo ${formatPrice(maxOf(row.spark))}`;
}

/** Dólares oficial, MEP, CCL e informal (sintéticos): último cierre, variación, brecha y 60 ruedas. */
export function FxPanel({ fx }: { fx: FxModel }) {
  return (
    <section aria-labelledby="dolar-titulo" data-panel="dolar" className="panel">
      <div className="panel-heading">
        <h2 id="dolar-titulo">Dólares y brecha</h2>
        <p className="panel-note">Brecha contra el oficial del mismo día</p>
      </div>

      <ul className="ref-list">
        {fx.rows.map((row) => (
          <li key={row.seriesId} data-serie={row.seriesId} className="ref-row">
            <div className="ref-id">
              <span className="ref-label">{row.label}</span>
              <span className="ref-name">{row.name}</span>
              {row.demoFunctionLabel === null ? null : (
                <span className="demo-badge" data-rotulo="funcion-demo">
                  {row.demoFunctionLabel}
                </span>
              )}
            </div>
            <span className="ref-spark" role="img" aria-label={sparkLabel(row)}>
              <Sparkline values={row.spark} tone={toneOf(row.change)} />
            </span>
            <div className="ref-quote">
              <span className="ref-value">
                {row.value === null ? (
                  <NoData />
                ) : (
                  <>
                    {formatPrice(row.value)} <span className="unit">{row.unitLabel}</span>
                  </>
                )}
              </span>
              {row.changePct === null ? (
                row.value === null ? null : (
                  <NoData />
                )
              ) : (
                <Change value={row.changePct} className="ref-pct">
                  {formatPct(row.changePct)}
                </Change>
              )}
            </div>
            <div className="ref-meta">
              {hasGap(row) ? (
                <span className="ref-gap">
                  {row.gapPct === null ? (
                    <>
                      Brecha <NoData />
                    </>
                  ) : (
                    `Brecha ${formatPct1(row.gapPct)}`
                  )}
                </span>
              ) : (
                <span className="ref-gap">Referencia de la brecha</span>
              )}
              <DateLabel>{row.dateLabel}</DateLabel>
            </div>
          </li>
        ))}
      </ul>

      <p className="chart-note">{fx.note}</p>

      <details className="chart-data">
        <summary>Ver datos de los dólares</summary>
        <ScrollRegion label="Datos de los dólares">
          <table data-table="dolar" className="table">
            <caption>Dólares sintéticos: último cierre, variación, brecha y rango de los últimos cierres</caption>
            <thead>
              <tr>
                <th scope="col">Serie</th>
                <th scope="col">Último (ARS por USD)</th>
                <th scope="col">Variación</th>
                <th scope="col">Brecha</th>
                <th scope="col">Mínimo</th>
                <th scope="col">Máximo</th>
                <th scope="col">Cierres</th>
                <th scope="col">Fecha</th>
              </tr>
            </thead>
            <tbody>
              {fx.rows.map((row) => (
                <tr key={row.seriesId}>
                  <th scope="row">{row.name}</th>
                  <td>{row.value === null ? <NoData /> : formatPrice(row.value)}</td>
                  <td>{row.changePct === null ? <NoData /> : formatPct(row.changePct)}</td>
                  <td>{!hasGap(row) ? "No aplica" : row.gapPct === null ? <NoData /> : formatPct1(row.gapPct)}</td>
                  <td>{row.spark.length === 0 ? <NoData /> : formatPrice(minOf(row.spark))}</td>
                  <td>{row.spark.length === 0 ? <NoData /> : formatPrice(maxOf(row.spark))}</td>
                  <td>{row.spark.length}</td>
                  <td>
                    <DateLabel>{row.dateLabel}</DateLabel>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </details>
    </section>
  );
}
