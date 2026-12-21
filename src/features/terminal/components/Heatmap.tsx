import { formatPct, formatVolume } from "@/lib/format";
import { hrefFor } from "../params";
import type { HeatmapModel, TerminalParams } from "../types";

const VW = 360;
const VH = 240;
const PAD = 7;
/**
 * Debajo de este lado (en unidades del viewBox) un tile casi no se ve: no es un enlace, porque recibiría el foco
 * sin que se note (TAREA-13). El mismo destino está en la lista de instrumentos.
 */
const MIN_LINK_SIDE = 8;

/** Mapa de calor: área de cada tile según el monto operado, color según la variación del día. */
export function Heatmap({ heatmap, params }: { heatmap: HeatmapModel; params: TerminalParams }) {
  return (
    <section aria-labelledby="mapa-titulo" data-panel="mapa-calor" className="panel">
      <div className="panel-heading">
        <h2 id="mapa-titulo">Mapa de calor · variación del día</h2>
      </div>
      <p className="panel-note">{heatmap.weightingNote}</p>
      <svg
        className="heatmap-svg"
        viewBox={`0 0 ${String(VW)} ${String(VH)}`}
        role="group"
        aria-label="Mapa de calor de los instrumentos"
      >
        {heatmap.tiles.map((tile) => {
          const x = tile.x * VW;
          const y = tile.y * VH;
          const w = tile.w * VW;
          const h = tile.h * VH;
          const pct = formatPct(tile.changePct);
          // Ancho aproximado del símbolo a 11 unidades de fuente: si no entra completo, no se escribe.
          const showSymbol = w >= tile.symbol.length * 7.4 + PAD * 2 && h >= 22;
          const showPct = showSymbol && h >= 40;
          const isSelected = tile.symbol === params.symbol;
          if (Math.min(w, h) < MIN_LINK_SIDE) {
            return (
              <g key={tile.symbol} data-symbol={tile.symbol} data-sin-enlace aria-hidden="true">
                <rect x={x} y={y} width={w} height={h} rx={2} fill={tile.fill} />
              </g>
            );
          }
          return (
            <a
              key={tile.symbol}
              href={hrefFor(params, { symbol: tile.symbol })}
              data-symbol={tile.symbol}
              aria-label={`${tile.symbol}, ${pct}, monto operado ${formatVolume(tile.turnover)} ${heatmap.currency}`}
              aria-current={isSelected ? "true" : undefined}
            >
              <title>{`${tile.symbol} · ${pct}`}</title>
              <rect x={x} y={y} width={w} height={h} rx={4} fill={tile.fill} />
              {showSymbol ? (
                <text className="heat-symbol" x={x + PAD} y={y + PAD + 11} fill={tile.textFill}>
                  {tile.symbol}
                </text>
              ) : null}
              {showPct ? (
                <text className="heat-pct" x={x + PAD} y={y + h - PAD} fill={tile.textFill}>
                  {pct}
                </text>
              ) : null}
            </a>
          );
        })}
      </svg>
      {heatmap.tiles.some((t) => Math.min(t.w * VW, t.h * VH) < MIN_LINK_SIDE) ? (
        <p className="panel-note" data-mapa-sin-enlace>
          Sin enlace en el mapa por su tamaño:{" "}
          {heatmap.tiles
            .filter((t) => Math.min(t.w * VW, t.h * VH) < MIN_LINK_SIDE)
            .map((t) => t.symbol)
            .join(", ")}
          . Están en la lista de instrumentos.
        </p>
      ) : null}
      {heatmap.excluded.length > 0 ? (
        <div className="excluded">
          <p>Fuera del mapa:</p>
          <ul>
            {heatmap.excluded.map((item) => (
              <li key={item.symbol}>
                <strong>{item.symbol}</strong>: {item.reason}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
