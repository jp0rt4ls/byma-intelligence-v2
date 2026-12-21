/**
 * Generador pseudoaleatorio con semilla del proveedor DEMO.
 *
 * - `fnv1a32`: hash FNV-1a de 32 bits sobre los bytes UTF-8 de un texto. Da la subsemilla de cada flujo.
 * - `Rng`: mulberry32 (estado de 32 bits) más normales estándar por Box-Muller.
 *
 * Todo sale de la semilla: no se usa ninguna fuente de aleatoriedad del sistema.
 */

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const UTF8 = new TextEncoder();

export function fnv1a32(text: string): number {
  let hash = FNV_OFFSET_BASIS;
  for (const byte of UTF8.encode(text)) {
    hash ^= byte;
    hash = Math.imul(hash, FNV_PRIME);
  }
  return hash >>> 0;
}

export class Rng {
  private state: number;
  private spare: number | null = null;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  /** Uniforme en [0, 1). mulberry32. */
  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  /** Normal estándar por Box-Muller; usa los dos valores de cada par. */
  gaussian(): number {
    if (this.spare !== null) {
      const value = this.spare;
      this.spare = null;
      return value;
    }
    const u1 = 1 - this.next(); // (0, 1]: evita log(0)
    const u2 = this.next();
    const radius = Math.sqrt(-2 * Math.log(u1));
    const angle = 2 * Math.PI * u2;
    this.spare = radius * Math.sin(angle);
    return radius * Math.cos(angle);
  }
}

/** Generador de un flujo a partir del texto de su subsemilla. */
export function streamFor(text: string): Rng {
  return new Rng(fnv1a32(text));
}
