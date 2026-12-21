import { DEMO_NOTICE } from "../labels";
import type { TerminalModel } from "../types";
import { AdrPanel } from "./AdrPanel";
import { ChartPanel } from "./ChartPanel";
import { Comparator } from "./Comparator";
import { CountryRisk } from "./CountryRisk";
import { FxPanel } from "./FxPanel";
import { Heatmap } from "./Heatmap";
import { Insights } from "./Insights";
import { Provenance } from "./Provenance";
import { Sectors } from "./Sectors";
import { SidePanel } from "./SidePanel";
import { FocusFromHash } from "./FocusFromHash";
import { RadarPanel } from "./RadarPanel";
import { Ticker } from "./Ticker";
import { FondoVidrio } from "./FondoVidrio";
import { VidrioInteractivo } from "./VidrioInteractivo";

/** Pantalla completa de la terminal DEMO. Server Component: solo el gráfico, el teclado del panel y los efectos del vidrio son de cliente. */
export function Terminal({ model }: { model: TerminalModel }) {
  const { provenance } = model;
  return (
    <>
      <FondoVidrio />
      <VidrioInteractivo />
      <a className="skip-link" href="#contenido">
        Saltar al contenido
      </a>
      <header className="topbar">
        <div className="brand">
          <span className="brand-marks" aria-hidden="true">
            <span className="brand-mark" />
            <span className="brand-mark" />
          </span>
          <span className="brand-text">
            <span className="brand-name">
              BYMA <span>Intelligence</span>
            </span>
            <span className="brand-sub">Prototipo JMG Studio</span>
          </span>
        </div>
        <p className="demo-tag">
          <span className="demo-dot" aria-hidden="true" />
          {DEMO_NOTICE}
        </p>
        <p className="topbar-asof">
          Datos al{" "}
          <time dateTime={provenance.asOfUtc}>
            <strong>{provenance.asOfLocalLabel}</strong>
          </time>
          <span className="topbar-session" data-rueda={model.session.open ? "abierta" : "cerrada"}>
            {model.session.label}
          </span>
        </p>
      </header>

      <main id="contenido" className="terminal">
        <h1 className="page-title">
          Terminal <span className="peso-fino">DEMO</span>
        </h1>

        {/* Dato viejo, parcial o con error (D-4): en DEMO no pasa, pero la pantalla no lo muestra como si estuviera al día. */}
        {model.quality.ok ? null : (
          <div role="status" data-calidad className="notices">
            <ul>
              {model.quality.notices.map((notice) => (
                <li key={notice}>{notice}</li>
              ))}
            </ul>
          </div>
        )}

        {model.notices.length > 0 ? (
          <div role="status" data-notices className="notices">
            <ul>
              {model.notices.map((notice) => (
                <li key={notice}>{notice}</li>
              ))}
            </ul>
            <a href="/">Quitar parámetros</a>
          </div>
        ) : null}

        <Ticker rows={model.rows} references={model.references} params={model.params} />

        <div className="row-main">
          <SidePanel rows={model.panelRows} params={model.params} search={model.search} breadth={model.breadth} />
          <ChartPanel chart={model.chart} selected={model.selected} params={model.params} />
        </div>

        <div className="row-panels">
          <Insights insights={model.insights} />
          <Heatmap heatmap={model.heatmap} params={model.params} />
          <Comparator comparator={model.comparator} params={model.params} />
        </div>

        <RadarPanel radar={model.radar} />

        <div className="row-referencias">
          <FxPanel fx={model.fx} />
          <CountryRisk countryRisk={model.countryRisk} />
          <Sectors sectors={model.sectors} />
        </div>

        <AdrPanel adrs={model.adrs} />

        <Provenance provenance={provenance} quality={model.quality} />
        <FocusFromHash />
      </main>

      <footer className="site-footer">
        <p>
          Propuesta conceptual independiente de JMG Studio. Sin afiliación, aprobación ni patrocinio de BYMA. Los
          precios no son reales.
        </p>
      </footer>
    </>
  );
}
