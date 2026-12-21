/**
 * Modelo del radar de señales (B6, TAREA-12). Usa las `Bar` diarias completas originales del proveedor, con su
 * `barId` y su procedencia: nunca la rueda en curso ni puntos armados con cotizaciones. No depende de la moneda,
 * el rango, el tipo, las medias ni el instrumento seleccionado.
 */
import type {
  Bar,
  DataProvenance,
  InstrumentKey,
  InstrumentMeta,
  MarketDataProvider,
  SignalEvidence,
  SignalRule,
} from "../../domain/contracts.ts";
import {
  evaluateSignals,
  fnv1a32,
  parameterHash,
  SIGNAL_RULES,
  weekdayCalendar,
  type Detection,
  type RuleId,
  type RuleSpec,
  type SignalBar,
} from "../../engines/signals.ts";
import { formatDateLocal, formatDateTimeLocal, formatPct, formatPrice, formatVolume } from "../../lib/format.ts";
import { hrefFor } from "./params.ts";
import type { RadarModel, RadarNotEvaluatedRow, RadarRow, SignalDetailModel, TerminalParams } from "./types.ts";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const SESSION_MS = 6 * HOUR_MS;
/** Ruedas de detección y ruedas pedidas al proveedor (ventana + la regla más larga + margen). */
const DETECTION_WINDOW = 5;
const HISTORY_SESSIONS = 280;
const CALENDAR = weekdayCalendar(SESSION_MS);

export const SIGNAL_DISCLAIMER =
  "Señal descriptiva sobre datos sintéticos. No es una recomendación de inversión. Sin tasa de acierto: no hay histórico validado.";
export const RADAR_NOTE =
  "Datos sintéticos DEMO. Cada señal describe una condición técnica sobre barras diarias completas; el orden es cronológico, no de conveniencia.";
export const STATUS_HELP =
  "«Vigente» quiere decir que la condición descriptiva no venció ni se invalidó; no es una indicación de operar.";

const RULE_LABELS: Readonly<Record<RuleId, string>> = {
  ruptura: "Ruptura de máximo o mínimo de 252 ruedas",
  "volumen-anormal": "Volumen anormal",
  gap: "Gap de apertura",
  "cruce-ema": "Cruce de EMA 9 y EMA 50",
};

const INVALIDATION: Readonly<Record<RuleId, string>> = {
  ruptura: "Al alza: un cierre posterior por debajo del máximo roto. A la baja: un cierre por encima del mínimo roto.",
  "volumen-anormal": "No tiene: vence en el cierre de la rueda siguiente.",
  gap: "Al alza: un cierre posterior en o por debajo del cierre anterior al gap. A la baja: en o por encima.",
  "cruce-ema": "Un cruce de las mismas EMA en sentido contrario.",
};

const RULE_LIMITATIONS: Readonly<Record<RuleId, string>> = {
  ruptura: "Mira solo las 252 ruedas anteriores; un nivel más viejo no cuenta.",
  "volumen-anormal": "Compara el volumen del instrumento con su propio promedio; no compara instrumentos entre sí.",
  gap: "Usa la apertura de la rueda y el cierre anterior; no mira lo que pasó durante la rueda.",
  "cruce-ema": "Las EMA se siembran en la primera de las 201 barras; con otra ventana los valores cambiarían un poco.",
};

const COMMON_LIMITATIONS = [
  "Datos sintéticos DEMO: no describen un mercado real.",
  "Regla determinista sin histórico validado: no hay tasa de acierto.",
  "Solo barras diarias completas: la rueda en curso no se evalúa.",
];

const STATUS_LABELS: Readonly<Record<SignalEvidence["status"], string>> = {
  active: "Vigente",
  expired: "Vencida",
  invalidated: "Invalidada",
};

const DIRECTION_LABELS: Readonly<Record<Detection["direction"], string>> = {
  alza: "al alza",
  baja: "a la baja",
  neutral: "volumen alto",
};

function iso(ms: number): string {
  return new Date(ms).toISOString();
}

/** "19/10/2026 20:00 UTC". */
function utcLabel(ms: number): string {
  const d = iso(ms);
  return `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)} ${d.slice(11, 16)} UTC`;
}

/** "19/10/2026 17:00 (Buenos Aires)". */
function localLabel(ms: number): string {
  return `${formatDateTimeLocal(iso(ms))} (Buenos Aires)`;
}

function ruleOf(spec: RuleSpec, universe: string): SignalRule {
  return {
    ruleId: spec.ruleId,
    ruleVersion: spec.ruleVersion,
    universe,
    frequency: "1D",
    referencePrice: "close",
    parameters: { ...spec.parameters },
    parameterHash: parameterHash(spec.parameters),
    invalidation: INVALIDATION[spec.ruleId],
    minBars: spec.minBars,
  };
}

/** Condición y explicación de una detección, con los números en formato es-AR. */
function describe(det: Detection, bars: readonly SignalBar[]): { condition: string; explanation: string } {
  const bar = bars[det.barIndex];
  const date = bar ? formatDateLocal(bar.t) : "";
  switch (det.ruleId) {
    case "ruptura": {
      const side = det.direction === "alza" ? "máximo" : "mínimo";
      const rel = det.direction === "alza" ? "por encima" : "por debajo";
      return {
        condition: `Cierre ${rel} del ${side} de las 252 ruedas anteriores: ${formatPrice(det.value)} contra ${formatPrice(det.level)}.`,
        explanation: `El cierre del ${date} (${formatPrice(det.value)}) quedó ${rel} del ${side} de las 252 ruedas anteriores (${formatPrice(det.level)}).`,
      };
    }
    case "volumen-anormal":
      return {
        condition: `Volumen de al menos 2 veces el promedio de las 20 ruedas anteriores: ${formatVolume(det.value)} contra ${formatVolume(det.level)} (${formatPrice(det.ratio)} veces).`,
        explanation: `El ${date} se operó ${formatPrice(det.ratio)} veces el volumen promedio de las 20 ruedas anteriores. No indica un sentido.`,
      };
    case "gap": {
      const rel = det.direction === "alza" ? "por encima" : "por debajo";
      return {
        condition: `Apertura a 2 % o más del cierre anterior: ${formatPrice(det.value)} contra ${formatPrice(det.level)} (${formatPct((det.ratio ?? 0) * 100)}).`,
        explanation: `El ${date} abrió ${rel} del cierre anterior, con una diferencia de ${formatPct((det.ratio ?? 0) * 100)}.`,
      };
    }
    case "cruce-ema": {
      const rel = det.direction === "alza" ? "por encima" : "por debajo";
      return {
        condition: `La EMA 9 pasó ${rel} de la EMA 50 en el cierre del ${date} (diferencia ${formatPrice(det.value, 4)}).`,
        explanation: `Con el cierre del ${date}, la media exponencial de 9 ruedas quedó ${rel} de la de 50 ruedas, después de no estarlo en la rueda anterior.`,
      };
    }
  }
}

export interface InstrumentRadar {
  key: InstrumentKey;
  meta: InstrumentMeta;
  bars: SignalBar[];
  provenance: DataProvenance;
}

/** Barras diarias completas de cada instrumento, tal como las entrega el proveedor. */
export async function loadRadarBars(
  provider: MarketDataProvider,
  keys: readonly InstrumentKey[],
  metas: ReadonlyMap<string, InstrumentMeta>,
  asOfUtc: string,
  refDayMs: number,
  clampFrom: (ms: number) => number,
): Promise<InstrumentRadar[]> {
  // Ruedas hábiles hacia atrás desde el día de referencia (calendario DEMO, sin feriados).
  let from = refDayMs;
  for (let k = 0; k < HISTORY_SESSIONS; k++) {
    do from -= DAY_MS;
    while (new Date(from).getUTCDay() === 0 || new Date(from).getUTCDay() === 6);
  }
  return Promise.all(
    keys.map(async (key) => {
      const meta = metas.get(key.instrumentId);
      if (!meta) throw new Error(`Falta el instrumento ${key.symbol} en el proveedor.`);
      const result = await provider.getBars(key, "1D", iso(clampFrom(from)), asOfUtc);
      const bars = result.bars.map((b: Bar) => ({
        id: b.barId,
        t: b.startUtc,
        o: b.o,
        h: b.h,
        l: b.l,
        c: b.c,
        v: b.v,
      }));
      return { key, meta, bars, provenance: result.provenance };
    }),
  );
}

/** Enlace al detalle de una señal: conserva el resto del estado y pone el foco en su título. */
export function signalHref(params: TerminalParams, signalId: string): string {
  const base = hrefFor(params);
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}senal=${encodeURIComponent(signalId)}#senal-titulo`;
}

export function buildRadar(
  instruments: readonly InstrumentRadar[],
  options: { asOfUtc: string; params: TerminalParams; requestedSignal: string | null; notices: string[] },
): RadarModel {
  const asOfMs = Date.parse(options.asOfUtc);
  const universe = instruments
    .map(({ key }) => `${key.symbol} (${key.market}, ${key.tradingCurrency}, ${key.settlement})`)
    .join("; ");
  const rules = SIGNAL_RULES.map((spec) => ruleOf(spec, universe));
  const ruleById = new Map(rules.map((r) => [r.ruleId, r]));

  const signals: SignalEvidence[] = [];
  const details = new Map<string, SignalDetailModel>();
  const rows: RadarRow[] = [];
  const notEvaluated: RadarNotEvaluatedRow[] = [];
  let evaluations = 0;
  let skippedCount = 0;

  for (const inst of instruments) {
    const { detections, notEvaluated: skipped } = evaluateSignals(inst.bars, {
      qualityOk: inst.provenance.quality === "ok",
      asOfMs,
      calendar: CALENDAR,
      window: DETECTION_WINDOW,
    });

    // Motivos agrupados por regla y motivo, con las fechas evaluadas y el rango de barras disponibles.
    evaluations += Math.min(DETECTION_WINDOW, inst.bars.length) * SIGNAL_RULES.length;
    skippedCount += skipped.length;
    const groups = new Map<string, RadarNotEvaluatedRow & { min: number; max: number }>();
    for (const s of skipped) {
      const k = `${s.ruleId}|${s.reason}`;
      const date = formatDateLocal(inst.bars[s.barIndex]?.t ?? "");
      const g = groups.get(k);
      if (g) {
        g.dates.push(date);
        g.min = Math.min(g.min, s.available);
        g.max = Math.max(g.max, s.available);
      } else {
        groups.set(k, {
          symbol: inst.key.symbol,
          ruleLabel: RULE_LABELS[s.ruleId],
          reason: s.reason,
          required: s.required,
          availableLabel: "",
          dates: [date],
          min: s.available,
          max: s.available,
        });
      }
    }
    for (const { min, max, ...row } of groups.values()) {
      notEvaluated.push({ ...row, availableLabel: min === max ? String(min) : `${String(min)} a ${String(max)}` });
    }

    for (const det of detections) {
      const rule = ruleById.get(det.ruleId);
      const bar = inst.bars[det.barIndex];
      if (!rule || !bar) continue;
      const composition = `${inst.key.instrumentId}|${rule.ruleId}|${rule.ruleVersion}|${rule.parameterHash}|${inst.provenance.datasetVersion}|${bar.id}`;
      const signalId = `sig-${fnv1a32(composition)}`;
      const inputBars = inst.bars.slice(det.inputFrom, det.barIndex + 1);
      const { condition, explanation } = describe(det, inst.bars);
      const limitations = [...COMMON_LIMITATIONS, RULE_LIMITATIONS[det.ruleId]];
      const evidence: SignalEvidence = {
        signalId,
        instrument: inst.key,
        ruleId: rule.ruleId,
        ruleVersion: rule.ruleVersion,
        parameterHash: rule.parameterHash,
        detectedAtUtc: iso(det.detectedAtMs),
        validUntilUtc: iso(det.validUntilMs),
        status: det.status,
        inputBarIds: inputBars.map((b) => b.id),
        conditions: [condition],
        explanation,
        limitations,
        provenance: inst.provenance,
      };
      signals.push(evidence);
      const invalidationBar = det.invalidation ? inst.bars[det.invalidation.barIndex] : undefined;
      rows.push({
        signalId,
        symbol: inst.key.symbol,
        ruleId: det.ruleId,
        ruleLabel: RULE_LABELS[det.ruleId],
        directionLabel: DIRECTION_LABELS[det.direction],
        detectedAtUtc: evidence.detectedAtUtc,
        detectedLabel: formatDateLocal(bar.t),
        status: det.status,
        statusLabel: STATUS_LABELS[det.status],
        href: signalHref(options.params, signalId),
      });
      details.set(signalId, {
        signalId,
        composition,
        symbol: inst.key.symbol,
        name: inst.meta.name,
        ruleLabel: RULE_LABELS[det.ruleId],
        directionLabel: DIRECTION_LABELS[det.direction],
        rule,
        parameters: Object.keys(rule.parameters)
          .sort()
          .map((name) => ({ name, value: rule.parameters[name] ?? 0 })),
        inputBars: inputBars.map((b) => ({ barId: b.id, dateLabel: formatDateLocal(b.t) })),
        detectedUtcLabel: utcLabel(det.detectedAtMs),
        detectedLocalLabel: localLabel(det.detectedAtMs),
        validUntilUtcLabel: utcLabel(det.validUntilMs),
        validUntilLocalLabel: localLabel(det.validUntilMs),
        evaluatedUtcLabel: utcLabel(asOfMs),
        evaluatedLocalLabel: localLabel(asOfMs),
        status: det.status,
        statusLabel: STATUS_LABELS[det.status],
        invalidationLabel:
          det.invalidation && invalidationBar
            ? `Invalidada con el cierre del ${formatDateLocal(invalidationBar.t)} (${formatPrice(invalidationBar.c)}): ${INVALIDATION[det.ruleId]}`
            : null,
        conditions: evidence.conditions,
        explanation,
        limitations,
        provenanceLabel: `${inst.provenance.mode} · datos sintéticos · ${inst.provenance.provider} · dataset ${inst.provenance.datasetVersion} · calidad ${inst.provenance.quality}`,
        closeHref: `${hrefFor(options.params)}#radar-titulo`,
      });
    }
  }

  // Orden cronológico (no de conveniencia): detección más reciente primero, después símbolo, regla e id.
  const order = (a: RadarRow, b: RadarRow) =>
    b.detectedAtUtc.localeCompare(a.detectedAtUtc) ||
    a.symbol.localeCompare(b.symbol) ||
    a.ruleId.localeCompare(b.ruleId) ||
    a.signalId.localeCompare(b.signalId);
  rows.sort(order);

  let detail: SignalDetailModel | null = null;
  const requested = options.requestedSignal;
  if (requested !== null) {
    const id = requested.trim();
    if (id === "") options.notices.push("El parámetro «senal» está vacío; se muestra la lista del radar.");
    else {
      detail = details.get(id) ?? null;
      if (detail === null) {
        options.notices.push(`La señal «${id.slice(0, 40)}» no está en el radar; se muestra la lista.`);
      }
    }
  }

  const firstDay = instruments[0]?.bars.at(-DETECTION_WINDOW)?.t;
  const lastDay = instruments[0]?.bars.at(-1)?.t;
  return {
    rules,
    signals,
    rows,
    notEvaluated,
    windowLabel:
      firstDay && lastDay
        ? `Ruedas completas del ${formatDateLocal(firstDay)} al ${formatDateLocal(lastDay)}; evaluado el ${localLabel(asOfMs)}.`
        : "Sin ruedas completas para evaluar.",
    note: RADAR_NOTE,
    statusHelp: STATUS_HELP,
    disclaimer: SIGNAL_DISCLAIMER,
    emptyLabel:
      rows.length > 0
        ? null
        : evaluations === 0
          ? "No hay ruedas completas para evaluar."
          : skippedCount >= evaluations
            ? "No se pudo evaluar ninguna regla en las ruedas de la ventana: los motivos están abajo."
            : skippedCount > 0
              ? "Ninguna regla se cumplió en las evaluaciones que se pudieron hacer; algunas no se pudieron evaluar (motivos abajo). Eso no indica nada sobre lo que vendrá."
              : "Ninguna regla se cumplió en las ruedas evaluadas. Eso no indica nada sobre lo que vendrá.",
    detail,
  };
}
