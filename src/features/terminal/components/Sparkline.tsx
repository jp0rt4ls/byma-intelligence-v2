import { extent, linePath, linearScale } from "@/engines/chart-geometry";
import type { SignTone } from "./Change";

const W = 56;
const H = 24;
const VIEW_BOX = `0 0 ${String(W)} ${String(H)}`;
const STROKE: Record<SignTone, string> = { up: "#4fd18b", down: "#f2757a", neutral: "#9aa3b5" };

/** Minigráfico intradiario. Decorativo: el último y la variación están en texto al lado. */
export function Sparkline({ values, tone }: { values: number[]; tone: SignTone }) {
  if (values.length < 2) {
    return <svg className="spark" viewBox={VIEW_BOX} aria-hidden="true" focusable="false" />;
  }
  const y = linearScale(extent(values, 0.08), [H - 1, 1]);
  const step = W / (values.length - 1);
  const d = linePath(values.map((v, i) => ({ x: i * step, y: y(v) })));
  return (
    <svg className="spark" viewBox={VIEW_BOX} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <path d={d} fill="none" stroke={STROKE[tone]} strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
