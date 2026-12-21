"use client";

import { useEffect, useRef, useState } from "react";

/** Velocidad de la cinta, en píxeles por segundo: la duración del bucle sale del ancho de los ítems. */
const SPEED = 45;

/**
 * Ancho máximo, en em, en el que la cinta no se mueve: 320 px con el texto normal, o el 400 % de zoom en una pantalla
 * de 1280 px. Ahí queda quieta y en varias líneas, como con movimiento reducido (WCAG 1.4.10, TAREA-19).
 */
const STILL_MAX_WIDTH = "(max-width: 20em)";

/**
 * Movimiento de la cinta de cotizaciones (TAREA-17): la activa después de la hidratación, ajusta la duración al ancho
 * de los ítems y ofrece el botón para pausarla (WCAG 2.2.2). Sin JavaScript, con prefers-reduced-motion o a 320 px o
 * menos, la cinta queda quieta, con su scroll horizontal o en varias líneas. Solo asigna atributos data-* y la
 * variable --cinta-duracion: nada de estilos en línea en el HTML.
 */
export function CintaAutomatica() {
  const button = useRef<HTMLButtonElement>(null);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    const tape = button.current?.closest<HTMLElement>(".ticker");
    const items = tape?.querySelector<HTMLElement>(".ticker-track > ul");
    if (!tape || !items) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const narrow = window.matchMedia(STILL_MAX_WIDTH);
    const measure = () => {
      tape.style.setProperty("--cinta-duracion", `${(items.offsetWidth / SPEED).toFixed(1)}s`);
    };
    const sync = () => {
      if (reduce.matches || narrow.matches) tape.removeAttribute("data-cinta");
      else tape.setAttribute("data-cinta", "activa");
    };
    // Con el foco del teclado en un enlace, la cinta se detiene y el navegador la desplaza para mostrarlo. Cuando el
    // foco deja los enlaces (hacia afuera o de vuelta al botón), vuelve al comienzo para que el bucle no muestre un hueco.
    const onFocusOut = (event: FocusEvent) => {
      const next = event.relatedTarget;
      const toLink = next instanceof Element && tape.contains(next) && next.closest(".ticker-track") !== null;
      if (tape.hasAttribute("data-cinta") && !toLink) tape.scrollLeft = 0;
    };
    const resize = new ResizeObserver(measure);
    resize.observe(items);
    sync();
    reduce.addEventListener("change", sync);
    narrow.addEventListener("change", sync);
    tape.addEventListener("focusout", onFocusOut);
    return () => {
      resize.disconnect();
      reduce.removeEventListener("change", sync);
      narrow.removeEventListener("change", sync);
      tape.removeEventListener("focusout", onFocusOut);
      tape.removeAttribute("data-cinta");
      tape.style.removeProperty("--cinta-duracion");
    };
  }, []);

  useEffect(() => {
    const tape = button.current?.closest<HTMLElement>(".ticker");
    if (!tape) return;
    if (paused) tape.setAttribute("data-pausa", "si");
    else tape.removeAttribute("data-pausa");
  }, [paused]);

  return (
    <button
      ref={button}
      type="button"
      className="ticker-pausa"
      aria-pressed={paused}
      onClick={() => {
        // Pausada, la cinta se puede desplazar para leer lo que quedó fuera; al reanudarla vuelve al comienzo, para que
        // el bucle no muestre un hueco.
        const tape = button.current?.closest<HTMLElement>(".ticker");
        if (paused && tape) tape.scrollLeft = 0;
        setPaused((value) => !value);
      }}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
        {paused ? <path d="M4 2.5 13.5 8 4 13.5Z" /> : <path d="M3.5 2.5h3v11h-3Zm6 0h3v11h-3Z" />}
      </svg>
      <span className="visually-hidden">Pausar la cinta</span>
    </button>
  );
}
