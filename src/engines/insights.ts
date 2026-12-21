/**
 * Lectura descriptiva de un instrumento a partir de sus cierres diarios.
 * Describe la serie; nunca sugiere operar. Si falta información, el valor es "—" y el texto lo explica.
 */
import { formatNumber, formatPrice, formatSignedPct } from "../lib/format.ts";
import { beta, lastCross, maxWithIndex, pctChange, rsi, sma, volumeRatio } from "./indicators.ts";

export type InsightId = "tendencia" | "cruce" | "rsi" | "maximo52" | "retorno1a" | "beta" | "volumen";
export type InsightTone = "up" | "down" | "neutral";

export interface InsightInput {
  /** Cierres DIARIOS, del más viejo al más nuevo (el último puede ser el día en curso). */
  closes: readonly number[];
  /** Mismo largo que `closes`. */
  volumes: readonly number[];
  /** Cierres diarios del índice DEMO, alineados por posición con `closes`. */
  indexCloses: readonly number[];
  /** El instrumento es el propio índice. */
  isIndex: boolean;
  /** false para el índice. */
  hasVolume: boolean;
  /** "ARS", "USD MEP", "USD CCL", "puntos". */
  currencyLabel: string;
  /**
   * Decimales de los precios en los textos. Predeterminado: 2. En USD CCL, los que da `significantDecimals`
   * (TAREA-08), para que un precio pequeño no se vea redondeado a dos decimales.
   */
  priceDecimals?: number;
}

export interface InsightCardData {
  id: InsightId;
  title: string;
  value: string;
  tone: InsightTone;
  text: string;
}

export interface InsightsResult {
  cards: InsightCardData[];
  limitations: string[];
}

const NO_VALUE = "—";
const YEAR = 252;

/** Un decimal, sin signo: con esto se decide si una variación se ve como cero. */
const oneDecimal = (v: number) => formatNumber(Math.abs(v), 1);

/** "7,1 %" sin signo. */
function absPct(v: number): string {
  return `${oneDecimal(v)} %`;
}

function price(v: number, currency: string, decimals = 2): string {
  return `${formatPrice(v, decimals)} ${currency}`;
}

function signTone(v: number): InsightTone {
  if (oneDecimal(v) === oneDecimal(0)) return "neutral";
  return v > 0 ? "up" : "down";
}

function ruedas(n: number): string {
  return n === 1 ? "1 rueda" : `${formatNumber(n, 0)} ruedas`;
}

function missing(id: InsightId, title: string, text: string): InsightCardData {
  return { id, title, value: NO_VALUE, tone: "neutral", text };
}

function sideOf(diffPct: number): "above" | "below" | "at" {
  if (oneDecimal(diffPct) === oneDecimal(0)) return "at";
  return diffPct > 0 ? "above" : "below";
}

function trendCard(closes: readonly number[]): InsightCardData {
  const title = "Tendencia";
  const last = closes[closes.length - 1];
  const s50 = sma(closes, 50).at(-1) ?? null;
  const s200 = sma(closes, 200).at(-1) ?? null;
  const d50 = last === undefined ? null : pctChange(s50, last);
  const d200 = last === undefined ? null : pctChange(s200, last);
  if (d50 === null) {
    return missing("tendencia", title, "Faltan ruedas para calcular la media de 50 ruedas.");
  }
  const side50 = sideOf(d50);
  const first =
    side50 === "at"
      ? "Cotiza en línea con su media de 50 ruedas"
      : `Cotiza ${absPct(d50)} ${side50 === "above" ? "sobre" : "bajo"} su media de 50 ruedas`;
  let second: string;
  let tone: InsightTone;
  if (d200 === null) {
    second = "; faltan ruedas para la media de 200.";
    tone = signTone(d50);
  } else {
    const side200 = sideOf(d200);
    second =
      side200 === "at"
        ? " y en línea con la de 200."
        : side200 === "above"
          ? " y por encima de la de 200."
          : " y por debajo de la de 200.";
    if (side50 === "above" && side200 === "above") tone = "up";
    else if (side50 === "below" && side200 === "below") tone = "down";
    else tone = "neutral";
  }
  return { id: "tendencia", title, value: formatSignedPct(d50), tone, text: `${first}${second}` };
}

function crossCard(closes: readonly number[]): InsightCardData {
  const title = "Cruce de medias";
  if (closes.length < 51) {
    return missing("cruce", title, "Faltan ruedas para comparar las medias de 20 y 50 ruedas.");
  }
  const cross = lastCross(sma(closes, 20), sma(closes, 50), 60);
  if (cross === null) {
    return {
      id: "cruce",
      title,
      value: "Sin cruce",
      tone: "neutral",
      text: "Sin cruces de las medias de 20 y 50 en las últimas 60 ruedas.",
    };
  }
  const dir = cross.kind === "alcista" ? "por encima" : "por debajo";
  const when = cross.barsAgo === 0 ? "en la última rueda" : `hace ${ruedas(cross.barsAgo)}`;
  return {
    id: "cruce",
    title,
    value: cross.kind === "alcista" ? "Alcista" : "Bajista",
    tone: cross.kind === "alcista" ? "up" : "down",
    text: `La media de 20 cruzó ${dir} de la de 50 ${when}.`,
  };
}

function rsiCard(closes: readonly number[]): InsightCardData {
  const title = "RSI 14";
  const value = rsi(closes, 14);
  if (value === null) return missing("rsi", title, "Faltan ruedas para calcular el RSI de 14 ruedas.");
  const text =
    value >= 70
      ? "Momento alto: el RSI está en 70 o más, tras una racha de subas."
      : value <= 30
        ? "Momento bajo: el RSI está en 30 o menos, tras una racha de bajas."
        : "Momento neutral, sin extremos.";
  return { id: "rsi", title, value: formatNumber(value, 0), tone: "neutral", text };
}

function highCard(closes: readonly number[], currency: string, decimals = 2): InsightCardData {
  const title = "Máximo de cierre de 52 semanas";
  if (closes.length < YEAR) {
    return missing("maximo52", title, "Faltan ruedas para cubrir 52 semanas.");
  }
  const window = closes.slice(-YEAR);
  const max = maxWithIndex(window);
  const last = window[window.length - 1];
  const dist = max === null || last === undefined ? null : pctChange(max.value, last);
  if (max === null || dist === null) return missing("maximo52", title, "No se pudo calcular el máximo.");
  const ago = window.length - 1 - max.index;
  const text =
    ago === 0
      ? `Cotiza en su máximo de cierre de 52 semanas (${price(max.value, currency, decimals)}).`
      : `Está ${absPct(dist)} bajo su máximo de cierre de 52 semanas (${price(max.value, currency, decimals)}), marcado hace ${ruedas(ago)}.`;
  return {
    id: "maximo52",
    title,
    value: ago === 0 ? formatSignedPct(0) : formatSignedPct(dist),
    tone: ago === 0 ? "up" : signTone(dist),
    text,
  };
}

function returnCard(closes: readonly number[], currency: string, decimals = 2): InsightCardData {
  const title = "Retorno a 1 año";
  if (closes.length < YEAR + 1) return missing("retorno1a", title, "Faltan ruedas para cubrir un año.");
  const from = closes[closes.length - 1 - YEAR] ?? null;
  const to = closes[closes.length - 1] ?? null;
  const r = pctChange(from, to);
  if (r === null || from === null || to === null) {
    return missing("retorno1a", title, "No se pudo calcular el retorno.");
  }
  return {
    id: "retorno1a",
    title,
    value: formatSignedPct(r),
    tone: signTone(r),
    text: `En 252 ruedas pasó de ${price(from, currency, decimals)} a ${price(to, currency, decimals)}.`,
  };
}

function betaCard(input: InsightInput): InsightCardData {
  const title = "Beta vs índice DEMO";
  if (input.isIndex) return missing("beta", title, "No aplica: es el propio índice.");
  const b = beta(input.closes, input.indexCloses, YEAR);
  if (b === null) {
    return missing("beta", title, "Faltan ruedas alineadas con el índice DEMO para calcular la beta de 252 ruedas.");
  }
  const value = formatNumber(b, 2);
  if (b < 0) {
    return {
      id: "beta",
      title,
      value,
      tone: "neutral",
      text: `En las últimas 252 ruedas tendió a moverse en sentido contrario al índice DEMO: ${value} % en promedio por cada 1 % del índice.`,
    };
  }
  const rel = b > 1.05 ? "más que el índice" : b < 0.95 ? "menos que el índice" : "en línea con el índice";
  return {
    id: "beta",
    title,
    value,
    tone: "neutral",
    text: `En las últimas 252 ruedas se movió ${rel}: ${value} % en promedio por cada 1 % del índice DEMO.`,
  };
}

function volumeCard(input: InsightInput): InsightCardData {
  const title = "Volumen";
  if (!input.hasVolume) return missing("volumen", title, "No aplica: el índice no se negocia.");
  const ratio = volumeRatio(input.volumes, 20);
  if (ratio === null)
    return missing("volumen", title, "Faltan ruedas con volumen para comparar con el promedio de 20.");
  return {
    id: "volumen",
    title,
    value: `${formatNumber(ratio, 1)}×`,
    tone: "neutral",
    text: `El volumen del día es ${formatNumber(ratio, 1)} veces el promedio de las 20 ruedas anteriores.`,
  };
}

export const INSIGHT_LIMITATIONS: readonly string[] = [
  "Datos sintéticos DEMO: no reflejan cotizaciones reales.",
  "Es una lectura descriptiva de la serie, no una recomendación de inversión.",
  "La última rueda puede estar incompleta (rueda en curso), lo que afecta a todos los cálculos que la incluyen.",
  "Los indicadores se calculan sobre cierres diarios.",
];

/** Arma las siete tarjetas de la lectura, en orden fijo. No lanza aunque falten datos. */
export function buildInsights(input: InsightInput): InsightsResult {
  const closes = input.closes;
  return {
    cards: [
      trendCard(closes),
      crossCard(closes),
      rsiCard(closes),
      highCard(closes, input.currencyLabel, input.priceDecimals),
      returnCard(closes, input.currencyLabel, input.priceDecimals),
      betaCard(input),
      volumeCard(input),
    ],
    limitations: [...INSIGHT_LIMITATIONS],
  };
}
