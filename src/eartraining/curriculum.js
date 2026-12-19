// Pure journey curriculum for the battle ear-trainer.
//
// This module holds the *rules* of the progression mode — the themed stage/
// level ladder, drill construction per level, unlock gating, star grading, and
// progress bookkeeping — as deterministic functions over plain data. No DOM,
// no audio, no localStorage, no game-state writes, so it can be unit-tested in
// Node like `src/core/*`. The presentation (level picker UI, battle flow,
// progress persistence) stays in the viewer and calls in here.
//
// Anything that needs randomness takes an injectable `rng` (default
// Math.random) so tests can pin it down.
//
// The ladder follows the shape of standard functional ear-training curricula:
// anchor intervals against a tonic first, then rove inside the key, then strip
// the key away for chromatic discrimination, then minor keys, then chord
// qualities from triads to sevenths, ending in a grand mix. Each level is one
// battle; winning unlocks the next, and answer accuracy grades 1–3 stars.

import {
  ALL_INTERVALS,
  DIATONIC_DEGREES,
  MINOR_DIATONIC_DEGREES,
  MINOR_DISCRIM,
  buildChordFunctionPrompt,
  buildChordPromptFromPool,
  buildDiatonicChordPrompt,
  buildIntervalPrompt,
  buildProgressionPrompt,
  chordDisplayName,
  nameForSemitones,
  progressionName,
  romanNumeralForDegree,
} from "./eartraining.js";

// ---- The ladder --------------------------------------------------------------

// Stage = a themed block of levels. `enemies` sizes the battle for every level
// in the stage (bigger fights as the player advances).
export const JOURNEY_STAGES = [
  { id: "first-steps", name: "First Steps", blurb: "Anchor intervals against a home tonic.", enemies: 2 },
  { id: "wandering-roots", name: "Wandering Roots", blurb: "Intervals between any two notes of the key.", enemies: 2 },
  { id: "shades-of-minor", name: "Shades of Minor", blurb: "Major vs minor — no key to lean on.", enemies: 3 },
  { id: "minor-keys", name: "Minor Keys", blurb: "The same skills inside a minor key.", enemies: 3 },
  { id: "triads", name: "Triads", blurb: "Chord qualities, three notes at a time.", enemies: 4 },
  { id: "functions", name: "Chord Functions", blurb: "Which chord of the key was that?", enemies: 4 },
  { id: "seventh-chords", name: "Seventh Chords", blurb: "Four-note colors: dominants and friends.", enemies: 4 },
  { id: "grand-mix", name: "Grand Mix", blurb: "Intervals and chords, all at once.", enemies: 5 },
  { id: "progressions", name: "Progressions", blurb: "Hear how chords move — the road to jamming.", enemies: 5 },
];

// A level's `drill` describes what each battle prompt quizzes:
// - type 'intervals':   { pool, rootMode, keyMode, keyContext }
// - type 'chords':      { chordMode: 'pool'|'diatonic', pool?, keyMode, keyContext, sevenths? }
// - type 'function':    { pool (degree indices 0-6), keyMode, keyContext } — name
//                       a diatonic chord's scale degree inside the key.
// - type 'progression': { pool (progression ids), keyMode, keyContext }
// - type 'mixed':       { intervals: {...}, chords: {...} } — one is picked per prompt.
// `keyContext` levels get the cadence primer; their answer buttons come from
// the drill's pool so early levels stay small and gentle.
export const JOURNEY_LEVELS = [
  // Stage 1 — First Steps (major key, fixed tonic).
  {
    id: "first-steps-1", stage: "first-steps", name: "Home Base",
    blurb: "The pillars of the key: 4th, 5th, octave.",
    drill: { type: "intervals", pool: [5, 7, 12], rootMode: "tonic", keyMode: "major", keyContext: true },
  },
  {
    id: "first-steps-2", stage: "first-steps", name: "Sunny Colors",
    blurb: "Add the bright major 3rd and 6th.",
    drill: { type: "intervals", pool: [4, 5, 7, 9, 12], rootMode: "tonic", keyMode: "major", keyContext: true },
  },
  {
    id: "first-steps-3", stage: "first-steps", name: "The Whole Scale",
    blurb: "Every scale degree above the tonic.",
    drill: { type: "intervals", pool: DIATONIC_DEGREES, rootMode: "tonic", keyMode: "major", keyContext: true },
  },

  // Stage 2 — Wandering Roots (major key, roving roots).
  {
    id: "wandering-roots-1", stage: "wandering-roots", name: "Close Steps",
    blurb: "Small moves between neighbors in the key.",
    drill: { type: "intervals", pool: [1, 2, 3, 4, 5], rootMode: "roving", keyMode: "major", keyContext: true },
  },
  {
    id: "wandering-roots-2", stage: "wandering-roots", name: "Open Skies",
    blurb: "Any interval between two notes of the key.",
    drill: { type: "intervals", pool: ALL_INTERVALS, rootMode: "roving", keyMode: "major", keyContext: true },
  },

  // Stage 3 — Shades of Minor (chromatic discrimination, no key).
  {
    id: "shades-of-minor-1", stage: "shades-of-minor", name: "Two Seconds",
    blurb: "Minor 2nd or major 2nd?",
    drill: { type: "intervals", pool: [1, 2], rootMode: "chromatic", keyMode: "major", keyContext: false },
  },
  {
    id: "shades-of-minor-2", stage: "shades-of-minor", name: "Two Thirds",
    blurb: "Minor 3rd or major 3rd?",
    drill: { type: "intervals", pool: [3, 4], rootMode: "chromatic", keyMode: "major", keyContext: false },
  },
  {
    id: "shades-of-minor-3", stage: "shades-of-minor", name: "Sixths & Sevenths",
    blurb: "The wide pairs: both 6ths, both 7ths.",
    drill: { type: "intervals", pool: [8, 9, 10, 11], rootMode: "chromatic", keyMode: "major", keyContext: false },
  },
  {
    id: "shades-of-minor-4", stage: "shades-of-minor", name: "Enter the Tritone",
    blurb: "All the tricky pairs plus the tritone.",
    drill: { type: "intervals", pool: MINOR_DISCRIM, rootMode: "chromatic", keyMode: "major", keyContext: false },
  },

  // Stage 4 — Minor Keys.
  {
    id: "minor-keys-1", stage: "minor-keys", name: "Minor Home",
    blurb: "Scale degrees above a minor tonic.",
    drill: { type: "intervals", pool: MINOR_DIATONIC_DEGREES, rootMode: "tonic", keyMode: "minor", keyContext: true },
  },
  {
    id: "minor-keys-2", stage: "minor-keys", name: "Minor Wander",
    blurb: "Any interval between two notes of the minor key.",
    drill: { type: "intervals", pool: ALL_INTERVALS, rootMode: "roving", keyMode: "minor", keyContext: true },
  },

  // Stage 5 — Triads.
  {
    id: "triads-1", stage: "triads", name: "Bright or Dark",
    blurb: "Major vs minor triads, any root.",
    drill: { type: "chords", chordMode: "pool", pool: ["major", "minor"], keyContext: false },
  },
  {
    id: "triads-2", stage: "triads", name: "Triads at Home",
    blurb: "The triads that live in a major key.",
    drill: { type: "chords", chordMode: "diatonic", keyMode: "major", keyContext: true },
  },
  {
    id: "triads-3", stage: "triads", name: "Strange Shapes",
    blurb: "Diminished and augmented join the lineup.",
    drill: { type: "chords", chordMode: "pool", pool: ["major", "minor", "diminished", "augmented"], keyContext: false },
  },
  {
    id: "triads-4", stage: "triads", name: "Minor Key Triads",
    blurb: "The triads that live in a minor key.",
    drill: { type: "chords", chordMode: "diatonic", keyMode: "minor", keyContext: true },
  },

  // Stage 6 — Chord Functions (hear a chord's place in the key — the hinge
  // skill between naming qualities and following progressions).
  {
    id: "functions-1", stage: "functions", name: "The Pillars",
    blurb: "Home, away, and tension: I, IV and V.",
    drill: { type: "function", pool: [0, 3, 4], keyMode: "major", keyContext: true },
  },
  {
    id: "functions-2", stage: "functions", name: "The Sad Cousin",
    blurb: "The relative minor joins: I, IV, V, vi.",
    drill: { type: "function", pool: [0, 3, 4, 5], keyMode: "major", keyContext: true },
  },
  {
    id: "functions-3", stage: "functions", name: "Every Seat in the House",
    blurb: "All seven chords of the major key.",
    drill: { type: "function", pool: [0, 1, 2, 3, 4, 5, 6], keyMode: "major", keyContext: true },
  },
  {
    id: "functions-4", stage: "functions", name: "Minor Functions",
    blurb: "All seven chords of the minor key.",
    drill: { type: "function", pool: [0, 1, 2, 3, 4, 5, 6], keyMode: "minor", keyContext: true },
  },

  // Stage 7 — Seventh Chords.
  {
    id: "seventh-chords-1", stage: "seventh-chords", name: "The Dominant",
    blurb: "Hear the 7th turn a major triad restless.",
    drill: { type: "chords", chordMode: "pool", pool: ["major", "dominant7"], keyContext: false },
  },
  {
    id: "seventh-chords-2", stage: "seventh-chords", name: "Smooth Sevenths",
    blurb: "Dominant, major and minor 7ths.",
    drill: { type: "chords", chordMode: "pool", pool: ["dominant7", "major7", "minor7"], keyContext: false },
  },
  {
    id: "seventh-chords-3", stage: "seventh-chords", name: "Sevenths at Home",
    blurb: "The seventh chords of a major key.",
    drill: { type: "chords", chordMode: "diatonic", keyMode: "major", sevenths: true, keyContext: true },
  },
  {
    id: "seventh-chords-4", stage: "seventh-chords", name: "All the Sevenths",
    blurb: "Every common seventh, any root.",
    drill: { type: "chords", chordMode: "pool", pool: ["dominant7", "major7", "minor7", "minor7flat5", "diminished7"], keyContext: false },
  },

  // Stage 8 — Grand Mix.
  {
    id: "grand-mix-1", stage: "grand-mix", name: "Interval Gauntlet",
    blurb: "All twelve intervals, any root.",
    drill: { type: "intervals", pool: ALL_INTERVALS, rootMode: "chromatic", keyMode: "major", keyContext: false },
  },
  {
    id: "grand-mix-2", stage: "grand-mix", name: "Forest Maestro",
    blurb: "Intervals and chords, shuffled together.",
    drill: {
      type: "mixed",
      intervals: { pool: ALL_INTERVALS, rootMode: "chromatic", keyMode: "major", keyContext: false },
      chords: { chordMode: "pool", pool: ["major", "minor", "diminished", "augmented", "dominant7", "major7", "minor7"], keyContext: false },
    },
  },

  // Stage 9 — Progressions (the capstone, pointed at chord progressions & jamming).
  {
    id: "progressions-1", stage: "progressions", name: "Three Cadences",
    blurb: "The cadences every song leans on.",
    drill: { type: "progression", pool: ["I-IV-V-I", "ii-V-I", "I-V-vi-IV"], keyMode: "major", keyContext: true },
  },
  {
    id: "progressions-2", stage: "progressions", name: "Pop & Doo-Wop",
    blurb: "The four-chord loops behind a thousand hits.",
    drill: { type: "progression", pool: ["I-V-vi-IV", "I-vi-IV-V", "vi-IV-I-V", "I-IV-I-V"], keyMode: "major", keyContext: true },
  },
  {
    id: "progressions-3", stage: "progressions", name: "Minor Moods",
    blurb: "How progressions feel in a minor key.",
    drill: { type: "progression", pool: ["i-iv-v-i", "i-VI-III-VII", "i-iv-VII-III"], keyMode: "minor", keyContext: true },
  },
  {
    id: "progressions-4", stage: "progressions", name: "Songwriter's Toolkit",
    blurb: "Every major progression, shuffled.",
    drill: { type: "progression", pool: ["I-IV-V-I", "ii-V-I", "I-V-vi-IV", "I-vi-IV-V", "vi-IV-I-V", "I-IV-I-V"], keyMode: "major", keyContext: true },
  },
];

// ---- Lookups -----------------------------------------------------------------

export function stageById(id) {
  return JOURNEY_STAGES.find((s) => s.id === id) ?? null;
}

export function levelById(id) {
  return JOURNEY_LEVELS.find((l) => l.id === id) ?? null;
}

export function levelIndexById(id) {
  return JOURNEY_LEVELS.findIndex((l) => l.id === id);
}

export function nextLevelId(id) {
  const index = levelIndexById(id);
  if (index < 0 || index + 1 >= JOURNEY_LEVELS.length) return null;
  return JOURNEY_LEVELS[index + 1].id;
}

export function enemyCountForLevel(level) {
  return stageById(level?.stage)?.enemies ?? 2;
}

// ---- Progress ----------------------------------------------------------------

// Progress shape: { current: levelId, levels: { [levelId]: { stars, bestAccuracy, clears } } }.
export function defaultJourneyProgress() {
  return { current: JOURNEY_LEVELS[0].id, levels: {} };
}

// Clean a loaded progress blob: drop unknown level ids, clamp fields, repair
// `current` to a valid, unlocked level.
export function normalizeJourneyProgress(saved) {
  const base = defaultJourneyProgress();
  if (!saved || typeof saved !== "object") return base;
  const levels = {};
  for (const [id, entry] of Object.entries(saved.levels ?? {})) {
    if (!levelById(id) || !entry || typeof entry !== "object") continue;
    levels[id] = {
      stars: Math.min(3, Math.max(0, Math.floor(entry.stars ?? 0))),
      bestAccuracy: Math.min(1, Math.max(0, Number(entry.bestAccuracy) || 0)),
      clears: Math.max(0, Math.floor(entry.clears ?? 0)),
    };
  }
  const progress = { current: base.current, levels };
  const current = typeof saved.current === "string" ? saved.current : base.current;
  progress.current = levelById(current) && isLevelUnlocked(progress, current) ? current : firstUnclearedLevelId(progress);
  return progress;
}

export function isLevelCleared(progress, levelId) {
  return (progress?.levels?.[levelId]?.clears ?? 0) > 0;
}

// A level is unlocked when every level before it has been cleared.
export function isLevelUnlocked(progress, levelId) {
  const index = levelIndexById(levelId);
  if (index < 0) return false;
  return JOURNEY_LEVELS.slice(0, index).every((l) => isLevelCleared(progress, l.id));
}

// The frontier: the first level that hasn't been cleared (or the last level
// once everything is done).
export function firstUnclearedLevelId(progress) {
  const found = JOURNEY_LEVELS.find((l) => !isLevelCleared(progress, l.id));
  return (found ?? JOURNEY_LEVELS[JOURNEY_LEVELS.length - 1]).id;
}

// Stars for a battle: lose = 0, win grades on drill accuracy.
export function starsForResult(won, correct, total) {
  if (!won) return 0;
  const accuracy = total > 0 ? correct / total : 0;
  if (accuracy >= 0.9) return 3;
  if (accuracy >= 0.7) return 2;
  return 1;
}

// Apply one finished battle to the progress, returning a NEW progress object.
// Wins record a clear and keep the best stars/accuracy; losses leave the level
// untouched. `current` advances to the frontier after a win.
export function recordJourneyResult(progress, levelId, { won, correct, total }) {
  const normalized = normalizeJourneyProgress(progress);
  if (!levelById(levelId) || !won) return normalized;
  const accuracy = total > 0 ? correct / total : 0;
  const prev = normalized.levels[levelId] ?? { stars: 0, bestAccuracy: 0, clears: 0 };
  const levels = {
    ...normalized.levels,
    [levelId]: {
      stars: Math.max(prev.stars, starsForResult(won, correct, total)),
      bestAccuracy: Math.max(prev.bestAccuracy, accuracy),
      clears: prev.clears + 1,
    },
  };
  const next = { current: normalized.current, levels };
  next.current = firstUnclearedLevelId(next);
  return next;
}

// ---- Drill construction --------------------------------------------------------

// The answer choices a level's drill offers. Returns
// { kind: 'intervals'|'chords', values, labels } for the MC buttons.
export function drillChoices(drillSpec) {
  if (drillSpec.type === "progression") {
    const values = [...drillSpec.pool];
    return { kind: "progressions", values, labels: values.map(progressionName) };
  }
  if (drillSpec.type === "function") {
    const values = [...drillSpec.pool];
    return {
      kind: "functions",
      values,
      labels: values.map((d) => romanNumeralForDegree(d, drillSpec.keyMode ?? "major")),
    };
  }
  if (drillSpec.type === "chords" || drillSpec.chordMode) {
    const values = chordChoicePool(drillSpec);
    return { kind: "chords", values, labels: values.map(chordDisplayName) };
  }
  const values = [...drillSpec.pool];
  return { kind: "intervals", values, labels: values.map(nameForSemitones) };
}

// The set of chord qualities a chord drill can produce (= its answer pool).
function chordChoicePool(spec) {
  if (spec.chordMode === "diatonic") {
    if (spec.sevenths) return ["major7", "minor7", "dominant7", "minor7flat5"];
    return ["major", "minor", "diminished"];
  }
  return [...spec.pool];
}

// Build one drill for a level: picks intervals-vs-chords for mixed levels,
// builds the prompt, and bundles the MC choices. Returns
// { kind, prompt, choices } where prompt is the eartraining.js prompt shape.
// `stats` is an optional `{ intervals, chords, functions }` bundle of weak-spot
// stat maps (`{ [key]: { attempts, correct } }`); when given, interval,
// free-chord, and chord-function picks are biased toward the player's weak spots.
export function buildJourneyDrill(level, keyTonic, rng = Math.random, stats = null) {
  let spec = level.drill;
  if (spec.type === "mixed") {
    spec = rng() < 0.5 ? { type: "chords", ...spec.chords } : { type: "intervals", ...spec.intervals };
  }
  if (spec.type === "progression") {
    const prompt = buildProgressionPrompt(keyTonic, spec.keyMode ?? "major", spec.pool, rng);
    return { kind: "progressions", prompt, choices: drillChoices(spec) };
  }
  if (spec.type === "function") {
    const prompt = buildChordFunctionPrompt(
      { keyTonic, keyMode: spec.keyMode ?? "major", pool: spec.pool, stats: stats?.functions ?? null },
      rng,
    );
    return { kind: "functions", prompt, choices: drillChoices(spec) };
  }
  if (spec.type === "chords") {
    const prompt = spec.chordMode === "diatonic"
      ? buildDiatonicChordPrompt(keyTonic, spec.keyMode ?? "major", { sevenths: Boolean(spec.sevenths) }, rng)
      : buildChordPromptFromPool(spec.pool, rng, stats?.chords ?? null);
    return { kind: "chords", prompt, choices: drillChoices(spec) };
  }
  const prompt = buildIntervalPrompt(
    { pool: spec.pool, rootMode: spec.rootMode, keyTonic, keyMode: spec.keyMode ?? "major", stats: stats?.intervals ?? null },
    rng,
  );
  return { kind: "intervals", prompt, choices: drillChoices(spec) };
}

// Whether a level's drills lean on a key (gates the cadence primer) and which
// mode that key is in.
export function keyContextForLevel(level) {
  const spec = level?.drill;
  if (!spec) return { keyContext: false, keyMode: "major" };
  if (spec.type === "mixed") {
    const inner = [spec.intervals, spec.chords].find((s) => s?.keyContext);
    return inner
      ? { keyContext: true, keyMode: inner.keyMode ?? "major" }
      : { keyContext: false, keyMode: "major" };
  }
  return { keyContext: Boolean(spec.keyContext), keyMode: spec.keyMode ?? "major" };
}
