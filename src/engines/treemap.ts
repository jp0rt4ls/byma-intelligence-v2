/**
 * Treemap "squarified" (Bruls, Huizing y van Wijk, 2000).
 * Áreas proporcionales al peso, sin solapamientos, cubriendo todo el rectángulo.
 */

export interface TreemapItem {
  id: string;
  weight: number;
}

export interface TreemapRect {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Cell {
  id: string;
  area: number;
}

interface Free {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Peor relación de aspecto de una fila con suma `sum`, extremos `min`/`max`, apoyada sobre un lado `side`. */
function worst(sum: number, min: number, max: number, side: number): number {
  if (sum <= 0 || min <= 0) return Number.POSITIVE_INFINITY;
  const s2 = sum * sum;
  const w2 = side * side;
  return Math.max((w2 * max) / s2, s2 / (w2 * min));
}

/** Ubica una fila sobre el lado corto del espacio libre y lo achica. `isLast` ocupa todo lo que queda. */
function layoutRow(row: readonly Cell[], free: Free, isLast: boolean, out: TreemapRect[]): void {
  const sum = row.reduce((acc, c) => acc + c.area, 0);
  if (free.w >= free.h) {
    // Columna a la izquierda.
    const colW = isLast ? free.w : Math.min(free.w, sum / free.h);
    let y = free.y;
    row.forEach((c, i) => {
      const h = i === row.length - 1 ? free.y + free.h - y : (c.area / sum) * free.h;
      out.push({ id: c.id, x: free.x, y, w: colW, h });
      y += h;
    });
    free.x += colW;
    free.w -= colW;
  } else {
    // Fila arriba.
    const rowH = isLast ? free.h : Math.min(free.h, sum / free.w);
    let x = free.x;
    row.forEach((c, i) => {
      const w = i === row.length - 1 ? free.x + free.w - x : (c.area / sum) * free.w;
      out.push({ id: c.id, x, y: free.y, w, h: rowH });
      x += w;
    });
    free.y += rowH;
    free.h -= rowH;
  }
}

/** Ordena por peso descendente (y por id ante empates), ignora pesos ≤ 0 y reparte el rectángulo. */
export function squarify(items: readonly TreemapItem[], width = 1, height = 1): TreemapRect[] {
  const valid = items
    .filter((it) => Number.isFinite(it.weight) && it.weight > 0)
    .slice()
    .sort((a, b) => b.weight - a.weight || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (valid.length === 0 || !(width > 0) || !(height > 0)) return [];
  const total = valid.reduce((acc, it) => acc + it.weight, 0);
  const scale = (width * height) / total;
  const cells: Cell[] = valid.map((it) => ({ id: it.id, area: it.weight * scale }));

  const out: TreemapRect[] = [];
  const free: Free = { x: 0, y: 0, w: width, h: height };
  let row: Cell[] = [];
  let rowSum = 0;
  let rowMin = Number.POSITIVE_INFINITY;
  let rowMax = 0;

  for (const cell of cells) {
    const side = Math.min(free.w, free.h);
    if (row.length === 0) {
      row = [cell];
      rowSum = cell.area;
      rowMin = cell.area;
      rowMax = cell.area;
      continue;
    }
    const nextSum = rowSum + cell.area;
    const nextMin = Math.min(rowMin, cell.area);
    const nextMax = Math.max(rowMax, cell.area);
    if (worst(nextSum, nextMin, nextMax, side) <= worst(rowSum, rowMin, rowMax, side)) {
      row.push(cell);
      rowSum = nextSum;
      rowMin = nextMin;
      rowMax = nextMax;
    } else {
      layoutRow(row, free, false, out);
      row = [cell];
      rowSum = cell.area;
      rowMin = cell.area;
      rowMax = cell.area;
    }
  }
  if (row.length > 0) layoutRow(row, free, true, out);
  return out;
}
