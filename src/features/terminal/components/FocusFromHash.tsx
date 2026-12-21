"use client";

import { useEffect } from "react";

/** Títulos que reciben el foco al cargar si la URL termina en su ancla (tienen `tabIndex={-1}`). */
const TARGETS = new Set(["grafico-titulo", "senal-titulo", "radar-titulo"]);

/**
 * Al cargar, lleva el foco al título del ancla: la ficha abierta por el buscador (TAREA-11) y el detalle o la
 * lista del radar (TAREA-12). Sin JavaScript, el navegador igual se desplaza hasta el ancla.
 */
export function FocusFromHash() {
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (TARGETS.has(id)) document.getElementById(id)?.focus();
  }, []);
  return null;
}
