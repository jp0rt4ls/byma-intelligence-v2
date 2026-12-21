import type { InsightsModel } from "../types";

/** Lectura descriptiva del instrumento seleccionado: tarjetas y limitaciones visibles. */
export function Insights({ insights }: { insights: InsightsModel }) {
  return (
    <section aria-labelledby="lectura-titulo" data-panel="lectura" className="panel panel-wide">
      <div className="panel-heading">
        <h2 id="lectura-titulo">Lectura descriptiva · {insights.symbol}</h2>
        <p className="panel-note">Describe el comportamiento de los datos sintéticos. No es una recomendación.</p>
      </div>
      <div className="insights-grid">
        {insights.cards.map((card) => (
          <article key={card.id} data-insight={card.id} className="insight">
            <div className="insight-head">
              <h3>{card.title}</h3>
              <span className={`insight-value ${card.tone}`}>{card.value}</span>
            </div>
            <p>{card.text}</p>
          </article>
        ))}
      </div>
      {insights.limitations.length > 0 ? (
        <ul data-limitations className="limitations" aria-label="Limitaciones de la lectura">
          {insights.limitations.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
