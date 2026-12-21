/**
 * Cantidad de decimales para mostrar precios (TAREA-08). Puro.
 *
 * Un precio en USD CCL puede valer 0,1236: con 2 decimales fijos se vería "0,12", y dos precios distintos
 * (0,1036 y 0,1236) quedarían como "0,10" y "0,12". Se usan los decimales necesarios para que el valor más alto
 * conserve `digits` cifras significativas, con un mínimo y un máximo.
 */
export function significantDecimals(values: readonly number[], digits = 4, min = 2, max = 6): number {
  let top = 0;
  for (const v of values) {
    if (Number.isFinite(v) && Math.abs(v) > top) top = Math.abs(v);
  }
  if (!(top > 0)) return min;
  return Math.min(max, Math.max(min, digits - 1 - Math.floor(Math.log10(top))));
}
