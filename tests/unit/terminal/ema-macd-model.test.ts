/**
 * EMA 9/50/200 y MACD en el modelo del gráfico (TAREA-10, decisión 0011): calentamiento, temporalidades,
 * discontinuidades, falta de historia y que el resto del modelo no cambie.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createDemoProvider, demoInstrumentKeys, type DemoProvider } from "../../../src/adapters/demo/index.ts";
import { ema, macd } from "../../../src/engines/indicators.ts";
import { breaksAfterDrops, buildTerminalModel, windowed, type Ohlcv } from "../../../src/features/terminal/build.ts";
import { TERMINAL_AS_OF_UTC, TERMINAL_SEED } from "../../../src/features/terminal/config.ts";
import { parseParams, type SearchParamsInput } from "../../../src/features/terminal/params.ts";
import { rangeSpec } from "../../../src/features/terminal/ranges.ts";
import type { ChartPoint, TerminalModel } from "../../../src/features/terminal/types.ts";

const provider = createDemoProvider({ seed: TERMINAL_SEED, asOfUtc: TERMINAL_AS_OF_UTC });
const keys = demoInstrumentKeys().filter((k) => k.market === "BYMA");
const adrKeys = demoInstrumentKeys().filter((k) => k.market === "EXTERIOR");
const SYMBOLS = keys.map((k) => k.symbol);
const INDEX = "DEMOINDICE";
const INDICATORS = ["ema9", "ema50", "ema200", "macd", "macdSignal", "macdHistogram"] as const;

function load(search: SearchParamsInput = {}, p: DemoProvider = provider): Promise<TerminalModel> {
  return buildTerminalModel(p, keys, parseParams(search, SYMBOLS, INDEX), adrKeys);
}

const relClose = (a: number | null | undefined, b: number, rel: number, msg: string) => {
  assert.ok(a !== null && a !== undefined, `${msg}: se esperaba un número`);
  assert.ok(Math.abs(a - b) <= rel * Math.max(1, Math.abs(b)), `${msg}: ${String(a)} contra ${String(b)}`);
};

test("1M, 3M, 1A y 5A, en pesos y en USD: EMA y MACD calentados desde el primer punto, sin nota", async () => {
  for (const rango of ["1M", "3M", "1A", "5A"]) {
    for (const moneda of ["ars", "usd"]) {
      for (const simbolo of ["DEMOALFA", INDEX]) {
        const m = await load({ rango, moneda, simbolo });
        const ctx = `${simbolo} ${rango} ${moneda}`;
        assert.equal(m.chart.currency, moneda, ctx);
        assert.equal(m.chart.indicatorsAvailable, true, ctx);
        assert.equal(m.chart.showEma, true, ctx);
        assert.equal(m.chart.periodUnit, rango === "5A" ? "semanas" : "ruedas", ctx);
        assert.equal(m.chart.indicatorNote, null, ctx);
        for (const p of m.chart.points) {
          for (const k of INDICATORS) assert.notEqual(p[k], null, `${ctx} ${p.t} ${k}`);
        }
      }
    }
  }
});

test("1D y 1S (barras de 5 minutos): no se calculan, sin nota ni valores", async () => {
  for (const rango of ["1D", "1S"]) {
    const m = await load({ rango });
    assert.equal(m.chart.indicatorsAvailable, false, rango);
    assert.equal(m.chart.showEma, false, rango);
    assert.equal(m.chart.indicatorNote, null, rango);
    for (const p of m.chart.points) for (const k of INDICATORS) assert.equal(p[k], null, `${rango} ${k}`);
  }
});

test("calentamiento: la EMA 200 y el MACD del gráfico difieren menos del 0,3 % de los de una historia mucho más larga", async () => {
  const m = await load({ rango: "1A" });
  const key = keys.find((k) => k.symbol === "DEMOALFA");
  assert.ok(key);
  // Historia desde 2005 más la rueda en curso, armada con la cotización (como el gráfico).
  const { bars } = await provider.getBars(key, "1D", "2005-01-03T00:00:00.000Z", TERMINAL_AS_OF_UTC);
  const t = [...bars.map((b) => b.startUtc), "2026-10-20T14:00:00.000Z"];
  const closes = [...bars.map((b) => b.c), m.selected.last ?? 0];
  const index = new Map(t.map((v, i) => [v, i]));
  const long = { ema9: ema(closes, 9), ema50: ema(closes, 50), ema200: ema(closes, 200), m: macd(closes) };
  for (const p of m.chart.points) {
    const i = index.get(p.t);
    assert.ok(i !== undefined, p.t);
    assert.equal(closes[i], p.c, p.t);
    // EMA 9 y 50: la semilla ya no pesa (1e-9). EMA 200 y MACD: calentados, dentro del 0,3 % del precio.
    relClose(p.ema9, long.ema9[i] ?? 0, 1e-9, `${p.t} ema9`);
    relClose(p.ema50, long.ema50[i] ?? 0, 1e-6, `${p.t} ema50`);
    relClose(p.ema200, long.ema200[i] ?? 0, 0.003, `${p.t} ema200`);
    const scale = Math.abs(long.ema200[i] ?? 1);
    for (const [k, ref] of [
      ["macd", long.m.line[i]],
      ["macdSignal", long.m.signal[i]],
      ["macdHistogram", long.m.histogram[i]],
    ] as const) {
      const v = p[k];
      assert.ok(v !== null && ref !== null && ref !== undefined, `${p.t} ${k}`);
      assert.ok(Math.abs(v - ref) <= 0.003 * scale, `${p.t} ${k}: ${String(v)} contra ${String(ref)}`);
    }
  }
});

test("sin historia suficiente (hora de referencia en 2000): sin valores ni ceros, y una nota que lo dice", async () => {
  const early = createDemoProvider({ seed: TERMINAL_SEED, asOfUtc: "2000-06-01T18:30:00.000Z" });
  const m = await load({ rango: "1A" }, early);
  assert.ok(m.chart.points.length > 0);
  assert.ok(m.chart.points.every((p) => p.ema200 === null));
  for (const p of m.chart.points) for (const k of INDICATORS) assert.notEqual(p[k], 0, `${p.t} ${k}`);
  const note = m.chart.indicatorNote ?? "";
  assert.ok(note.includes("EMA 200 (pide 800 ruedas seguidas)"), note);
  assert.ok(note.includes("MACD (pide 104 ruedas seguidas)"), note);
  // Con cien ruedas, la EMA 9 ya está calentada al final del rango.
  assert.notEqual(m.chart.points.at(-1)?.ema9, null);
});

test("medias=0 oculta solo las EMA: el MACD y su tabla siguen", async () => {
  const m = await load({ medias: "0", rango: "3M" });
  assert.equal(m.chart.showEma, false);
  assert.equal(m.chart.indicatorsAvailable, true);
  assert.ok(m.chart.points.every((p) => p.macd !== null && p.macdSignal !== null));
});

test("discontinuidad: después de un corte los indicadores se reinician y vuelven calentados", () => {
  const series: Ohlcv[] = Array.from({ length: 1200 }, (_, i) => {
    const c = 100 + Math.sin(i / 7) * 5 + i * 0.01;
    return { t: `t${String(i).padStart(5, "0")}`, o: c, h: c, l: c, c, v: 1 };
  });
  const spec = { ...rangeSpec("1A"), points: 400 };
  const cut = series[1000]?.t ?? "";
  const points = windowed(series, spec, new Set([cut]));
  const at = (t: string): ChartPoint | undefined => points.find((p) => p.t === t);
  // Antes del corte: todo calentado.
  assert.notEqual(at("t00999")?.ema200, null);
  // Después: la EMA 9 vuelve a las 36 observaciones; el MACD, a las 104; la EMA 200 no alcanza (200 < 800).
  assert.equal(at("t01034")?.ema9, null);
  assert.notEqual(at("t01035")?.ema9, null);
  assert.equal(at("t01102")?.macd, null);
  assert.notEqual(at("t01103")?.macd, null);
  assert.ok(points.filter((p) => p.t >= cut).every((p) => p.ema200 === null));
  // Lo que se muestra después del corte se calcula solo con datos posteriores.
  const after = series.slice(1000).map((p) => p.c);
  const e9 = ema(after, 9);
  assert.equal(at("t01100")?.ema9, e9[100]);
});

/**
 * Proveedor de prueba: el DEMO, con el CCL de esas fechas en 0. La conversión omite las ruedas cuyo último CCL
 * publicado no es válido, aunque haya uno anterior; así aparecen omisiones a mitad de la serie. No cambia el
 * proveedor: lo envuelve.
 */
function withInvalidCcl(base: DemoProvider, dates: ReadonlySet<string>): DemoProvider {
  return {
    mode: base.mode,
    capabilities: () => base.capabilities(),
    listInstruments: (filter) => base.listInstruments(filter),
    getQuotes: (k) => base.getQuotes(k),
    getBars: (key, resolution, from, to) => base.getBars(key, resolution, from, to),
    getSession: (d) => base.getSession(d),
    listReferenceSeries: () => base.listReferenceSeries(),
    getReferenceSeries: async (id, from, to) => {
      const r = await base.getReferenceSeries(id, from, to);
      if (id !== "fx_ccl") return r;
      return { ...r, points: r.points.map((p) => (dates.has(p.dateLocal) ? { ...p, value: 0 } : p)) };
    },
  };
}

// Semana completa omitida: el CCL del viernes 5/6 al jueves 11/6 es inválido, así que las ruedas del 8/6 al 12/6
// no tienen CCL válido. Rueda suelta: el CCL del miércoles 12/8 es inválido, así que se omite el jueves 13/8.
const GAPPED = withInvalidCcl(
  provider,
  new Set(["2026-06-05", "2026-06-08", "2026-06-09", "2026-06-10", "2026-06-11", "2026-08-12"]),
);
const at = (t: string) => `2026-${t}T14:00:00.000Z`;

test("omisiones en USD, diario (1A): faltan las ruedas, el punto siguiente abre un tramo y los indicadores se reinician", async () => {
  const m = await load({ rango: "1A", moneda: "usd" }, GAPPED);
  assert.equal(m.chart.currency, "usd");
  const ts = m.chart.points.map((p) => p.t);
  for (const d of ["06-08", "06-09", "06-10", "06-11", "06-12", "08-13"]) assert.ok(!ts.includes(at(d)), d);
  const gaps = m.chart.points.filter((p) => p.gapBefore).map((p) => p.t);
  assert.deepEqual(gaps, [at("06-15"), at("08-14")]);
  assert.ok((m.chart.conversionNote ?? "").includes("Se omitieron 6 ruedas"), m.chart.conversionNote ?? "");
  const point = (d: string): ChartPoint | undefined => m.chart.points.find((p) => p.t === at(d));
  // Antes de la primera omisión, todo calentado; después, la EMA 9 vuelve a las 36 ruedas y el MACD no llega.
  assert.notEqual(point("06-05")?.ema200, null);
  assert.equal(point("06-15")?.ema9, null);
  assert.equal(point("06-15")?.macd, null);
  const after = m.chart.points.filter((p) => p.t >= at("06-15"));
  assert.ok(after.every((p) => p.ema200 === null && p.macd === null));
  // La EMA 9 vuelve después de 36 ruedas desde el 15/6, y se corta otra vez en el 14/8.
  assert.notEqual(after[35]?.ema9, null);
  assert.equal(after[34]?.ema9, null);
  assert.equal(point("08-14")?.ema9, null);
  assert.ok((m.chart.indicatorNote ?? "").includes("EMA 200"), m.chart.indicatorNote ?? "");
});

test("omisiones en USD, semanal (5A): la semana completa falta y corta; la parcial entra con sus días convertidos", async () => {
  const [m, ccl] = await Promise.all([
    load({ rango: "5A", moneda: "usd" }, GAPPED),
    GAPPED.getReferenceSeries("fx_ccl", "2026-08-01", "2026-08-20"),
  ]);
  const ts = m.chart.points.map((p) => p.t);
  assert.ok(!ts.includes(at("06-08")), "la semana del 8/6 no tiene días convertidos");
  assert.deepEqual(
    m.chart.points.filter((p) => p.gapBefore).map((p) => p.t),
    [at("06-15")],
  );
  // Semana del 10/8, parcial: entra sin corte, con los días convertidos (falta el jueves 13).
  const week = m.chart.points.find((p) => p.t === at("08-10"));
  assert.ok(week);
  assert.equal(week.gapBefore, false);
  const key = keys.find((k) => k.symbol === "DEMOALFA");
  assert.ok(key);
  const days = (await provider.getBars(key, "1D", "2026-08-10T00:00:00.000Z", "2026-08-15T00:00:00.000Z")).bars;
  const cclOf = (d: string) => ccl.points.find((p) => p.dateLocal === d)?.value ?? Number.NaN;
  const [mon, , , , fri] = days;
  assert.ok(mon && fri);
  assert.ok(Math.abs(week.o - mon.o / cclOf("2026-08-07")) < 1e-12, "apertura: lunes con el CCL del viernes 7");
  assert.ok(Math.abs(week.c - fri.c / cclOf("2026-08-13")) < 1e-12, "cierre: viernes con el CCL del jueves 13");
  // El máximo y el mínimo salen solo de los días convertidos (lunes, martes, miércoles y viernes).
  const converted = [0, 1, 2, 4].map((i) => {
    const d = days[i];
    assert.ok(d);
    const rate = cclOf(["2026-08-07", "2026-08-10", "2026-08-11", "", "2026-08-13"][i] ?? "");
    return { h: d.h / rate, l: d.l / rate };
  });
  assert.ok(Math.abs(week.h - Math.max(...converted.map((c) => c.h))) < 1e-12);
  assert.ok(Math.abs(week.l - Math.min(...converted.map((c) => c.l))) < 1e-12);
  // Después del corte del 15/6, los indicadores se reinician.
  const afterCut = m.chart.points.filter((p) => p.t >= at("06-15"));
  assert.ok(afterCut.every((p) => p.ema9 === null || afterCut.indexOf(p) >= 35));
  assert.equal(afterCut[0]?.ema9, null);
});

test("cortes: solo las omisiones entre puntos conservados cortan la serie; las del comienzo no", () => {
  const all = ["a", "b", "c", "d", "e", "f"];
  assert.deepEqual([...breaksAfterDrops(all, ["c", "d", "e", "f"])], []);
  assert.deepEqual([...breaksAfterDrops(all, ["a", "b", "d", "f"])], ["d", "f"]);
  assert.deepEqual([...breaksAfterDrops(all, all)], []);
});

test("splits: el proveedor DEMO no los genera; el contrato no tiene eventos corporativos", async () => {
  // La regla de la decisión 0011 no infiere splits por saltos de precio. La evidencia es estructural: las
  // barras solo tienen precio y volumen, sin factor de ajuste ni eventos.
  const key = keys.find((k) => k.symbol === "DEMOALFA");
  assert.ok(key);
  const { bars } = await provider.getBars(key, "1D", "2026-01-01T00:00:00.000Z", TERMINAL_AS_OF_UTC);
  for (const b of bars) assert.deepEqual(Object.keys(b).sort(), ["barId", "c", "h", "l", "o", "startUtc", "v"]);
});

/** Fila sin `settlementLabel`, que la TAREA-14 agregó después de la huella; conserva el orden de las claves. */
const withoutSettlement = (row: object): object =>
  Object.fromEntries(Object.entries(row).filter(([k]) => k !== "settlementLabel"));

/**
 * La lectura tal como era antes de la TAREA-19: la beta negativa salía con guion ("-0,06"). Con el formateador único
 * (D-6) sale con el signo menos tipográfico, como el resto de la terminal; es el único cambio, y se deshace solo ahí.
 */
const asBeforeTarea19 = (insights: TerminalModel["insights"]): TerminalModel["insights"] => ({
  ...insights,
  cards: insights.cards.map((c) => {
    if (c.id !== "beta" || !c.value.startsWith("−")) return c;
    assert.ok(!c.value.includes("-") && !c.text.includes("-"), `beta con guion: ${c.value}`);
    return { ...c, value: c.value.replaceAll("−", "-"), text: c.text.replaceAll("−", "-") };
  }),
});

test("la lectura y el resto del modelo (sin el gráfico) no cambiaron con la TAREA-10", async () => {
  // Huellas tomadas con el código de la TAREA-09 (rama tarea-09/rotulos-demo, 8f2cac8) para estos mismos pedidos:
  // SHA-256 del JSON de la lectura y del modelo sin el gráfico, primeros 16 caracteres.
  const insights: Record<string, string> = {
    "DEMOALFA:ars": "8fe6aae9397796d7",
    "DEMOALFA:usd": "a28522436e4bedb8",
    "DEMOBETA:ars": "b25c145f10b6ccec",
    "DEMOBETA:usd": "b068a1d9cc1fa4e4",
    "DEMOGAMMA:ars": "ba49b9190d57fc67",
    "DEMOGAMMA:usd": "d58604d39e7fb6cf",
    "DEMODELTAC:ars": "3a6b988dcb7292a5",
    "DEMODELTAC:usd": "5d57233a44363bd3",
    "DEMOEPSIC:ars": "2180d0cf9512fb5f",
    "DEMOEPSIC:usd": "f8f3978525f0731e",
    "DEMOZETA31:ars": "c95ecf0f91bfbcce",
    "DEMOZETA31:usd": "142e66ecd3f237e2",
    "DEMOETA36D:ars": "3c1de6396435953a",
    "DEMOETA36D:usd": "3c1de6396435953a",
    "DEMOTHETA28:ars": "c5679d6a18a38309",
    "DEMOTHETA28:usd": "c5679d6a18a38309",
    "DEMOALFAC1500:ars": "a1c99be092b47585",
    "DEMOALFAC1500:usd": "0f603b561584e85a",
    "DEMOINDICE:ars": "e16e8f8b0fae0a88",
    "DEMOINDICE:usd": "0996f87fe646a93d",
  };
  const rest: Record<string, string> = {
    "DEMOALFA:ars": "5246b3dde5a36fa1",
    "DEMOALFA:usd": "fdec0e16acf1be67",
    "DEMOBETA:ars": "285dd02a0ea294a6",
    "DEMOBETA:usd": "54bf3b05d84afbd2",
    "DEMOGAMMA:ars": "6d4e575cd64c20f6",
    "DEMOGAMMA:usd": "9e07622cc42b9e9f",
    "DEMODELTAC:ars": "e7846a19adab646a",
    "DEMODELTAC:usd": "58d11febfb5aaaf0",
    "DEMOEPSIC:ars": "036019bc781ed406",
    "DEMOEPSIC:usd": "af318eafaebf3d9c",
    "DEMOZETA31:ars": "c2fb204ab05e33b8",
    "DEMOZETA31:usd": "1a9b60ef1097247b",
    "DEMOETA36D:ars": "4038b65ed0b43517",
    "DEMOETA36D:usd": "9c25b357b1aa816e",
    "DEMOTHETA28:ars": "e27096bfc2278581",
    "DEMOTHETA28:usd": "e1fcb6af607a5254",
    "DEMOALFAC1500:ars": "f06cf0c305f06e15",
    "DEMOALFAC1500:usd": "d8962c7249a46c50",
    "DEMOINDICE:ars": "b7eb0e11260997c5",
    "DEMOINDICE:usd": "c07558404279217a",
  };
  const hash = (v: unknown): string => createHash("sha256").update(JSON.stringify(v)).digest("hex").slice(0, 16);
  for (const [k, expected] of Object.entries(insights)) {
    const [simbolo, moneda] = k.split(":");
    const model = await load({ simbolo, moneda });
    assert.equal(hash(asBeforeTarea19(model.insights)), expected, `lectura ${k}`);
    // `search` (TAREA-11) y `radar` (TAREA-12) son posteriores a la huella: se excluyen de la comparación.
    // `breadth` y `session` (TAREA-14) también son posteriores a la huella.
    // `quality` (TAREA-19) también.
    const { search, radar, breadth, session, quality, ...withoutSearch } = model;
    assert.ok(quality.ok);
    assert.ok(breadth.total > 0 && session.label.length > 0);
    assert.ok(radar.rules.length > 0);
    assert.equal(search, null);
    assert.equal(
      hash({
        ...withoutSearch,
        insights: asBeforeTarea19(withoutSearch.insights),
        // `settlementLabel` (TAREA-14) se agregó a cada fila después de la huella.
        rows: withoutSearch.rows.map(withoutSettlement),
        panelRows: withoutSearch.panelRows.map(withoutSettlement),
        selected: withoutSettlement(withoutSearch.selected),
        chart: null,
      }),
      rest[k],
      `modelo sin el gráfico ${k}`,
    );
  }
});
