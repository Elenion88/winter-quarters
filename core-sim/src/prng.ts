/**
 * Mulberry32: a tiny deterministic PRNG.
 * Weather is the only seeded randomness in core-sim. Combat never uses this.
 */
export type Mulberry32 = () => number;

export function createMulberry32(seed: number): Mulberry32 {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a 32-bit hash for map ids and PRNG stream labels. */
export function hashString(input: string): number {
  let hash = 2166136261 >>> 0;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash >>> 0;
}

/** Mix integer seed lanes into one Mulberry32 seed. Order matters. */
export function mixSeeds(...parts: readonly number[]): number {
  let hash = 0x9e3779b9 >>> 0;
  for (const part of parts) {
    hash ^= part >>> 0;
    hash = Math.imul(hash, 0x85ebca6b) >>> 0;
    hash = (hash ^ (hash >>> 13)) >>> 0;
  }
  return hash >>> 0;
}

/** Uniform integer in [0, maxExclusive). */
export function nextInt(rng: Mulberry32, maxExclusive: number): number {
  if (maxExclusive <= 0) {
    throw new Error("nextInt requires a positive maxExclusive");
  }
  return Math.floor(rng() * maxExclusive);
}

/** Uniform integer in [min, max] inclusive. */
export function nextIntInclusive(rng: Mulberry32, min: number, max: number): number {
  if (max < min) {
    throw new Error("nextIntInclusive requires max >= min");
  }
  return min + nextInt(rng, max - min + 1);
}

/** Pick one element. The caller must pass a non-empty list. */
export function pickOne<T>(rng: Mulberry32, items: readonly T[]): T {
  if (items.length === 0) {
    throw new Error("pickOne requires at least one item");
  }
  return items[nextInt(rng, items.length)] as T;
}
