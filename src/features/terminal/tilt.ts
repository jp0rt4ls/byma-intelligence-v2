/**
 * Inclinación de un panel de vidrio según la posición del cursor (TAREA-16). Función pura.
 *
 * `nx` y `ny` van de -0,5 a 0,5 (centro del panel en 0). Devuelve los grados de rotateX y rotateY.
 * El vector (x, y) se recorta al círculo de radio `max`: así la inclinación resultante de la normal del panel no
 * pasa de `max`, también en las esquinas. Con rotateX(a) y rotateY(b), cos θ = cos a · cos b, y si a² + b² ≤ max²
 * entonces θ ≤ max. Los valores se truncan a centésimas hacia cero, para que el redondeo no lo exceda.
 */
export function tiltFor(nx: number, ny: number, max: number): { x: number; y: number } {
  let x = -ny * 2 * max;
  let y = nx * 2 * max;
  const norm = Math.hypot(x, y);
  if (norm > max) {
    x = (x * max) / norm;
    y = (y * max) / norm;
  }
  const cut = (v: number) => Math.trunc(v * 100) / 100 || 0;
  return { x: cut(x), y: cut(y) };
}

/** Ángulo, en grados, entre la normal del panel inclinado y la original. */
export function normalAngle(xDeg: number, yDeg: number): number {
  const rad = Math.PI / 180;
  return Math.acos(Math.min(1, Math.cos(xDeg * rad) * Math.cos(yDeg * rad))) / rad;
}
