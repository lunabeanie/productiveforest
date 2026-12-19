// Deterministic pseudo-random number generator.
//
// PURE: no DOM, no chrome.*. Keeping randomness seedable is what lets the
// forest model be unit-tested and reproduced exactly from saved state.

// mulberry32 — small, fast, good-enough PRNG. Returns a function that
// yields floats in [0, 1).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Combine two integers into a fresh 32-bit seed. Used to derive a stable
// sub-stream from (forest.seed, stepCount) so each growth step is
// independently reproducible.
export function mixSeed(a, b) {
  let h = (a >>> 0) ^ Math.imul(b >>> 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
}

// FNV-1a string hash → 32-bit int, for turning a human seed string into a
// numeric seed.
export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Hash a single integer to a stable float in [0, 1). Used by the renderer for
// deterministic-but-scattered placement (creature spawns, cloud slots, star
// dabs) where a full PRNG stream is overkill — one input int, one output value.
export function hashInt(n) {
  let s = (n ^ 0x9e3779b9) >>> 0;
  s = Math.imul(s ^ (s >>> 16), 0x45d9f3b);
  s = Math.imul(s ^ (s >>> 16), 0x45d9f3b);
  return ((s ^ (s >>> 16)) >>> 0) / 4294967296;
}
