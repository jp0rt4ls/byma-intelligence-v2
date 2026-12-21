"use client";

import { useEffect, useRef, type ReactNode } from "react";

const KEYS = new Set(["ArrowDown", "ArrowUp", "Home", "End"]);

/**
 * Navegación con flechas en la lista del panel: ↑/↓ mueven el foco entre los enlaces,
 * Inicio/Fin van al primero y al último. Enter navega porque cada fila ya es un enlace.
 */
export function PanelKeyboard({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (root === null) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!KEYS.has(event.key) || event.altKey || event.ctrlKey || event.metaKey) return;
      const links = Array.from(root.querySelectorAll<HTMLAnchorElement>("a[data-symbol]"));
      const current = links.findIndex((link) => link === document.activeElement);
      if (current === -1) return;
      let next = current;
      if (event.key === "ArrowDown") next = Math.min(links.length - 1, current + 1);
      else if (event.key === "ArrowUp") next = Math.max(0, current - 1);
      else if (event.key === "Home") next = 0;
      else next = links.length - 1;
      event.preventDefault();
      links[next]?.focus();
    };
    root.addEventListener("keydown", onKeyDown);
    return () => {
      root.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  return (
    <div ref={ref} className="side-list">
      {children}
    </div>
  );
}
