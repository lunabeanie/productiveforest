// Sky lighting + weather MODEL.
//
// PURE: no DOM, no Canvas, no chrome.*, no Date — deterministic functions of a
// millisecond clock, unit-tested in test/atmosphere.test.js (the same Layer-1
// discipline as src/core/* and src/astronomy/astronomy.js). The canvas that
// paints these values lives in src/render/sky.js; this module only answers
// "what is the sky doing at time `now`" so the answer can be tested in plain
// Node and reused without a renderer.

import { hashInt } from '../core/rng.js';

const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
const lerp = (a, b, t) => a + (b - a) * t;
const smoothstep = (t) => {
  t = clamp01(t);
  return t * t * (3 - 2 * t);
};

// Day/night loop length, and the ease time when sky exploration hands control
// back to the automatic rotation.
export const DAY_NIGHT_CYCLE_MS = 10 * 60 * 1000;
export const SKY_RESUME_MS = 1800;

// The lighting state at `now`: how much day vs night, plus the two warm twilight
// bands. `phase` is the position in the loop (0 = sunrise, 0.25 = noon, 0.5 =
// sunset, 0.75 = midnight).
export function atmosphereAt(now = 0) {
  const phase = ((now % DAY_NIGHT_CYCLE_MS) + DAY_NIGHT_CYCLE_MS) % DAY_NIGHT_CYCLE_MS / DAY_NIGHT_CYCLE_MS;
  const sun = Math.max(0, Math.sin(phase * Math.PI * 2));
  const moon = Math.max(0, -Math.sin(phase * Math.PI * 2));
  const day = smoothstep(sun);
  const night = smoothstep(moon);
  // Warm twilight, centered exactly on the horizon crossings: sunrise at
  // phase 0, sunset at phase 0.5. Kept as two separate bumps so the sky can
  // paint dawn (pink + gold) differently from dusk (purple + magenta + orange),
  // and so midday and midnight stay clean. The old cos^6 term leaked warmth
  // into noon, which is part of why the daytime sky read as flat.
  const horizonBump = (center) => {
    const d = Math.abs(((phase - center + 1.5) % 1) - 0.5); // circular distance to the crossing
    return Math.exp(-(d * d) / (2 * 0.045 * 0.045));
  };
  const dawn = horizonBump(0);
  const dusk = horizonBump(0.5);
  const twilight = Math.max(dawn, dusk);
  return { phase, day, night, twilight, dawn, dusk };
}

// Slowly drifting "weather": a smooth cloud-cover value in [0, 1] that is
// independent of the day/night clock, so the sky moves through clear spells,
// moderate days, and heavy overcast on its own schedule. Two octaves of seeded
// value-noise (a long swell + a shorter wobble) avoid a regular pulse; the
// final S-curve adds contrast so it spends real time fully clear and fully
// socked-in rather than hovering around the middle. More cover = more clouds
// drawn, including the rare big sweeping banks (see drawClouds in sky.js).
export function cloudCoverAt(now = 0) {
  const octave = (period, seed) => {
    const x = now / period;
    const i = Math.floor(x);
    const f = x - i;
    return lerp(hashInt(i + seed), hashInt(i + 1 + seed), smoothstep(f));
  };
  const swell = octave(132000, 1300); // ~2.2 min long-period swell
  const wobble = octave(47000, 5200); // ~0.8 min wobble
  const raw = clamp01((0.62 * swell + 0.38 * wobble - 0.16) / 0.66);
  return smoothstep(raw);
}

// Position in the day/night loop, [0, 1). The celestial sphere keeps this as its
// own clock (separate from the lighting override) so dev day/night freezes don't
// stop the stars rotating.
export function skyPhaseAt(now = 0) {
  return ((now % DAY_NIGHT_CYCLE_MS) + DAY_NIGHT_CYCLE_MS) % DAY_NIGHT_CYCLE_MS / DAY_NIGHT_CYCLE_MS;
}

// Lerp between two phases the short way around the [0, 1) wrap, so easing the
// sky back to "now" after manual exploration never spins the long way.
export function lerpCircularPhase(from, to, t) {
  const delta = ((to - from + 1.5) % 1) - 0.5;
  return ((from + delta * clamp01(t)) % 1 + 1) % 1;
}
