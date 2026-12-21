/**
 * Reglas de teclado del buscador global (B4, TAREA-11). Puro: lo usa `SearchShortcuts` y se prueba sin navegador.
 */

/** Lo que importa de un evento de teclado. */
export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  isComposing: boolean;
  defaultPrevented: boolean;
}

/**
 * Atajo global: true si la tecla debe llevar el foco al buscador.
 * - Ctrl+K o Cmd+K, exactamente: Ctrl o Meta (uno solo), sin Alt ni Shift.
 * - La tecla que escribe «/», sin Ctrl, Alt ni Meta, con el atajo activado y fuera de un editable. Shift se admite:
 *   en un teclado en español «/» es Shift+7 (decisión de Juan, TAREA-14).
 * Nunca con un evento ya atendido ni durante la composición IME.
 */
export function isSearchShortcut(event: KeyLike, slashEnabled: boolean, inEditable: boolean): boolean {
  if (event.defaultPrevented || event.isComposing) return false;
  if (event.key.toLowerCase() === "k") {
    return event.ctrlKey !== event.metaKey && !event.altKey && !event.shiftKey;
  }
  const noCommandKeys = !event.ctrlKey && !event.metaKey && !event.altKey;
  return event.key === "/" && noCommandKeys && slashEnabled && !inEditable;
}

/** Acción de una tecla en el campo: ir al primer resultado, volver al invocador o nada. */
export type FieldKeyAction = "first-result" | "back" | null;

/** ↓ va al primer resultado solo si hay resultados; Escape vuelve. Sin modificadores, ni atendidas, ni IME. */
export function fieldKeyAction(event: KeyLike, hasResults: boolean): FieldKeyAction {
  if (event.defaultPrevented || event.isComposing) return null;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return null;
  if (event.key === "ArrowDown") return hasResults ? "first-result" : null;
  if (event.key === "Escape") return "back";
  return null;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const SLASH_STORAGE_KEY = "terminal.atajoBarra";

/**
 * Preferencia del atajo «/» (WCAG 2.1.4). La memoria manda sobre el almacenamiento: si este falta o rechaza la
 * escritura, el cambio vale igual hasta recargar.
 */
export function createSlashPreference(storage: () => StorageLike | null): {
  read(): boolean;
  write(enabled: boolean): void;
} {
  let memory: boolean | null = null;
  return {
    read() {
      if (memory !== null) return memory;
      try {
        return storage()?.getItem(SLASH_STORAGE_KEY) !== "0";
      } catch {
        return true;
      }
    },
    write(enabled) {
      memory = enabled;
      try {
        storage()?.setItem(SLASH_STORAGE_KEY, enabled ? "1" : "0");
      } catch {
        // Queda la preferencia en memoria.
      }
    },
  };
}
