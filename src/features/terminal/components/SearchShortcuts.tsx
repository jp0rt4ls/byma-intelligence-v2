"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { createSlashPreference, fieldKeyAction, isSearchShortcut } from "../search-keys";

const CHANGE_EVENT = "terminal-atajo-barra";
const FIELD_ID = "buscar";

/** Preferencia del atajo «/», por usuario y navegador (WCAG 2.1.4: un atajo de un carácter se puede apagar). */
const slashPreference = createSlashPreference(() => window.localStorage);
const readSlashEnabled = () => slashPreference.read();

function writeSlashEnabled(enabled: boolean): void {
  slashPreference.write(enabled);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribeSlash(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

const subscribeNothing = () => () => undefined;

/** true si el foco está en algo donde «/» se escribe: un campo, una lista desplegable o un editable. */
function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || target.closest("input, textarea, select, [contenteditable]") !== null;
}

/**
 * Buscador global (B4, TAREA-11): Ctrl+K o Cmd+K y «/» llevan el foco al buscador; en el campo, ↓ va al primer
 * resultado y Escape vuelve a donde estaba el foco. Al cargar, el foco va al título del gráfico si se abrió una
 * ficha, o al campo si la búsqueda dejó varios resultados o ninguno. Las instrucciones de los atajos se muestran
 * recién con JavaScript; sin él quedan el formulario, Tab y Enter.
 */
export function SearchShortcuts() {
  const hydrated = useSyncExternalStore(
    subscribeNothing,
    () => true,
    () => false,
  );
  const slashEnabled = useSyncExternalStore(subscribeSlash, readSlashEnabled, () => true);
  const invoker = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const field = document.getElementById(FIELD_ID);
    if (!(field instanceof HTMLInputElement)) return undefined;

    const focusField = (event: KeyboardEvent) => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== field) invoker.current = active;
      event.preventDefault();
      field.focus();
      field.select();
    };

    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (isSearchShortcut(event, readSlashEnabled(), isEditable(event.target))) focusField(event);
    };

    const onFieldKeyDown = (event: KeyboardEvent) => {
      const hasResults = document.querySelector('[data-panel="instrumentos"] a[data-symbol]') !== null;
      const action = fieldKeyAction(event, hasResults);
      if (action === "first-result") {
        event.preventDefault();
        document.querySelector<HTMLAnchorElement>('[data-panel="instrumentos"] a[data-symbol]')?.focus();
      } else if (action === "back") {
        // Conserva la búsqueda (un campo de búsqueda la borraría con Escape) y la ficha.
        event.preventDefault();
        const back = invoker.current;
        invoker.current = null;
        if (back?.isConnected) back.focus();
      }
    };

    window.addEventListener("keydown", onWindowKeyDown);
    field.addEventListener("keydown", onFieldKeyDown);

    // Destino del foco después del GET con varios resultados o ninguno. El título de la ficha abierta lo
    // enfoca FocusFromHash.
    if (window.location.hash === "" && document.querySelector("[data-search-status]") !== null) field.focus();

    return () => {
      window.removeEventListener("keydown", onWindowKeyDown);
      field.removeEventListener("keydown", onFieldKeyDown);
    };
  }, []);

  if (!hydrated) return null;
  return (
    <div className="search-shortcuts" data-atajos>
      <p id="buscar-atajos" className="side-hint">
        Atajos: Ctrl+K{slashEnabled ? " o /" : ""} para buscar, ↓ para ir a los resultados, ↑/↓ para recorrerlos y
        Escape para volver.
      </p>
      <button
        type="button"
        className="shortcut-toggle"
        data-atajo-barra
        aria-pressed={slashEnabled}
        onClick={() => {
          writeSlashEnabled(!slashEnabled);
        }}
      >
        Atajo con /
      </button>
    </div>
  );
}
