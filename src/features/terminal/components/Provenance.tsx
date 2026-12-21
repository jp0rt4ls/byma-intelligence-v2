import type { DataQualityModel, ProvenanceModel } from "../types";

/** Procedencia de los datos que se muestran: siempre DEMO y sintéticos. */
export function Provenance({ provenance, quality }: { provenance: ProvenanceModel; quality: DataQualityModel }) {
  return (
    <section aria-labelledby="procedencia-titulo" data-panel="procedencia" className="panel provenance">
      <h2 id="procedencia-titulo" className="panel-title">
        Procedencia de los datos
      </h2>
      <dl>
        <div>
          <dt>Modo</dt>
          <dd>{provenance.mode} · datos sintéticos</dd>
        </div>
        <div>
          <dt>Dataset</dt>
          <dd>{provenance.datasetVersion}</dd>
        </div>
        <div>
          <dt>Datos al</dt>
          <dd>
            <time dateTime={provenance.asOfUtc}>{provenance.asOfLocalLabel}</time> · {provenance.asOfUtcLabel}
          </dd>
        </div>
        <div>
          <dt>Calidad</dt>
          <dd data-calidad-estado={quality.ok ? "ok" : "degradada"}>{quality.label}</dd>
        </div>
        <div>
          <dt>Proveedor</dt>
          <dd>{provenance.provider}</dd>
        </div>
        <div>
          <dt>Demora</dt>
          <dd>{provenance.delayLabel}</dd>
        </div>
        <div>
          <dt>Mercado</dt>
          <dd>{provenance.marketLabel}</dd>
        </div>
        <div>
          <dt>Referencias</dt>
          <dd>{provenance.referenceLabel}</dd>
        </div>
        <div>
          <dt>Funciones DEMO</dt>
          <dd data-rotulo="funcion-demo">{provenance.demoFunctionsLabel}</dd>
        </div>
      </dl>
    </section>
  );
}
