/** Lleva una serie a base 100 sobre su primer valor. [] si está vacía o el primero es ≤ 0. */
export function rebase100(values: readonly number[]): number[] {
  const first = values[0];
  if (first === undefined || !(first > 0)) return [];
  return values.map((v) => (v / first) * 100);
}
