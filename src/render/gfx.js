// Low-level pixel + colour helpers shared by the scene renderer (renderer.js)
// and the sky renderer (sky.js).
//
// PURE: no DOM, no Canvas, no chrome.* — just numbers and `#rrggbb` strings.
// Kept in one place so the two render modules don't each carry their own copy.

export const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (t) => {
  t = clamp01(t);
  return t * t * (3 - 2 * t);
};

export function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function mixColor(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  const out = ca.map((v, i) => Math.round(lerp(v, cb[i], t)).toString(16).padStart(2, '0'));
  return `#${out.join('')}`;
}

export function withAlpha(hex, a) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
