/**
 * Parámetros de URL de la terminal: validación contra listas cerradas, enlaces y filtro del panel.
 * Puro: nunca lanza. Un valor inválido se ignora, se usa el predeterminado y queda un aviso.
 */
import { DEFAULT_SYMBOL } from "./config.ts";
import { RANGE_IDS } from "./ranges.ts";
import type {
  ChartType,
  CurrencyMode,
  InstrumentRow,
  ParsedParams,
  RangeId,
  SearchOutcome,
  TerminalParams,
} from "./types.ts";

export type SearchParamsInput = Readonly<Record<string, string | string[] | undefined>>;

const CHART_TYPES: readonly ChartType[] = ["area", "linea", "velas"];
const CURRENCIES: readonly CurrencyMode[] = ["ars", "usd"];
const MAX_TEXT = 40;
const MAX_COMPARE = 3;
/** Valor de `?comparar=` que deja solo el índice en el comparador. */
export const COMPARE_NONE = "ninguna";

export const DEFAULT_PARAMS: Readonly<TerminalParams> = {
  symbol: DEFAULT_SYMBOL,
  range: "1A",
  type: "area",
  sma: true,
  query: "",
  compare: [],
  compareNone: false,
  currency: "ars",
};

/** Recorta un valor crudo para mostrarlo en un aviso sin reproducir textos largos. */
function clip(raw: string): string {
  const flat = raw.replace(/\s+/g, " ").trim();
  return flat.length > MAX_TEXT ? `${flat.slice(0, MAX_TEXT)}…` : flat;
}

function isOneOf<T extends string>(list: readonly T[], value: string): value is T {
  return (list as readonly string[]).includes(value);
}

export function parseParams(search: SearchParamsInput, symbols: readonly string[], indexSymbol: string): ParsedParams {
  const notices: string[] = [];
  const params: TerminalParams = { ...DEFAULT_PARAMS, compare: [] };

  const read = (name: string): string | undefined => {
    const value = search[name];
    if (Array.isArray(value)) {
      if (value.length > 1) notices.push(`El parámetro «${name}» se repitió; se usó el primer valor.`);
      return value[0];
    }
    return value;
  };

  const simbolo = read("simbolo");
  if (simbolo !== undefined) {
    const s = simbolo.trim().toUpperCase();
    if (symbols.includes(s)) params.symbol = s;
    else notices.push(`El símbolo «${clip(simbolo)}» no existe en el universo DEMO; se muestra ${DEFAULT_SYMBOL}.`);
  }

  const rango = read("rango");
  if (rango !== undefined) {
    const r = rango.trim().toUpperCase();
    if (isOneOf<RangeId>(RANGE_IDS, r)) params.range = r;
    else notices.push(`El rango «${clip(rango)}» no es válido; se usa 1A.`);
  }

  const tipo = read("tipo");
  if (tipo !== undefined) {
    const t = tipo.trim().toLowerCase();
    if (isOneOf<ChartType>(CHART_TYPES, t)) params.type = t;
    else notices.push(`El tipo de gráfico «${clip(tipo)}» no es válido; se usa área.`);
  }

  const medias = read("medias");
  if (medias !== undefined) {
    const m = medias.trim();
    if (m === "0") params.sma = false;
    else if (m === "1") params.sma = true;
    else notices.push(`El valor «${clip(medias)}» de medias no es válido; se muestran las medias.`);
  }

  const buscar = read("buscar");
  if (buscar !== undefined) {
    const q = buscar.replace(/\s+/g, " ").trim();
    if (q.length > MAX_TEXT) notices.push(`La búsqueda se recortó a ${String(MAX_TEXT)} caracteres.`);
    params.query = q.slice(0, MAX_TEXT);
  }

  const comparar = read("comparar");
  if (comparar !== undefined && comparar.trim() !== "") {
    const seen = new Set<string>();
    let extra = 0;
    let sawNone = false;
    for (const part of comparar.split(",")) {
      const s = part.trim().toUpperCase();
      if (s === "") continue;
      if (s === COMPARE_NONE.toUpperCase()) {
        sawNone = true;
        continue;
      }
      if (s === indexSymbol) {
        notices.push(`El índice ${indexSymbol} siempre está en el comparador; no hace falta elegirlo.`);
      } else if (!symbols.includes(s)) {
        notices.push(`El símbolo «${clip(part)}» para comparar no existe en el universo DEMO; se ignoró.`);
      } else if (seen.has(s)) {
        notices.push(`El símbolo ${s} se repitió en el comparador; se usó una vez.`);
      } else if (params.compare.length >= MAX_COMPARE) {
        extra += 1;
      } else {
        seen.add(s);
        params.compare.push(s);
      }
    }
    if (extra > 0) {
      notices.push(`El comparador admite hasta ${String(MAX_COMPARE)} especies; se ignoraron las demás.`);
    }
    // «ninguna» vale solo si no quedó ninguna especie válida: una especie elegida tiene prioridad.
    params.compareNone = sawNone && params.compare.length === 0;
  }

  const moneda = read("moneda");
  if (moneda !== undefined) {
    const c = moneda.trim().toLowerCase();
    if (isOneOf<CurrencyMode>(CURRENCIES, c)) params.currency = c;
    else notices.push(`La moneda «${clip(moneda)}» no existe; se muestra en la moneda de negociación.`);
  }

  let open = false;
  const ir = read("ir");
  if (ir !== undefined) {
    if (ir.trim() === "1") open = true;
    else notices.push(`El valor «${clip(ir)}» de ir no es válido; la búsqueda solo filtra la lista.`);
  }

  const signal = read("senal") ?? null;

  return { params, notices, open, signal };
}

/**
 * Enter en el buscador: con `open` y una búsqueda no vacía, abre el símbolo exacto (sin distinguir mayúsculas
 * ni tildes) o, si no lo hay, el único resultado. Con varios o ninguno conserva la ficha. Devuelve parámetros
 * nuevos, sin mutar los recibidos; al abrir, la búsqueda queda vacía.
 */
export function resolveSearch(
  params: TerminalParams,
  open: boolean,
  rows: readonly Pick<InstrumentRow, "symbol" | "name">[],
): { params: TerminalParams; outcome: SearchOutcome | null } {
  const query = params.query.trim();
  if (!open || query === "") return { params, outcome: null };
  const q = normalize(query);
  const matches = filterRows(rows, query);
  const target = rows.find((r) => normalize(r.symbol) === q) ?? (matches.length === 1 ? matches[0] : undefined);
  if (target) {
    return {
      params: { ...params, symbol: target.symbol, query: "" },
      outcome: { kind: "opened", query, symbol: target.symbol },
    };
  }
  if (matches.length > 1) return { params, outcome: { kind: "multiple", query, count: matches.length } };
  return { params, outcome: { kind: "none", query } };
}

/** Enlace "/?…" con los parámetros que difieren del predeterminado, en orden fijo. "/" si no queda ninguno. */
export function hrefFor(params: TerminalParams, patch: Partial<TerminalParams> = {}): string {
  const p: TerminalParams = { ...params, ...patch };
  const q = new URLSearchParams();
  if (p.symbol !== DEFAULT_PARAMS.symbol) q.set("simbolo", p.symbol);
  if (p.range !== DEFAULT_PARAMS.range) q.set("rango", p.range);
  if (p.type !== DEFAULT_PARAMS.type) q.set("tipo", p.type);
  if (!p.sma) q.set("medias", "0");
  if (p.query !== "") q.set("buscar", p.query);
  if (p.compare.length > 0) q.set("comparar", p.compare.join(","));
  else if (p.compareNone) q.set("comparar", COMPARE_NONE);
  // Solo "usd" va en la URL: así todos los enlaces conservan la moneda elegida.
  if (p.currency === "usd") q.set("moneda", "usd");
  const text = q.toString();
  return text === "" ? "/" : `/?${text}`;
}

function normalize(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Coincidencia por símbolo o nombre, sin distinguir mayúsculas ni tildes. */
export function filterRows<T extends Pick<InstrumentRow, "symbol" | "name">>(rows: readonly T[], query: string): T[] {
  const q = normalize(query.trim());
  if (q === "") return [...rows];
  return rows.filter((r) => normalize(r.symbol).includes(q) || normalize(r.name).includes(q));
}
