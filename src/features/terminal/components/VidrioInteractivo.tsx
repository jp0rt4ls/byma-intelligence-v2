"use client";

import { useEffect } from "react";
import { tiltFor } from "../tilt";
import { NOISE_BASE, NOISE_ID } from "./FondoVidrio";

/** Inclinación máxima de un panel, en grados, también en las esquinas (TAREA-16). */
const MAX_TILT = 3;
/** Cuánto oscila la frecuencia del ruido de las cáusticas alrededor de NOISE_BASE. */
const NOISE_SWING = 0.0035;
/** Variables que el panel activo recibe y que se borran al salir. */
const PANEL_VARS = ["--luz-x", "--luz-y", "--inclina-x", "--inclina-y"] as const;

/**
 * Efectos de puntero del vidrio: parallax del fondo, brillo que sigue al cursor, inclinación, cáusticas y onda.
 * No dibuja nada ni usa estilos en línea en el HTML: solo asigna variables CSS y atributos data-* después de la
 * hidratación. Con prefers-reduced-motion no hace nada; la inclinación, solo con pointer: fine.
 */
export function VidrioInteractivo() {
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const fine = window.matchMedia("(pointer: fine)");
    let stop: (() => void) | null = null;
    const sync = () => {
      stop?.();
      stop = reduce.matches ? null : start(fine);
    };
    sync();
    reduce.addEventListener("change", sync);
    fine.addEventListener("change", sync);
    return () => {
      reduce.removeEventListener("change", sync);
      fine.removeEventListener("change", sync);
      stop?.();
    };
  }, []);

  return null;
}

function panelOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element ? target.closest<HTMLElement>(".panel") : null;
}

/** Engancha los efectos y devuelve la función que los quita y deja todo como estaba. */
function start(fine: MediaQueryList): () => void {
  const root = document.documentElement;
  const noise = document.getElementById(NOISE_ID);
  let active: HTMLElement | null = null;
  let last: PointerEvent | null = null;
  let frame = 0;
  let water = 0;

  const ripple = (panel: HTMLElement, x: number, y: number) => {
    panel.style.setProperty("--onda-x", `${x.toFixed(0)}px`);
    panel.style.setProperty("--onda-y", `${y.toFixed(0)}px`);
    panel.setAttribute("data-onda", panel.getAttribute("data-onda") === "a" ? "b" : "a");
  };

  const leave = (panel: HTMLElement) => {
    panel.removeAttribute("data-vidrio");
    for (const name of PANEL_VARS) panel.style.removeProperty(name);
  };

  // Las cáusticas se mueven solo mientras hay un panel activo.
  const flow = (t: number) => {
    const fx = NOISE_BASE[0] + Math.sin(t / 1700) * NOISE_SWING;
    const fy = NOISE_BASE[1] + Math.cos(t / 2300) * NOISE_SWING;
    noise?.setAttribute("baseFrequency", `${fx.toFixed(4)} ${fy.toFixed(4)}`);
    water = requestAnimationFrame(flow);
  };
  const setActive = (panel: HTMLElement | null) => {
    if (panel === active) return;
    if (active !== null) leave(active);
    active = panel;
    if (active !== null) active.setAttribute("data-vidrio", "activo");
    if (active !== null && water === 0) water = requestAnimationFrame(flow);
    if (active === null && water !== 0) {
      cancelAnimationFrame(water);
      water = 0;
    }
  };

  const update = () => {
    frame = 0;
    const event = last;
    if (event === null) return;
    root.style.setProperty("--fondo-x", ((event.clientX / window.innerWidth) * 2 - 1).toFixed(3));
    root.style.setProperty("--fondo-y", ((event.clientY / window.innerHeight) * 2 - 1).toFixed(3));

    const panel = panelOf(event.target);
    const entering = panel !== null && panel !== active;
    setActive(panel);
    if (panel === null) return;
    const rect = panel.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    panel.style.setProperty("--luz-x", `${x.toFixed(0)}px`);
    panel.style.setProperty("--luz-y", `${y.toFixed(0)}px`);
    if (entering) ripple(panel, x, y);

    // Sobre el gráfico no se inclina: el cursor de precios necesita el lienzo quieto.
    const tilt = fine.matches && event.target instanceof Element && event.target.closest(".chart-frame") === null;
    const nx = rect.width > 0 ? x / rect.width - 0.5 : 0;
    const ny = rect.height > 0 ? y / rect.height - 0.5 : 0;
    const angle = tilt ? tiltFor(nx, ny, MAX_TILT) : { x: 0, y: 0 };
    panel.style.setProperty("--inclina-x", `${String(angle.x)}deg`);
    panel.style.setProperty("--inclina-y", `${String(angle.y)}deg`);
  };

  const onMove = (event: PointerEvent) => {
    // Con el dedo no hay cursor que seguir.
    if (event.pointerType === "touch") return;
    last = event;
    if (frame === 0) frame = requestAnimationFrame(update);
  };
  const onDown = (event: PointerEvent) => {
    const panel = panelOf(event.target);
    if (panel === null) return;
    const rect = panel.getBoundingClientRect();
    ripple(panel, event.clientX - rect.left, event.clientY - rect.top);
  };
  // El cursor salió de la ventana.
  const onOut = (event: PointerEvent) => {
    if (event.relatedTarget === null) setActive(null);
  };

  document.addEventListener("pointermove", onMove, { passive: true });
  document.addEventListener("pointerdown", onDown, { passive: true });
  document.addEventListener("pointerout", onOut, { passive: true });
  return () => {
    document.removeEventListener("pointermove", onMove);
    document.removeEventListener("pointerdown", onDown);
    document.removeEventListener("pointerout", onOut);
    if (frame !== 0) cancelAnimationFrame(frame);
    setActive(null);
    noise?.setAttribute("baseFrequency", NOISE_BASE.join(" "));
    root.style.removeProperty("--fondo-x");
    root.style.removeProperty("--fondo-y");
  };
}
