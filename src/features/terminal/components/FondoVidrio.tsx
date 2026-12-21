/** Palabras de las tres columnas del fondo (TAREA-16). */
const WORDS = ["MERCADO", "DATOS", "FUTURO"] as const;

/** Frecuencia inicial del ruido de las cáusticas; VidrioInteractivo la hace oscilar mientras hay un panel activo. */
export const NOISE_BASE = [0.011, 0.024] as const;
export const NOISE_ID = "vidrio-agua-ruido";

/**
 * Fondo decorativo de la terminal: degradé, tres columnas de vidrio con una palabra vertical cada una y el filtro
 * SVG de las cáusticas. Todo con aria-hidden: no lleva información. Server Component.
 */
export function FondoVidrio() {
  return (
    <div className="fondo" aria-hidden="true">
      {WORDS.map((word) => (
        <div key={word} className="fondo-columna">
          <span className="fondo-palabra">{word}</span>
        </div>
      ))}
      <svg className="fondo-filtros" width="0" height="0" focusable="false">
        {/* Solo lo usa la capa ::before de los paneles: el ruido desplaza el brillo y los anillos, no el texto. */}
        <filter id="vidrio-agua">
          <feTurbulence
            id={NOISE_ID}
            type="fractalNoise"
            baseFrequency={NOISE_BASE.join(" ")}
            numOctaves={2}
            seed={7}
            result="ruido"
          />
          <feDisplacementMap in="SourceGraphic" in2="ruido" scale={34} xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </svg>
    </div>
  );
}
