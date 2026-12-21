import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dateKeyLocal,
  formatDateLocal,
  formatDateTimeLocal,
  formatNumber,
  formatPct,
  formatPrice,
  formatSigned,
  formatTimeLocal,
  formatUtcTime,
  formatVolume,
} from "../../../src/lib/format.ts";
import { rangeSpec } from "../../../src/features/terminal/ranges.ts";
import { assetClassLabel, currencyLabel } from "../../../src/features/terminal/labels.ts";

const MINUS = "−";

test("null → —", () => {
  for (const f of [formatPrice, formatPct, formatSigned, formatVolume]) assert.equal(f(null), "—");
});

test("precios y signos en es-AR con signo menos tipográfico", () => {
  assert.equal(formatPrice(1234.5), "1.234,50");
  assert.equal(formatPrice(-3), `${MINUS}3,00`);
  assert.equal(formatPct(1.956), "+1,96 %");
  assert.equal(formatPct(-2.454), `${MINUS}2,45 %`);
  assert.equal(formatSigned(12.345), "+12,35");
  assert.equal(formatSigned(-0.001), "0,00");
  assert.ok(!formatPct(-1).includes("-"));
});

test("volumen", () => {
  assert.equal(formatVolume(448910), "448.910");
  assert.equal(formatVolume(1234567), "1,2 M");
  assert.equal(formatVolume(58_200_000_000), "58,2 mil M");
});

test("fechas en Buenos Aires y UTC", () => {
  const iso = "2026-10-20T18:30:00.000Z";
  assert.equal(formatDateLocal(iso), "20/10/2026");
  assert.equal(formatTimeLocal(iso), "15:30");
  assert.equal(formatDateTimeLocal(iso), "20/10/2026 15:30");
  assert.equal(formatUtcTime(iso), "18:30 UTC");
  assert.equal(formatDateLocal("no-es-fecha"), "—");
});

test("fecha calendario en Buenos Aires: de 21:00 a 24:00 locales, la UTC ya es la del día siguiente", () => {
  assert.equal(dateKeyLocal("2026-10-20T18:30:00.000Z"), "2026-10-20");
  assert.equal(dateKeyLocal("2026-10-24T00:30:00.000Z"), "2026-10-23");
  assert.equal(dateKeyLocal("2026-10-24T02:59:59.999Z"), "2026-10-23");
  assert.equal(dateKeyLocal("2026-10-24T03:00:00.000Z"), "2026-10-24");
  assert.equal(dateKeyLocal("2026-01-05T01:00:00.000Z"), "2026-01-04");
  assert.equal(dateKeyLocal("no-es-fecha"), null);
});

test("rangos", () => {
  assert.deepEqual(rangeSpec("1D"), { resolution: "5m", points: 72, indicatorsAvailable: false, label: "hoy" });
  assert.equal(rangeSpec("1S").label, "en la semana");
  assert.equal(rangeSpec("1S").indicatorsAvailable, false);
  assert.deepEqual(rangeSpec("1M"), { resolution: "1D", points: 21, indicatorsAvailable: true, label: "en el mes" });
  assert.equal(rangeSpec("3M").points, 63);
  assert.equal(rangeSpec("1A").points, 252);
  assert.deepEqual(rangeSpec("5A"), { resolution: "1W", points: 260, indicatorsAvailable: true, label: "en 5 años" });
});

test("etiquetas", () => {
  assert.equal(assetClassLabel("corporate_bond"), "Obligaciones negociables");
  assert.equal(assetClassLabel("index"), "Índices");
  const base = { instrumentId: "demo-x", symbol: "DEMOX", market: "BYMA", settlement: "24H" } as const;
  assert.equal(currencyLabel({ ...base, tradingCurrency: "ARS" }, "equity"), "ARS");
  assert.equal(currencyLabel({ ...base, tradingCurrency: "USD", fxVenue: "MEP" }, "sovereign_bond"), "USD MEP");
  assert.equal(currencyLabel({ ...base, tradingCurrency: "USD", fxVenue: "CCL" }, "corporate_bond"), "USD CCL");
  assert.equal(currencyLabel({ ...base, tradingCurrency: "ARS" }, "index"), "puntos");
});

test("formatPrice y formatSigned aceptan otra cantidad de decimales", () => {
  assert.equal(formatPrice(0.12345, 4), "0,1235");
  assert.equal(formatPrice(1234.5), "1.234,50");
  assert.equal(formatSigned(0.0213, 4), "+0,0213");
  assert.equal(formatSigned(-0.00004, 4), "0,0000");
  assert.equal(formatSigned(-0.0213, 4), "−0,0213");
});

// D-6: el eje del gráfico, el comparador y la lectura descriptiva usan formatNumber, del mismo módulo.
test("formatNumber: decimales fijos o en rango, separador es-AR y signo menos tipográfico", () => {
  assert.equal(formatNumber(1234.5, 0), "1.235");
  assert.equal(formatNumber(100, 0), "100");
  assert.equal(formatNumber(1234.5, 2), "1.234,50");
  assert.equal(formatNumber(0.12, 2, 4), "0,12");
  assert.equal(formatNumber(0.123456, 2, 4), "0,1235");
  assert.equal(formatNumber(-0.5, 2), `${MINUS}0,50`);
  assert.equal(formatNumber(-1234, 0), `${MINUS}1.234`);
  assert.equal(formatNumber(null, 2), "—");
  assert.equal(formatNumber(Number.NaN, 2), "—");
  assert.ok(!formatNumber(-3, 1).includes("-"));
});
