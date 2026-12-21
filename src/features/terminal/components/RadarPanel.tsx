import { ScrollRegion } from "./ScrollRegion";
import type { RadarModel, SignalDetailModel } from "../types";

/** Detalle de una señal: todos los campos del criterio B6 de Etapa 1 y el rótulo fijo. */
function SignalDetail({ detail, disclaimer }: { detail: SignalDetailModel; disclaimer: string }) {
  return (
    <section aria-labelledby="senal-titulo" data-senal-detalle={detail.signalId} className="signal-detail">
      <h3 id="senal-titulo" tabIndex={-1}>
        {detail.symbol} · {detail.ruleLabel} ({detail.directionLabel})
      </h3>
      <p className="signal-disclaimer" data-rotulo="senal">
        {disclaimer}
      </p>
      <dl className="signal-fields">
        <div>
          <dt>Instrumento</dt>
          <dd>
            {detail.symbol} · {detail.name}
          </dd>
        </div>
        <div>
          <dt>Estado</dt>
          <dd data-campo="estado">
            {detail.statusLabel}
            {detail.invalidationLabel === null ? null : <> · {detail.invalidationLabel}</>}
          </dd>
        </div>
        <div>
          <dt>Regla y versión</dt>
          <dd data-campo="regla">
            {detail.rule.ruleId} v{detail.rule.ruleVersion}
          </dd>
        </div>
        <div>
          <dt>Parámetros</dt>
          <dd data-campo="parametros">
            {detail.parameters.map((p) => `${p.name} = ${String(p.value)}`).join(" · ")} · hash{" "}
            {detail.rule.parameterHash}
          </dd>
        </div>
        <div>
          <dt>Frecuencia y precio de referencia</dt>
          <dd>
            {detail.rule.frequency} · {detail.rule.referencePrice} · mínimo {detail.rule.minBars} barras
          </dd>
        </div>
        <div>
          <dt>Universo</dt>
          <dd>{detail.rule.universe}</dd>
        </div>
        <div>
          <dt>Detección</dt>
          <dd data-campo="deteccion">
            {detail.detectedUtcLabel} · {detail.detectedLocalLabel}
          </dd>
        </div>
        <div>
          <dt>Vencimiento</dt>
          <dd data-campo="vencimiento">
            {detail.validUntilUtcLabel} · {detail.validUntilLocalLabel}
          </dd>
        </div>
        <div>
          <dt>Evaluada</dt>
          <dd>
            {detail.evaluatedUtcLabel} · {detail.evaluatedLocalLabel}
          </dd>
        </div>
        <div>
          <dt>Invalidación</dt>
          <dd>{detail.rule.invalidation}</dd>
        </div>
        <div>
          <dt>Condiciones</dt>
          <dd data-campo="condiciones">{detail.conditions.join(" ")}</dd>
        </div>
        <div>
          <dt>Explicación</dt>
          <dd>{detail.explanation}</dd>
        </div>
        <div>
          <dt>Procedencia</dt>
          <dd>{detail.provenanceLabel}</dd>
        </div>
        <div>
          <dt>Identificador</dt>
          <dd>
            {detail.signalId} <span className="muted">({detail.composition})</span>
          </dd>
        </div>
      </dl>
      <h4>Limitaciones</h4>
      <ul data-campo="limitaciones">
        {detail.limitations.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <details className="chart-data">
        <summary>Barras usadas ({detail.inputBars.length})</summary>
        <ScrollRegion label="Barras usadas por la señal">
          <table data-table="barras-senal" className="table">
            <caption>Barras diarias completas que usó la condición, de la más vieja a la de detección</caption>
            <thead>
              <tr>
                <th scope="col">Rueda</th>
                <th scope="col">barId</th>
              </tr>
            </thead>
            <tbody>
              {detail.inputBars.map((b) => (
                <tr key={b.barId}>
                  <th scope="row">{b.dateLabel}</th>
                  <td>{b.barId}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </details>
      <p>
        <a href={detail.closeHref} data-cerrar-senal>
          Cerrar detalle
        </a>
      </p>
    </section>
  );
}

/**
 * Radar de señales (B6, TAREA-12): informativo, sobre datos sintéticos. Orden cronológico y estados en color
 * neutro, sin ranking ni llamadas a operar. Los motivos de no evaluación se ven aunque no haya señales.
 */
export function RadarPanel({ radar }: { radar: RadarModel }) {
  return (
    <section aria-labelledby="radar-titulo" data-panel="radar" className="panel">
      <div className="panel-heading">
        <h2 id="radar-titulo" tabIndex={-1}>
          Radar de señales (DEMO)
        </h2>
        <p className="panel-note">{radar.windowLabel}</p>
      </div>
      <p className="chart-note">{radar.note}</p>
      <p className="chart-note">{radar.statusHelp}</p>

      {radar.detail === null ? null : <SignalDetail detail={radar.detail} disclaimer={radar.disclaimer} />}

      {radar.rows.length === 0 ? (
        <p data-radar-vacio className="side-empty">
          {radar.emptyLabel}
        </p>
      ) : (
        <ScrollRegion className="table-scroll radar-scroll" label="Señales del radar">
          <table data-table="radar" className="table">
            <caption>Señales descriptivas de las últimas ruedas completas, de la más reciente a la más vieja</caption>
            <thead>
              <tr>
                <th scope="col">Rueda</th>
                <th scope="col">Instrumento</th>
                <th scope="col">Regla</th>
                <th scope="col">Sentido</th>
                <th scope="col">Estado</th>
                <th scope="col">Detalle</th>
              </tr>
            </thead>
            <tbody>
              {radar.rows.map((r) => (
                <tr key={r.signalId} data-senal={r.signalId}>
                  <th scope="row">{r.detectedLabel}</th>
                  <td>{r.symbol}</td>
                  <td>{r.ruleLabel}</td>
                  <td>{r.directionLabel}</td>
                  <td>
                    <span className="signal-status">{r.statusLabel}</span>
                  </td>
                  <td>
                    <a
                      href={r.href}
                      aria-current={radar.detail?.signalId === r.signalId ? "true" : undefined}
                      // El nombre accesible empieza con el texto visible (WCAG 2.5.3, axe: label-content-name-mismatch).
                      aria-label={`Ver detalle: ${r.ruleLabel} en ${r.symbol}, ${r.detectedLabel}`}
                    >
                      Ver detalle
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}

      {radar.notEvaluated.length === 0 ? null : (
        <div data-radar-no-evaluadas>
          <h3>Reglas no evaluadas</h3>
          <ul>
            {radar.notEvaluated.map((n) => (
              <li key={`${n.symbol}|${n.ruleLabel}|${n.reason}`}>
                {n.symbol} · {n.ruleLabel}: {n.reason} (barras requeridas {n.required}, disponibles {n.availableLabel};
                ruedas {n.dates.join(", ")}).
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
