"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  bandX,
  extent,
  indexFromX,
  linePath,
  linearScale,
  niceTicks,
  segmentedAreaPath,
  segmentedLinePath,
} from "@/engines/chart-geometry";
import {
  formatDateLocal,
  formatDateTimeLocal,
  formatNumber,
  formatPrice,
  formatTimeLocal,
  formatVolume,
} from "@/lib/format";
import type { ChartModel, ChartPoint } from "../types";

/** Ancho inicial del lienzo; después se ajusta al ancho real para que los textos no se deformen. */
const DEFAULT_WIDTH = 800;
const MIN_WIDTH = 280;
const AXIS_W = 76;
const TOP = 10;
const PLOT_H = 300;
const GAP = 10;
const VOL_H = 60;
const MACD_H = 90;
/** Franja del título del MACD: el trazo empieza debajo, para no taparlo. */
const MACD_TITLE_H = 18;
const X_LABELS_H = 22;

const UP = "#4fd18b";
const DOWN = "#f2757a";
const LINE = "#4f93ea";
/** EMA 9, 50 y 200: color y trazo distintos (sólido, guiones y puntos), como en la leyenda. */
const EMA_STYLES = [
  { key: "ema9", color: "#d8e8ff", dash: undefined },
  { key: "ema50", color: "#c9a7ff", dash: "5 4" },
  { key: "ema200", color: "#ffd27a", dash: "1.5 3" },
] as const;
/** Opacidad de las barras de volumen y del histograma: con 0,75 el rojo llega a 3,8:1 sobre el panel (WCAG 1.4.11). */
const BAR_OPACITY = 0.75;
const MACD_LINE = "#82b5f7";
const MACD_SIGNAL = "#ffd27a";
const GRID = "rgba(233,233,237,0.10)";
const GRADIENT_ID = "grafico-area-relleno";

const TYPE_LABEL: Record<ChartModel["type"], string> = { area: "de área", linea: "de línea", velas: "de velas" };

function isIntraday(chart: ChartModel): boolean {
  return chart.resolution === "1m" || chart.resolution === "5m";
}

type SeriesKey = "ema9" | "ema50" | "ema200" | "macd" | "macdSignal";

/** Trazado de un indicador: se corta donde no hay valor (sin calentar o después de un corte). */
function cutPath(points: ChartPoint[], key: SeriesKey, x: (i: number) => number, y: (v: number) => number) {
  const parts: string[] = [];
  let run: { x: number; y: number }[] = [];
  points.forEach((p, i) => {
    const v = p[key];
    // Un corte de la serie también corta el indicador.
    if (p.gapBefore && run.length > 0) {
      if (run.length > 1) parts.push(linePath(run));
      run = [];
    }
    if (v === null) {
      if (run.length > 1) parts.push(linePath(run));
      run = [];
    } else {
      run.push({ x: x(i), y: y(v) });
    }
  });
  if (run.length > 1) parts.push(linePath(run));
  return parts.join(" ");
}

/** Gráfico principal en SVG con cursor por puntero y por teclado. */
export function MainChart({ chart }: { chart: ChartModel }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(DEFAULT_WIDTH);
  const [hover, setHover] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");

  useEffect(() => {
    const frame = frameRef.current;
    if (frame === null || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w !== undefined && w > 0) setWidth(Math.max(MIN_WIDTH, Math.round(w)));
    });
    observer.observe(frame);
    return () => {
      observer.disconnect();
    };
  }, []);

  const { points } = chart;
  const n = points.length;
  const formatT = isIntraday(chart) ? formatDateTimeLocal : formatDateLocal;

  if (n === 0) {
    return <p className="chart-note">No hay datos para este rango.</p>;
  }

  const lastIndex = n - 1;
  const active = hover === null ? lastIndex : Math.min(lastIndex, Math.max(0, hover));
  const activePoint = points[active] ?? points[lastIndex];
  const lastPoint = points[lastIndex];
  if (activePoint === undefined || lastPoint === undefined) return null;

  const plotW = width - AXIS_W;
  const plotBottom = TOP + PLOT_H;
  const volTop = plotBottom + GAP;
  const hasVolume = chart.volumeAvailable;
  const lowerTop = hasVolume ? volTop + VOL_H : plotBottom;
  // Panel de MACD debajo del precio (y del volumen), con el mismo eje temporal.
  const hasMacd = chart.indicatorsAvailable && points.some((p) => p.macd !== null);
  const macdTop = lowerTop + GAP;
  const labelsTop = hasMacd ? macdTop + MACD_H : lowerTop;
  const height = labelsTop + X_LABELS_H;

  const band = bandX(n, plotW);
  const x = band.center;

  const priceValues: number[] = [];
  for (const p of points) {
    if (chart.type === "velas") priceValues.push(p.h, p.l);
    else priceValues.push(p.c);
    if (chart.showEma) {
      for (const { key } of EMA_STYLES) {
        const v = p[key];
        if (v !== null) priceValues.push(v);
      }
    }
  }
  const domain = extent(priceValues, 0.06);
  const y = linearScale(domain, [plotBottom, TOP]);
  const ticks = niceTicks(domain[0], domain[1], 5);
  // Eje de precios: hasta los decimales del instrumento, enteros desde 1000 y, si no, 2 decimales.
  const axisFormat = {
    format: (v: number) =>
      chart.priceDecimals > 2
        ? formatNumber(v, 2, chart.priceDecimals)
        : Math.abs(domain[1]) >= 1000
          ? formatNumber(v, 0)
          : formatNumber(v, 2),
  };

  const closePts = points.map((p, i) => ({ x: x(i), y: y(p.c) }));
  const maxVolume = hasVolume ? Math.max(1, ...points.map((p) => p.v)) : 1;
  const vy = linearScale([0, maxVolume], [volTop + VOL_H, volTop]);

  // El cero siempre entra en el eje del MACD.
  const macdValues = [0];
  for (const p of points) {
    for (const v of [p.macd, p.macdSignal, p.macdHistogram]) if (v !== null) macdValues.push(v);
  }
  const macdDomain = extent(macdValues, 0.1);
  const my = linearScale(macdDomain, [macdTop + MACD_H, macdTop + MACD_TITLE_H]);
  // Con el formateador común: signo menos tipográfico, como el resto de la terminal.
  const macdFormat = { format: (v: number) => formatPrice(v, chart.macdDecimals) };

  const labelCount = Math.min(n, width < 520 ? 3 : 5);
  const labelIdx =
    labelCount <= 1
      ? [0]
      : Array.from({ length: labelCount }, (_, k) => Math.round((k * lastIndex) / (labelCount - 1)));
  const formatAxisT = isIntraday(chart) ? formatTimeLocal : formatDateLocal;
  const decimals = chart.priceDecimals;

  const readout = [
    { label: "A", value: formatPrice(activePoint.o, decimals) },
    { label: "Máx", value: formatPrice(activePoint.h, decimals) },
    { label: "Mín", value: formatPrice(activePoint.l, decimals) },
    { label: "C", value: formatPrice(activePoint.c, decimals) },
    ...(hasVolume ? [{ label: "Vol", value: formatVolume(activePoint.v) }] : []),
    ...(hasMacd ? [{ label: "MACD", value: formatPrice(activePoint.macd, chart.macdDecimals) }] : []),
  ];
  /** Indicadores del punto para los anuncios: solo los que se muestran. */
  const indicatorsText = (p: ChartPoint): string => {
    const parts: string[] = [];
    if (chart.showEma) {
      parts.push(
        `EMA 9 ${formatPrice(p.ema9, decimals)}`,
        `EMA 50 ${formatPrice(p.ema50, decimals)}`,
        `EMA 200 ${formatPrice(p.ema200, decimals)}`,
      );
    }
    if (hasMacd) {
      parts.push(
        `MACD ${formatPrice(p.macd, chart.macdDecimals)}`,
        `señal ${formatPrice(p.macdSignal, chart.macdDecimals)}`,
        `histograma ${formatPrice(p.macdHistogram, chart.macdDecimals)}`,
      );
    }
    return parts.length === 0 ? "" : `; ${parts.join(", ")}`;
  };
  const readoutText = `${formatT(activePoint.t)}: apertura ${formatPrice(activePoint.o, decimals)}, máximo ${formatPrice(activePoint.h, decimals)}, mínimo ${formatPrice(activePoint.l, decimals)}, cierre ${formatPrice(activePoint.c, decimals)}${
    hasVolume ? `, volumen ${formatVolume(activePoint.v)}` : ""
  }${indicatorsText(activePoint)}`;

  const firstPoint = points[0] ?? lastPoint;
  const svgLabel = `Gráfico ${TYPE_LABEL[chart.type]} de ${chart.symbol}, ${chart.range}: de ${formatPrice(firstPoint.c, decimals)} a ${formatPrice(lastPoint.c, decimals)} ${chart.currencyLabel} entre ${formatT(firstPoint.t)} y ${formatT(
    lastPoint.t,
  )}${chart.showEma ? ", con EMA 9, 50 y 200" : ""}${
    hasMacd ? " y panel de MACD (12, 26, 9)" : ""
  }. Los datos completos están en la tabla «Ver datos del gráfico».`;

  const moveTo = (index: number, announce: boolean) => {
    const next = Math.min(lastIndex, Math.max(0, index));
    setHover(next);
    if (announce) {
      const p = points[next];
      if (p !== undefined) {
        setAnnouncement(
          `${formatT(p.t)}: cierre ${formatPrice(p.c, decimals)}, máximo ${formatPrice(p.h, decimals)}, mínimo ${formatPrice(p.l, decimals)}${indicatorsText(p)}`,
        );
      }
    }
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const px = ((event.clientX - rect.left) * width) / rect.width;
    const clamped = Math.min(plotW, Math.max(0, px));
    moveTo(indexFromX(clamped - band.step / 2, plotW - band.step, n), false);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 10 : 1;
    switch (event.key) {
      case "ArrowLeft":
        moveTo(active - step, true);
        break;
      case "ArrowRight":
        moveTo(active + step, true);
        break;
      case "PageUp":
        moveTo(active - 10, true);
        break;
      case "PageDown":
        moveTo(active + 10, true);
        break;
      case "Home":
        moveTo(0, true);
        break;
      case "End":
        moveTo(lastIndex, true);
        break;
      case "Escape":
        setHover(null);
        setAnnouncement("");
        return;
      default:
        return;
    }
    event.preventDefault();
  };

  const lastY = y(lastPoint.c);
  const activeX = x(active);
  const activeY = y(activePoint.c);
  // El precio se corta donde se omitió una rueda o una semana: no se unen sus extremos.
  const gaps = points.map((p) => p.gapBefore);
  const lineD = segmentedLinePath(closePts, gaps);

  return (
    <div className="chart">
      <dl className="readout">
        <div>
          <dt className="visually-hidden">Fecha</dt>
          <dd>
            <time dateTime={activePoint.t}>{formatT(activePoint.t)}</time>
          </dd>
        </div>
        {readout.map((item) => (
          <div key={item.label}>
            <dt>{item.label}</dt>
            <dd>{item.value}</dd>
          </div>
        ))}
      </dl>
      <p className="visually-hidden" aria-live="polite">
        {announcement}
      </p>
      <div
        ref={frameRef}
        className="chart-frame"
        role="slider"
        tabIndex={0}
        aria-label={`Cursor del gráfico de ${chart.symbol}. Flechas izquierda y derecha para recorrer los puntos; Inicio y Fin para ir a los extremos.`}
        aria-valuemin={1}
        aria-valuemax={n}
        aria-valuenow={active + 1}
        aria-valuetext={readoutText}
        onPointerMove={onPointerMove}
        onPointerLeave={() => {
          setHover(null);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setHover(null);
        }}
      >
        <svg
          className="chart-svg"
          viewBox={`0 0 ${String(width)} ${String(height)}`}
          role="img"
          aria-label={svgLabel}
          focusable="false"
        >
          <defs>
            <linearGradient id={GRADIENT_ID} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={LINE} stopOpacity={0.38} />
              <stop offset="100%" stopColor={LINE} stopOpacity={0} />
            </linearGradient>
          </defs>

          {ticks.map((t) => (
            <g key={t}>
              <line x1={0} x2={plotW} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
              <text x={plotW + 8} y={y(t) + 4}>
                {axisFormat.format(t)}
              </text>
            </g>
          ))}

          {chart.type === "area" ? (
            <path
              className="chart-area"
              d={segmentedAreaPath(closePts, gaps, plotBottom)}
              fill={`url(#${GRADIENT_ID})`}
            />
          ) : null}
          {chart.type === "velas" ? (
            points.map((p, i) => {
              const color = p.c >= p.o ? UP : DOWN;
              const top = y(Math.max(p.o, p.c));
              const bodyH = Math.max(1, Math.abs(y(p.o) - y(p.c)));
              return (
                <g key={p.t}>
                  <line x1={x(i)} x2={x(i)} y1={y(p.h)} y2={y(p.l)} stroke={color} strokeWidth={1} />
                  <rect x={x(i) - band.bodyWidth / 2} y={top} width={band.bodyWidth} height={bodyH} fill={color} />
                </g>
              );
            })
          ) : (
            // pathLength 1: la animación de dibujo (TAREA-16) no depende del largo real de la línea.
            <path
              className="chart-line"
              d={lineD}
              pathLength={1}
              fill="none"
              stroke={LINE}
              strokeWidth={1.75}
              strokeLinejoin="round"
            />
          )}

          {chart.showEma
            ? EMA_STYLES.map(({ key, color, dash }) => (
                <path
                  key={key}
                  data-serie={key}
                  d={cutPath(points, key, x, y)}
                  fill="none"
                  stroke={color}
                  strokeOpacity={0.9}
                  strokeWidth={1.2}
                  strokeDasharray={dash}
                />
              ))
            : null}

          {hasVolume
            ? points.map((p, i) => (
                <rect
                  key={p.t}
                  x={x(i) - band.bodyWidth / 2}
                  y={vy(p.v)}
                  width={band.bodyWidth}
                  height={Math.max(0, volTop + VOL_H - vy(p.v))}
                  fill={p.c >= p.o ? UP : DOWN}
                  opacity={BAR_OPACITY}
                />
              ))
            : null}

          {hasMacd ? (
            <g data-macd-panel>
              <text x={4} y={macdTop + 12}>
                MACD (12, 26, 9)
              </text>
              <line x1={0} x2={plotW} y1={my(0)} y2={my(0)} stroke="rgba(233,233,237,0.35)" strokeWidth={1} />
              <text x={plotW + 8} y={my(0) + 4}>
                {macdFormat.format(0)}
              </text>
              <text x={plotW + 8} y={macdTop + MACD_TITLE_H + 4}>
                {macdFormat.format(macdDomain[1])}
              </text>
              <text x={plotW + 8} y={macdTop + MACD_H - 2}>
                {macdFormat.format(macdDomain[0])}
              </text>
              {points.map((p, i) =>
                p.macdHistogram === null ? null : (
                  <rect
                    key={p.t}
                    x={x(i) - band.bodyWidth / 2}
                    y={Math.min(my(0), my(p.macdHistogram))}
                    width={band.bodyWidth}
                    height={Math.max(1, Math.abs(my(p.macdHistogram) - my(0)))}
                    fill={p.macdHistogram >= 0 ? UP : DOWN}
                    opacity={BAR_OPACITY}
                  />
                ),
              )}
              <path d={cutPath(points, "macd", x, my)} fill="none" stroke={MACD_LINE} strokeWidth={1.3} />
              <path
                d={cutPath(points, "macdSignal", x, my)}
                fill="none"
                stroke={MACD_SIGNAL}
                strokeWidth={1.2}
                strokeDasharray="4 3"
              />
            </g>
          ) : null}

          <line
            x1={0}
            x2={plotW}
            y1={lastY}
            y2={lastY}
            stroke={LINE}
            strokeOpacity={0.5}
            strokeWidth={1}
            strokeDasharray="2 3"
          />
          <rect x={plotW + 2} y={lastY - 10} width={AXIS_W - 4} height={20} rx={4} fill="#82b5f7" />
          <text className="last-label" x={plotW + 8} y={lastY + 4}>
            {formatPrice(lastPoint.c, decimals)}
          </text>

          {hover !== null ? (
            <line
              x1={activeX}
              x2={activeX}
              y1={TOP}
              y2={hasMacd ? macdTop + MACD_H : lowerTop}
              stroke="#b4d3ff"
              strokeOpacity={0.7}
              strokeWidth={1}
              strokeDasharray="3 3"
            />
          ) : null}
          <circle cx={activeX} cy={activeY} r={7} fill={LINE} opacity={0.25} />
          <circle cx={activeX} cy={activeY} r={3.5} fill="#0b1628" stroke="#b4d3ff" strokeWidth={1.75} />

          {labelIdx.map((idx, k) => {
            const p = points[idx];
            if (p === undefined) return null;
            const anchor = k === 0 ? "start" : k === labelIdx.length - 1 ? "end" : "middle";
            return (
              <text key={p.t} x={x(idx)} y={labelsTop + 16} textAnchor={anchor}>
                {formatAxisT(p.t)}
              </text>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
