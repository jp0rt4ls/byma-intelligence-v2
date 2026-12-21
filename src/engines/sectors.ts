/**
 * Variación del día por sector, ponderada por monto operado (TAREA-07). Puro.
 *
 * Solo pesan los instrumentos con variación conocida y monto positivo. Un sector sin ninguno queda con
 * variación null (sin datos), nunca 0. Los montos tienen que estar en una misma moneda.
 */

export interface SectorInput {
  sectorId: string;
  name: string;
  symbol: string;
  changePct: number | null;
  turnover: number | null;
}

export interface SectorResult {
  sectorId: string;
  name: string;
  /** Variación ponderada en %, o null si ningún miembro tiene variación y monto. */
  changePct: number | null;
  /** Suma de los montos que pesaron. */
  turnover: number;
  /** Símbolos que pesaron. */
  members: string[];
  /** Símbolos del sector que no pesaron (sin variación o sin monto). */
  excluded: string[];
}

export function sectorChanges(items: readonly SectorInput[]): SectorResult[] {
  const bySector = new Map<
    string,
    { name: string; weighted: number; turnover: number; members: string[]; excluded: string[] }
  >();
  for (const item of items) {
    let s = bySector.get(item.sectorId);
    if (s === undefined) {
      s = { name: item.name, weighted: 0, turnover: 0, members: [], excluded: [] };
      bySector.set(item.sectorId, s);
    }
    const t = item.turnover;
    if (item.changePct === null || !Number.isFinite(item.changePct) || t === null || !(t > 0)) {
      s.excluded.push(item.symbol);
      continue;
    }
    s.weighted += item.changePct * t;
    s.turnover += t;
    s.members.push(item.symbol);
  }
  const out: SectorResult[] = [...bySector.entries()].map(([sectorId, s]) => ({
    sectorId,
    name: s.name,
    changePct: s.turnover > 0 ? s.weighted / s.turnover : null,
    turnover: s.turnover,
    members: s.members,
    excluded: s.excluded,
  }));
  // De mayor a menor variación; los sin datos al final; empates por nombre.
  return out.sort((a, b) => {
    if (a.changePct === null || b.changePct === null) {
      return a.changePct === b.changePct ? a.name.localeCompare(b.name) : a.changePct === null ? 1 : -1;
    }
    return b.changePct - a.changePct || a.name.localeCompare(b.name);
  });
}
