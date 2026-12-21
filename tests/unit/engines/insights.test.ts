import { test } from "node:test";
import assert from "node:assert/strict";
import { buildInsights } from "../../../src/engines/insights.ts";
import { formatSignedPct } from "../../../src/lib/format.ts";
import type { InsightInput } from "../../../src/engines/insights.ts";

const ORDER = ["tendencia", "cruce", "rsi", "maximo52", "retorno1a", "beta", "volumen"];
const FORBIDDEN = /compr|vend|recomend|oportunidad|conviene/i;

/** Serie determinista de 400 ruedas: tendencia suave con oscilación. */
function series(n: number, base: number, amp: number): number[] {
  return Array.from({ length: n }, (_, i) => base * (1 + 0.0008 * i + amp * Math.sin(i / 9)));
}

function input(over: Partial<InsightInput> = {}): InsightInput {
  const closes = series(400, 1000, 0.08);
  return {
    closes,
    volumes: closes.map((_, i) => 1000 + ((i * 37) % 200)),
    indexCloses: series(400, 50000, 0.04),
    isIndex: false,
    hasVolume: true,
    currencyLabel: "ARS",
    ...over,
  };
}

test("siete tarjetas en orden y limitaciones obligatorias", () => {
  const r = buildInsights(input());
  assert.deepEqual(
    r.cards.map((c) => c.id),
    ORDER,
  );
  for (const c of r.cards) {
    assert.ok(c.title.length > 0 && c.text.length > 0);
    assert.notEqual(c.value, "—", `${c.id} debería tener valor con 400 ruedas`);
    assert.ok(["up", "down", "neutral"].includes(c.tone));
  }
  const lim = r.limitations.join(" ");
  assert.match(lim, /sintétic/i);
  assert.match(lim, /DEMO/);
  assert.match(lim, /descriptiva/i);
  assert.match(lim, /no una recomendación/i);
  assert.match(lim, /en curso/i);
});

test("ninguna tarjeta recomienda operar", () => {
  const cases = [
    input(),
    input({ closes: series(400, 100, -0.2).map((v, i) => v * (1 - i * 0.001)) }),
    input({ isIndex: true, hasVolume: false }),
    input({ closes: [1, 2, 3], volumes: [1, 2, 3], indexCloses: [1, 2, 3] }),
  ];
  for (const inp of cases) {
    for (const c of buildInsights(inp).cards) {
      assert.doesNotMatch(`${c.title} ${c.value} ${c.text}`, FORBIDDEN, c.id);
    }
  }
});

test("el índice da 'No aplica' en beta y volumen", () => {
  const closes = series(400, 50000, 0.04);
  const r = buildInsights(
    input({ closes, indexCloses: closes, isIndex: true, hasVolume: false, currencyLabel: "puntos" }),
  );
  const betaCard = r.cards.find((c) => c.id === "beta");
  const volCard = r.cards.find((c) => c.id === "volumen");
  assert.equal(betaCard?.value, "—");
  assert.equal(betaCard.text, "No aplica: es el propio índice.");
  assert.equal(volCard?.value, "—");
  assert.equal(volCard.text, "No aplica: el índice no se negocia.");
  assert.match(r.cards.find((c) => c.id === "maximo52")?.text ?? "", /puntos/);
});

test("con pocos datos devuelve '—' sin lanzar", () => {
  for (const n of [0, 1, 5, 30]) {
    const closes = series(n, 100, 0.05);
    const r = buildInsights({
      closes,
      volumes: closes.map(() => 10),
      indexCloses: closes,
      isIndex: false,
      hasVolume: true,
      currencyLabel: "USD MEP",
    });
    assert.equal(r.cards.length, 7);
    for (const id of ["tendencia", "cruce", "maximo52", "retorno1a", "beta"]) {
      const c = r.cards.find((x) => x.id === id);
      assert.equal(c?.value, "—", `${id} con ${String(n)} ruedas`);
      assert.equal(c.tone, "neutral");
      assert.ok(c.text.length > 0);
    }
  }
});

test("tendencia, retorno y máximo en la moneda del instrumento", () => {
  // 260 ruedas planas en 100 y luego sube a 110: sobre ambas medias, en el máximo.
  const closes = [...Array.from({ length: 300 }, () => 100), 110];
  const r = buildInsights(input({ closes, volumes: closes.map(() => 5), currencyLabel: "USD CCL" }));
  const get = (id: string) => r.cards.find((c) => c.id === id);
  const trend = get("tendencia");
  assert.equal(trend?.tone, "up");
  assert.match(trend.text, /sobre su media de 50 ruedas y por encima de la de 200\./);
  assert.match(get("maximo52")?.text ?? "", /máximo de cierre de 52 semanas \(110,00 USD CCL\)/);
  assert.equal(get("retorno1a")?.value, "+10,0 %");
  assert.equal(get("retorno1a")?.tone, "up");
  assert.match(get("retorno1a")?.text ?? "", /100,00 USD CCL a 110,00 USD CCL/);
  assert.equal(get("volumen")?.value, "1,0×");
});

test("cruce bajista reciente y texto de distancia al máximo", () => {
  // Sube 200 ruedas y luego cae 30: la media de 20 cruza por debajo de la de 50.
  const closes = [
    ...Array.from({ length: 200 }, (_, i) => 100 + i),
    ...Array.from({ length: 30 }, (_, i) => 299 - i * 4),
  ];
  const r = buildInsights(input({ closes, volumes: closes.map(() => 1), indexCloses: closes }));
  const cross = r.cards.find((c) => c.id === "cruce");
  assert.equal(cross?.tone, "down");
  assert.match(cross.text, /^La media de 20 cruzó por debajo de la de 50 hace \d+ ruedas?\.$/);
});

test("formatSignedPct usa signo explícito y coma decimal", () => {
  assert.equal(formatSignedPct(7.06), "+7,1 %");
  assert.equal(formatSignedPct(-20.64), "−20,6 %");
  assert.equal(formatSignedPct(0.01), "0,0 %");
  assert.equal(formatSignedPct(1234.5), "+1.234,5 %");
});

test("priceDecimals: los precios de las tarjetas usan los decimales pedidos; sin el campo, 2 (TAREA-08)", () => {
  // 253 cierres que suben de 0,1016 a 0,1236: con 2 decimales se leerían "0,10" y "0,12".
  const closes = Array.from({ length: 253 }, (_, i) => 0.1016 + (0.022 * i) / 252);
  const base: InsightInput = {
    closes,
    volumes: closes.map(() => 100),
    indexCloses: closes,
    isIndex: false,
    hasVolume: true,
    currencyLabel: "USD CCL",
  };
  const text = (input: InsightInput, id: string) => buildInsights(input).cards.find((c) => c.id === id)?.text ?? "";
  assert.equal(
    text({ ...base, priceDecimals: 4 }, "retorno1a"),
    "En 252 ruedas pasó de 0,1016 USD CCL a 0,1236 USD CCL.",
  );
  assert.match(text({ ...base, priceDecimals: 4 }, "maximo52"), /\(0,1236 USD CCL\)/);
  assert.equal(text(base, "retorno1a"), "En 252 ruedas pasó de 0,10 USD CCL a 0,12 USD CCL.");
});
