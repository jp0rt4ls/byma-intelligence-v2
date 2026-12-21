import { formatPct, formatVolume } from "@/lib/format";
import type { SectorRow, SectorsModel } from "../types";
import { Change, toneOf, type SignTone } from "./Change";
import { ScrollRegion } from "./ScrollRegion";
import { DateLabel, NoData } from "./NoData";

const VW = 200;
const VH = 14;
const CENTER = VW / 2;
const FILL: Record<SignTone, string> = { up: "#4fd18b", down: "#f2757a", neutral: "#9aa3b5" };

/** Barra divergente desde el centro: a la derecha las subas, a la izquierda las bajas. */
function Bar({ row, maxAbs }: { row: SectorRow; maxAbs: number }) {
  const pct = row.changePct;
  const label = pct === null ? `${row.name}: sin datos` : `${row.name}: ${formatPct(pct)}, ponderado por monto operado`;
  const half = CENTER - 2;
  const w = pct === null || maxAbs === 0 ? 0 : Math.max(1, (Math.abs(pct) / maxAbs) * half);
  const x = pct !== null && pct < 0 ? CENTER - w : CENTER;
  return (
    <svg
      className="sector-bar"
      viewBox={`0 0 ${String(VW)} ${String(VH)}`}
      preserveAspectRatio="none"
      role="img"
      aria-label={label}
    >
      <line x1={CENTER} x2={CENTER} y1={0} y2={VH} stroke="rgba(233,233,237,0.35)" strokeWidth={1} />
      {w > 0 ? <rect x={x} y={2} width={w} height={VH - 4} rx={2} fill={FILL[toneOf(pct)]} /> : null}
    </svg>
  );
}

/** Variación del día por sector, ponderada por monto operado, en barras divergentes. */
export function Sectors({ sectors }: { sectors: SectorsModel }) {
  const maxAbs = sectors.rows.reduce((m, r) => (r.changePct === null ? m : Math.max(m, Math.abs(r.changePct))), 0);
  return (
    <section aria-labelledby="sectores-titulo" data-panel="sectores" className="panel">
      <div className="panel-heading">
        <h2 id="sectores-titulo">Sectores · variación del día</h2>
        <p className="panel-note">
          <DateLabel>{sectors.dateLabel}</DateLabel>
        </p>
      </div>
      <p className="panel-note">{sectors.weightingNote}</p>

      <ul className="sector-list" aria-label="Variación por sector">
        {sectors.rows.map((row) => (
          <li key={row.sectorId} data-sector={row.sectorId} className="sector-row">
            <span className="sector-name">{row.name}</span>
            <Bar row={row} maxAbs={maxAbs} />
            <span className="sector-pct">
              {row.changePct === null ? <NoData /> : <Change value={row.changePct}>{formatPct(row.changePct)}</Change>}
            </span>
          </li>
        ))}
      </ul>

      <p className="chart-note">{sectors.limitation}</p>

      <details className="chart-data">
        <summary>Ver datos de los sectores</summary>
        <ScrollRegion label="Datos de los sectores">
          <table data-table="sectores" className="table">
            <caption>
              Variación por sector ponderada por monto operado, <DateLabel>{sectors.dateLabel}</DateLabel>
            </caption>
            <thead>
              <tr>
                <th scope="col">Sector</th>
                <th scope="col">Variación</th>
                <th scope="col">Monto operado ({sectors.currency})</th>
                <th scope="col">Instrumentos</th>
                <th scope="col">Excluidos</th>
              </tr>
            </thead>
            <tbody>
              {sectors.rows.map((row) => (
                <tr key={row.sectorId}>
                  <th scope="row">{row.name}</th>
                  <td>{row.changePct === null ? <NoData /> : formatPct(row.changePct)}</td>
                  <td>{formatVolume(row.turnover)}</td>
                  <td>{row.members.length > 0 ? row.members.join(", ") : "Ninguno"}</td>
                  <td>{row.excluded.length > 0 ? row.excluded.join(", ") : "Ninguno"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </details>
    </section>
  );
}
