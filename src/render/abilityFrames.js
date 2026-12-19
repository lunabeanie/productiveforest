// Ability FX frames — pixel art for custom ability animations and projectiles.
//
// Separate from sprites.js (which holds creature/plant frames) so ability art
// has its own home as the skill system grows. It starts almost empty: the
// current starter skills use the renderer's built-in default placeholders
// (a melee hop, a procedural acorn projectile), so nothing is authored here yet.
//
// When a skill wants custom art, give it an `animationKey` / `projectileKey`
// (see skills.js) and add a matching entry here. Each entry is the same
// text-grid format as sprites.js: an array of equal-width rows whose characters
// are PALETTE keys (or '.' for transparent). The renderer looks them up via the
// helpers below and falls back to its default placeholder when there's no entry.

// animationKey -> array of frames (each frame is an array of equal-width rows).
export const ABILITY_FRAMES = {};

// projectileKey -> array of frames. 'acorn' is intentionally absent: it maps to
// the renderer's procedural default acorn until real frames are drawn.
export const PROJECTILE_FRAMES = {
  "music-note": [[
    ".0..",
    ".0..",
    ".000",
    "00..",
    "00..",
  ]],
  joy: [[
    ".4.",
    "454",
    ".4.",
  ]],
  "joy-guard": [[
    ".5.",
    "565",
    ".5.",
  ]],
};

// impactKey -> array of frames. On-target "hit spark" art: a short glyph the
// renderer pops over the target at the contact moment (melee thunk, punch star,
// slash). Driven by a skill's `animationKey` (see skills.js); the renderer
// scales + fades whatever frame 0 it finds here. Distinct from PROJECTILE_FRAMES
// (which travels) and ABILITY_FRAMES (reserved for attacker-side pose frames).
// A small SHARED library, mapped to skills by kind of hit (a skill's
// `animationKey` picks one). Expand it by adding a new entry and pointing a
// skill at it. Each value is an array of frames; each frame is equal-width rows
// of PALETTE keys (or '.' for transparent) — same format as sprites.js.
export const IMPACT_FRAMES = {
  // Blunt "pow" starburst — cream-hot core, gold body, spark tips. (Kick, etc.)
  "impact-blunt": [[
    "....4....",
    "4...o...4",
    ".4.owo.4.",
    "..owwwo..",
    "4oowwwoo4",
    "..owwwo..",
    ".4.owo.4.",
    "4...o...4",
    "....4....",
  ]],
  // Diagonal slash streak — a cutting gash. (Gore, Swindle, Swift Wing.)
  "impact-slash": [[
    ".......4.",
    "......4o.",
    ".....4o..",
    "....4w...",
    "...4ww...",
    "..4w4....",
    ".4w4.....",
    ".o4......",
    ".4.......",
  ]],
  // Sharp diamond spike — a pointed poke. (Silly Sting, Big Poke, feathers.)
  "impact-jab": [[
    "...4...",
    "..4o4..",
    ".4owo4.",
    "4owWwo4",
    ".4owo4.",
    "..4o4..",
    "...4...",
  ]],
  // Gloopy splat with droplets — a wet smack. (Blep.)
  "impact-splat": [[
    ".w...w.",
    ".ww.4..",
    "4wwww4.",
    ".wwwww.",
    ".4wwww4",
    "..ww.w.",
    ".4...4.",
  ]],
  // Scattered sparkles — a magical burst. (Fairy Dust, Sonatina, Aura.)
  "impact-magic": [[
    "..4..6.",
    "5..4...",
    "...5..4",
    ".6..5..",
    "4..6...",
    "..5..4.",
    ".4...6.",
  ]],
};

export function abilityFramesFor(key) {
  return key && ABILITY_FRAMES[key] ? ABILITY_FRAMES[key] : null;
}

export function projectileFramesFor(key) {
  return key && PROJECTILE_FRAMES[key] ? PROJECTILE_FRAMES[key] : null;
}

export function impactFramesFor(key) {
  return key && IMPACT_FRAMES[key] ? IMPACT_FRAMES[key] : null;
}
