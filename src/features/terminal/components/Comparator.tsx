import { extent, linePath, linearScale, niceTicks } from "@/engines/chart-geometry";
import { formatDateLocal, formatNumber, formatPrice } from "@/lib/format";
import { hrefFor } from "../params";
import { ScrollRegion } from "./ScrollRegion";
import type { ComparatorModel, ComparatorSeries, TerminalParams } from "../types";

const VW = 600;
const VH = 240;
const AXIS_W = 44;
const TOP = 10;
const BOTTOM = 14;
const MAX_SELECTED = 3;

const COLORS: Record<ComparatorSeries["colorIndex"], string> = {
  0: "#8b95a8",
  1: "#4f93ea",
  2: "#3cc8e6",
  3: "#9be7f5",
};

/** Comparador base 100: el índice punteado y hasta tres especies elegidas con fichas. */
export function Comparator({ comparator, params }: { comparator: ComparatorModel; params: TerminalParams }) {
  const { series, selected } = comparator;
  const full = selected.length >= MAX_SELECTED;

  // Eje X común: las fechas de la serie más larga.
  const longest = series.reduce<ComparatorSeries | undefined>(
    (acc, s) => (acc === undefined || s.points.length > acc.points.length ? s : acc),
    undefined,
  );
  const times = longest?.points.map((p) => p.t) ?? [];
  const indexOf = new Map(times.map((t, i) => [t, i]));
  const plotW = VW - AXIS_W;
  const x = linearScale([0, Math.max(1, times.length - 1)], [0, plotW]);
  const values = [100, ...series.flatMap((s) => s.points.map((p) => p.v))];
  const domain = extent(values, 0.06);
  const y = linearScale(domain, [VH - BOTTOM, TOP]);
  const ticks = niceTicks(domain[0], domain[1], 4);

  const pathOf = (s: ComparatorSeries) =>
    linePath(
      s.points.flatMap((p) => {
        const i = indexOf.get(p.t);
        return i === undefined ? [] : [{ x: x(i), y: y(p.v) }];
      }),
    );

  const valueMaps = series.map((s) => new Map(s.points.map((p) => [p.t, p.v])));
  /** Quitar la última especie deja solo el índice (comparar=ninguna), sin volver a la elección automática. */
  const removePatch = (symbol: string): Partial<TerminalParams> => {
    const rest = selected.filter((s) => s !== symbol);
    return { compare: rest, compareNone: rest.length === 0 };
  };

  // El índice se dibuja primero para que las especies queden por encima.
  const ordered = [...series].sort((a, b) => Number(b.isIndex) - Number(a.isIndex));
  const label = `Comparador base 100 entre ${formatDateLocal(comparator.fromUtc)} y ${formatDateLocal(
    comparator.toUtc,
  )}: ${series.map((s) => `${s.symbol} ${formatPrice(s.last)}`).join(", ")}. La evolución completa está en la tabla «Ver datos del comparador».`;

  return (
    <section aria-labelledby="comparador-titulo" data-panel="comparador" className="panel">
      <div className="panel-heading">
        <h2 id="comparador-titulo">Comparador · base 100</h2>
        <p className="panel-note">
          {formatDateLocal(comparator.fromUtc)} a {formatDateLocal(comparator.toUtc)}
        </p>
      </div>

      <p className="panel-note">
        {full
          ? "Elegiste 3 especies, el máximo: quitá una para sumar otra."
          : selected.length === 0
            ? "Solo se muestra el índice. Elegí hasta 3 especies para compararlas."
            : `Elegí hasta 3 especies (${String(selected.length)} de 3).`}
      </p>
      <ul className="chips" aria-label="Especies para comparar">
        {comparator.selectable.map((symbol) => {
          const isSelected = selected.includes(symbol);
          if (isSelected) {
            return (
              <li key={symbol}>
                <a className="chip" data-chip={symbol} aria-current="true" href={hrefFor(params, removePatch(symbol))}>
                  {symbol} <span aria-hidden="true">×</span>
                  <span className="visually-hidden"> (quitar)</span>
                </a>
              </li>
            );
          }
          if (full) {
            return (
              <li key={symbol}>
                <span className="chip" data-chip={symbol} aria-disabled="true">
                  {symbol}
                  <span className="visually-hidden"> (no disponible: ya hay 3 elegidas)</span>
                </span>
              </li>
            );
          }
          return (
            <li key={symbol}>
              <a
                className="chip"
                data-chip={symbol}
                href={hrefFor(params, { compare: [...selected, symbol], compareNone: false })}
              >
                {symbol}
              </a>
            </li>
          );
        })}
      </ul>

      <svg className="compare-svg" viewBox={`0 0 ${String(VW)} ${String(VH)}`} role="img" aria-label={label}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={0} x2={plotW} y1={y(t)} y2={y(t)} stroke="rgba(233,233,237,0.10)" strokeWidth={1} />
            <text x={plotW + 6} y={y(t) + 4}>
              {formatNumber(t, 0)}
            </text>
          </g>
        ))}
        <line
          x1={0}
          x2={plotW}
          y1={y(100)}
          y2={y(100)}
          stroke="#e9e9ed"
          strokeOpacity={0.4}
          strokeWidth={1}
          strokeDasharray="1 3"
        />
        {ordered.map((s) => (
          <path
            key={s.symbol}
            data-series={s.symbol}
            d={pathOf(s)}
            fill="none"
            stroke={COLORS[s.colorIndex]}
            strokeWidth={s.isIndex ? 1.25 : 1.6}
            strokeDasharray={s.isIndex ? "4 3" : undefined}
            strokeLinejoin="round"
          />
        ))}
      </svg>

      <ul className="compare-legend" aria-label="Último valor base 100">
        {series.map((s) => (
          <li key={s.symbol}>
            <span className={`swatch swatch-${String(s.colorIndex)}`} aria-hidden="true" />
            {s.symbol}
            {s.isIndex ? " (índice)" : ""}: <strong>{formatPrice(s.last)}</strong>
          </li>
        ))}
      </ul>
      <p className="chart-note">{comparator.note}</p>

      <details className="chart-data">
        <summary>Ver datos del comparador</summary>
        <ScrollRegion label="Datos del comparador">
          <table data-compare-table className="table">
            <caption>
              Comparador base 100 entre {formatDateLocal(comparator.fromUtc)} y {formatDateLocal(comparator.toUtc)}:{" "}
              {times.length} ruedas
            </caption>
            <thead>
              <tr>
                <th scope="col">Fecha</th>
                {series.map((s) => (
                  <th key={s.symbol} scope="col">
                    {s.symbol}
                    {s.isIndex ? " (índice)" : ""}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {times.map((t) => (
                <tr key={t}>
                  <th scope="row">
                    <time dateTime={t}>{formatDateLocal(t)}</time>
                  </th>
                  {series.map((s, i) => (
                    <td key={s.symbol}>{formatPrice(valueMaps[i]?.get(t) ?? null)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </details>
    </section>
  );
}
