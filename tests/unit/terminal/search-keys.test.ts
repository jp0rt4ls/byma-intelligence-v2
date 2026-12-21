/**
 * Reglas de teclado del buscador global (TAREA-11, ronda 2): atajos, teclas del campo y preferencia de «/».
 * Cubre las observaciones de AUDITORIA-11: almacenamiento que rechaza la escritura, eventos ya atendidos y
 * «/» sin modificadores.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createSlashPreference,
  fieldKeyAction,
  isSearchShortcut,
  SLASH_STORAGE_KEY,
  type KeyLike,
  type StorageLike,
} from "../../../src/features/terminal/search-keys.ts";

const key = (k: string, extra: Partial<KeyLike> = {}): KeyLike => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  isComposing: false,
  defaultPrevented: false,
  ...extra,
});

test("Ctrl+K y Cmd+K, exactos", () => {
  assert.equal(isSearchShortcut(key("k", { ctrlKey: true }), true, false), true);
  assert.equal(isSearchShortcut(key("K", { metaKey: true }), true, false), true);
  // También desde un editable y con «/» desactivado.
  assert.equal(isSearchShortcut(key("k", { ctrlKey: true }), false, true), true);
  for (const extra of [
    {},
    { ctrlKey: true, metaKey: true },
    { ctrlKey: true, altKey: true },
    { ctrlKey: true, shiftKey: true },
    { ctrlKey: true, isComposing: true },
    { ctrlKey: true, defaultPrevented: true },
  ]) {
    assert.equal(isSearchShortcut(key("k", extra), true, false), false, JSON.stringify(extra));
  }
});

test("«/» sin Ctrl, Alt ni Meta (Shift sí, como en español), activado y fuera de un editable (TAREA-14)", () => {
  assert.equal(isSearchShortcut(key("/"), true, false), true);
  // En un teclado en español «/» es Shift+7: el evento trae key "/" y shiftKey.
  assert.equal(isSearchShortcut(key("/", { shiftKey: true }), true, false), true);
  assert.equal(isSearchShortcut(key("/"), false, false), false, "desactivado");
  assert.equal(isSearchShortcut(key("/", { shiftKey: true }), false, false), false, "desactivado, con Shift");
  assert.equal(isSearchShortcut(key("/"), true, true), false, "en un editable se escribe");
  for (const extra of [
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { isComposing: true },
    { defaultPrevented: true },
  ]) {
    assert.equal(isSearchShortcut(key("/", extra), true, false), false, JSON.stringify(extra));
  }
  // Shift+7 sin producir «/» (otro teclado) no es el atajo.
  assert.equal(isSearchShortcut(key("&", { shiftKey: true }), true, false), false);
  assert.equal(isSearchShortcut(key("a"), true, false), false);
});

test("campo: ↓ solo con resultados; Escape vuelve; nada con eventos atendidos, IME o modificadores", () => {
  assert.equal(fieldKeyAction(key("ArrowDown"), true), "first-result");
  assert.equal(fieldKeyAction(key("ArrowDown"), false), null);
  assert.equal(fieldKeyAction(key("Escape"), false), "back");
  assert.equal(fieldKeyAction(key("Enter"), true), null);
  for (const extra of [
    { defaultPrevented: true },
    { isComposing: true },
    { shiftKey: true },
    { ctrlKey: true },
    { altKey: true },
    { metaKey: true },
  ]) {
    assert.equal(fieldKeyAction(key("ArrowDown", extra), true), null, `↓ ${JSON.stringify(extra)}`);
    assert.equal(fieldKeyAction(key("Escape", extra), true), null, `Escape ${JSON.stringify(extra)}`);
  }
});

test("preferencia de «/»: se guarda y se lee del almacenamiento", () => {
  const data = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      data.set(k, v);
    },
  };
  const pref = createSlashPreference(() => storage);
  assert.equal(pref.read(), true);
  pref.write(false);
  assert.equal(pref.read(), false);
  assert.equal(data.get(SLASH_STORAGE_KEY), "0");
  // Otra instancia (una recarga) lee lo guardado.
  assert.equal(createSlashPreference(() => storage).read(), false);
});

test("preferencia de «/»: si el almacenamiento rechaza la escritura o no existe, vale en memoria", () => {
  const rejecting: StorageLike = {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
  };
  const pref = createSlashPreference(() => rejecting);
  pref.write(false);
  assert.equal(pref.read(), false, "el botón no surtió efecto");
  pref.write(true);
  assert.equal(pref.read(), true);
  const throwing = createSlashPreference(() => {
    throw new Error("SecurityError");
  });
  assert.equal(throwing.read(), true);
  throwing.write(false);
  assert.equal(throwing.read(), false);
  const none = createSlashPreference(() => null);
  none.write(false);
  assert.equal(none.read(), false);
});
