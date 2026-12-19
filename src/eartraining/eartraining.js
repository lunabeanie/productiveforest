// Pure ear-training rules for the forest minigame.
//
// This module holds the *rules* of the functional-ear trainer — the music-theory
// taxonomy, prompt generation, answer grading, scoring, and weak-spot stats — as
// deterministic functions over plain data. No DOM, no audio, no localStorage, no
// game-state writes, so it can be unit-tested in Node like `src/core/*`. The
// presentation (the piano canvas, synth playback, status text, multiple-choice
// buttons, round sequencing, and stats persistence) stays in the viewer
// (`src/newtab/newtab.js`) and calls in here.
//
// Anything that needs randomness takes an injectable `rng` (default Math.random)
// so tests can pin it down.

// A round is a bounded sequence of prompts within one key.
export const ROUND_LENGTH = 8;

// ---- Interval taxonomy -----------------------------------------------------

// Names by semitone distance (1..12); direction-agnostic.
export const INTERVAL_NAMES = {
  1: "Minor 2nd", 2: "Major 2nd", 3: "Minor 3rd", 4: "Major 3rd",
  5: "Perfect 4th", 6: "Tritone", 7: "Perfect 5th", 8: "Minor 6th",
  9: "Major 6th", 10: "Minor 7th", 11: "Major 7th", 12: "Octave",
};

// Per-level interval pools (semitone distances).
export const DIATONIC_DEGREES = [2, 4, 5, 7, 9, 11, 12]; // major-scale degrees above the tonic
export const MINOR_DISCRIM = [1, 2, 3, 4, 6, 8, 9, 10, 11]; // 2nds/3rds/6ths/7ths both qualities + tritone
export const ALL_INTERVALS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
export const MAJOR_SCALE = [0, 2, 4, 5, 7, 9, 11]; // semitone offsets for in-key checks
export const MINOR_SCALE = [0, 2, 3, 5, 7, 8, 10]; // natural minor
// Diatonic degrees above the tonic in a (natural) minor key.
export const MINOR_DIATONIC_DEGREES = [2, 3, 5, 7, 8, 10, 12];
export const PITCH_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

// Key modes. 'major' is the default everywhere for back-compat.
export function scaleForMode(mode = "major") {
  return mode === "minor" ? MINOR_SCALE : MAJOR_SCALE;
}

export function diatonicDegreesForMode(mode = "major") {
  return mode === "minor" ? MINOR_DIATONIC_DEGREES : DIATONIC_DEGREES;
}

// Curriculum ladder, framed by how much harmonic context props the ear up.
// rootMode: 'tonic' (fixed) | 'roving' (in-key) | 'chromatic' (any root).
export const LEVELS = [
  { id: 1, name: "Degrees", blurb: "Scale degrees against a fixed tonic.", rootMode: "tonic",     pool: "degrees", keyContext: true },
  { id: 2, name: "In-key",  blurb: "Any interval between two notes of the key.", rootMode: "roving", pool: "inKey", keyContext: true },
  { id: 3, name: "Minor",   blurb: "Minor & chromatic intervals — no key to lean on.", rootMode: "chromatic", pool: "minor", keyContext: false },
  { id: 4, name: "All",     blurb: "Every interval, any root.", rootMode: "chromatic", pool: "all", keyContext: false },
];

// ---- Chord taxonomy --------------------------------------------------------

// Triads by quality: root-position intervals above the root.
export const TRIAD_INTERVALS = { major: [0, 4, 7], minor: [0, 3, 7], diminished: [0, 3, 6] };
export const CHORD_QUALITY_NAMES = ["major", "minor", "diminished"];

// Full chord registry: triads plus common sevenths. Root-position intervals.
// (TRIAD_INTERVALS/CHORD_QUALITY_NAMES above stay as the original three-quality
// view used by existing callers.)
export const CHORD_INTERVALS = {
  major: [0, 4, 7],
  minor: [0, 3, 7],
  diminished: [0, 3, 6],
  augmented: [0, 4, 8],
  dominant7: [0, 4, 7, 10],
  major7: [0, 4, 7, 11],
  minor7: [0, 3, 7, 10],
  minor7flat5: [0, 3, 6, 10], // half-diminished
  diminished7: [0, 3, 6, 9],
};
export const ALL_CHORD_QUALITIES = Object.keys(CHORD_INTERVALS);

// Player-facing labels for every chord quality id.
export const CHORD_DISPLAY_NAMES = {
  major: "Major",
  minor: "Minor",
  diminished: "Diminished",
  augmented: "Augmented",
  dominant7: "Dominant 7th",
  major7: "Major 7th",
  minor7: "Minor 7th",
  minor7flat5: "Half-dim 7th",
  diminished7: "Diminished 7th",
};

export function chordDisplayName(quality) {
  return CHORD_DISPLAY_NAMES[quality] ?? quality;
}

// Scale-degree offsets in a major key (same as MAJOR_SCALE, used for chord roots).
export const MAJOR_SCALE_DEGREES = [0, 2, 4, 5, 7, 9, 11];
// Quality of the triad built on each major scale degree (I ii iii IV V vi vii°).
export const DIATONIC_TRIAD_QUALITIES = ["major", "minor", "minor", "major", "major", "minor", "diminished"];
// Scale-degree offsets and triad qualities in a natural-minor key
// (i ii° III iv v VI VII).
export const MINOR_SCALE_DEGREES = [0, 2, 3, 5, 7, 8, 10];
export const MINOR_DIATONIC_TRIAD_QUALITIES = ["minor", "diminished", "major", "minor", "minor", "major", "major"];
// Diatonic seventh chords in a major key (Imaj7 ii7 iii7 IVmaj7 V7 vi7 viiø7).
export const DIATONIC_SEVENTH_QUALITIES = ["major7", "minor7", "minor7", "major7", "dominant7", "minor7", "minor7flat5"];

// ---- Music-theory helpers --------------------------------------------------

function pickRandom(arr, rng = Math.random) {
  return arr[Math.floor(rng() * arr.length)];
}

// ---- Weak-spot biasing -----------------------------------------------------

// Inverse-accuracy weight for steering drill picks toward what the player
// misses. An item never attempted gets full weight (1); a mastered item falls
// toward `floor`; a struggled item rises toward `floor + strength`. Stat shape
// is `{ attempts, correct }` (or undefined for unseen).
export function weightForAccuracy(stat, { floor = 0.3, strength = 1.4 } = {}) {
  if (!stat || !stat.attempts) return 1;
  return floor + strength * (1 - stat.correct / stat.attempts);
}

// Weighted random pick over parallel items/weights arrays. Falls back to a
// uniform pick when the weights don't sum to a positive total.
function pickWeighted(items, weights, rng = Math.random) {
  const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0);
  if (!(total > 0)) return items[Math.floor(rng() * items.length)];
  let roll = rng() * total;
  for (let i = 0; i < items.length; i++) {
    roll -= Math.max(0, weights[i]);
    if (roll < 0) return items[i];
  }
  return items[items.length - 1];
}

export function nameForSemitones(s) {
  return INTERVAL_NAMES[s] || `${s} semitone${s === 1 ? "" : "s"}`;
}

export function keyName(keyTonic, mode = "major") {
  return `${PITCH_NAMES[((keyTonic % 12) + 12) % 12]} ${mode === "minor" ? "minor" : "major"}`;
}

// A pitch is in-key if its distance above the tonic (mod octave) is a
// scale degree of the given mode (major by default).
export function isInKey(pitch, keyTonic, mode = "major") {
  return scaleForMode(mode).includes((((pitch - keyTonic) % 12) + 12) % 12);
}

// Diatonic-degree distances from `root` whose top note also stays in the key.
export function validDegreesForRoot(root, keyTonic, mode = "major") {
  return diatonicDegreesForMode(mode).filter((s) => isInKey(root + s, keyTonic, mode));
}

// In-key pitches within an octave above `low`.
export function inKeyNotesAbove(low, keyTonic, mode = "major") {
  const notes = [];
  for (let p = low + 1; p <= low + 12; p++) if (isInKey(p, keyTonic, mode)) notes.push(p);
  return notes;
}

// The interval pool a level's Name-mode multiple-choice buttons draw from.
export function mcPoolForLevel(level) {
  if (level.pool === "degrees") return DIATONIC_DEGREES;
  if (level.pool === "inKey") return ALL_INTERVALS;
  if (level.pool === "minor") return MINOR_DISCRIM;
  return ALL_INTERVALS;
}

// ---- Prompt generation -----------------------------------------------------

// Build one interval prompt { rootNote, semitones, name } for the given level
// and key.
export function buildPrompt(level, keyTonic, rng = Math.random) {
  let rootNote;
  let semitones;
  if (level.pool === "degrees") {
    rootNote = keyTonic; // fixed tonic anchor
    semitones = pickRandom(validDegreesForRoot(rootNote, keyTonic), rng);
  } else if (level.pool === "inKey") {
    // Two diatonic notes within an octave — yields any interval in the key.
    const lows = [];
    for (let p = keyTonic; p < keyTonic + 12; p++) {
      if (isInKey(p, keyTonic) && inKeyNotesAbove(p, keyTonic).length) lows.push(p);
    }
    rootNote = pickRandom(lows, rng);
    semitones = pickRandom(inKeyNotesAbove(rootNote, keyTonic), rng) - rootNote;
  } else {
    // Chromatic levels: random root in a comfortable register, interval from pool.
    rootNote = 52 + Math.floor(rng() * 13); // MIDI 52–64
    semitones = pickRandom(level.pool === "minor" ? MINOR_DISCRIM : ALL_INTERVALS, rng);
  }
  return { rootNote, semitones, name: nameForSemitones(semitones) };
}

// Build one chord prompt { rootNote, quality, notes, name } for the given key.
// `chordLevel` is 'diatonic' (triads from the key) or 'free' (any root/quality).
export function buildChordPrompt(keyTonic, chordLevel = "diatonic", rng = Math.random) {
  let rootNote;
  let quality;
  if (chordLevel === "diatonic") {
    const degIdx = Math.floor(rng() * 7);
    rootNote = keyTonic + MAJOR_SCALE_DEGREES[degIdx];
    quality = DIATONIC_TRIAD_QUALITIES[degIdx];
  } else {
    rootNote = 52 + Math.floor(rng() * 13);
    quality = CHORD_QUALITY_NAMES[Math.floor(rng() * 3)];
  }
  const notes = TRIAD_INTERVALS[quality].map((o) => rootNote + o);
  return { rootNote, quality, notes, name: quality };
}

// ---- Pool-driven prompt builders (used by the journey curriculum) ----------

// Build one interval prompt from an explicit semitone pool.
// rootMode: 'tonic' (root = keyTonic), 'roving' (any in-key root whose top note
// stays in key), or 'chromatic' (random root in a comfortable register).
// `stats` is an optional `{ [semitones]: { attempts, correct } }` map; when
// given, the interval is drawn weighted toward the player's weak spots.
export function buildIntervalPrompt(
  { pool, rootMode = "chromatic", keyTonic = 60, keyMode = "major", stats = null },
  rng = Math.random,
) {
  const pickInterval = (choices) => (stats
    ? pickWeighted(choices, choices.map((s) => weightForAccuracy(stats[String(s)])), rng)
    : pickRandom(choices, rng));

  if (rootMode === "tonic") {
    const valid = pool.filter((s) => isInKey(keyTonic + s, keyTonic, keyMode));
    const semitones = pickInterval(valid.length ? valid : pool);
    return { rootNote: keyTonic, semitones, name: nameForSemitones(semitones) };
  }
  if (rootMode === "roving") {
    // Enumerate every (root, interval) pair that keeps both notes in the key.
    const pairs = [];
    for (let root = keyTonic; root < keyTonic + 12; root++) {
      if (!isInKey(root, keyTonic, keyMode)) continue;
      for (const s of pool) if (isInKey(root + s, keyTonic, keyMode)) pairs.push([root, s]);
    }
    if (pairs.length > 0) {
      const [rootNote, semitones] = stats
        ? pickWeighted(pairs, pairs.map((p) => weightForAccuracy(stats[String(p[1])])), rng)
        : pickRandom(pairs, rng);
      return { rootNote, semitones, name: nameForSemitones(semitones) };
    }
    // No in-key pairing exists for this pool — fall through to chromatic.
  }
  const rootNote = 52 + Math.floor(rng() * 13);
  const semitones = pickInterval(pool);
  return { rootNote, semitones, name: nameForSemitones(semitones) };
}

// Build one chord prompt from an explicit quality pool, on a free chromatic
// root. `stats` is an optional `{ [quality]: { attempts, correct } }` map for
// weak-spot biasing of the quality pick.
export function buildChordPromptFromPool(pool, rng = Math.random, stats = null) {
  const rootNote = 52 + Math.floor(rng() * 13);
  const quality = stats
    ? pickWeighted(pool, pool.map((q) => weightForAccuracy(stats[q])), rng)
    : pickRandom(pool, rng);
  const notes = CHORD_INTERVALS[quality].map((o) => rootNote + o);
  return { rootNote, quality, notes, name: chordDisplayName(quality) };
}

// Build one diatonic chord prompt in the given mode. `sevenths` swaps triads
// for the diatonic seventh chords (major mode only today).
export function buildDiatonicChordPrompt(keyTonic, keyMode = "major", { sevenths = false } = {}, rng = Math.random) {
  const degrees = keyMode === "minor" ? MINOR_SCALE_DEGREES : MAJOR_SCALE_DEGREES;
  const qualities = sevenths
    ? DIATONIC_SEVENTH_QUALITIES
    : keyMode === "minor" ? MINOR_DIATONIC_TRIAD_QUALITIES : DIATONIC_TRIAD_QUALITIES;
  const degIdx = Math.floor(rng() * 7);
  const rootNote = keyTonic + degrees[degIdx];
  const quality = qualities[degIdx];
  const notes = CHORD_INTERVALS[quality].map((o) => rootNote + o);
  return { rootNote, quality, notes, name: chordDisplayName(quality) };
}

// ---- Chord progressions ----------------------------------------------------

// Roman-numeral label for a diatonic scale degree (0-6) in the given mode:
// uppercase = major, lowercase = minor, lowercase + ° = diminished, + = aug.
const ROMAN_BASE = ["I", "II", "III", "IV", "V", "VI", "VII"];
export function romanNumeralForDegree(degIdx, mode = "major") {
  const quality = (mode === "minor" ? MINOR_DIATONIC_TRIAD_QUALITIES : DIATONIC_TRIAD_QUALITIES)[degIdx];
  const base = ROMAN_BASE[degIdx];
  if (quality === "minor") return base.toLowerCase();
  if (quality === "diminished") return `${base.toLowerCase()}°`;
  if (quality === "augmented") return `${base}+`;
  return base;
}

// ---- Chord function (in-context) dictation ----------------------------------

// Build one chord-function prompt: a single diatonic triad heard inside an
// established key, answered by scale degree. The core functional-ear skill —
// "that was the IV". `pool` is a list of degree indices (0-6); `stats` is an
// optional `{ [roman]: { attempts, correct } }` map (keyed by Roman numeral,
// which is naturally mode-distinct: major-key "ii" vs minor-key "ii°") for
// weak-spot biasing. Returns { degree, rootNote, quality, notes, name } where
// `name` is the Roman numeral.
export function buildChordFunctionPrompt(
  { keyTonic = 60, keyMode = "major", pool = [0, 1, 2, 3, 4, 5, 6], stats = null },
  rng = Math.random,
) {
  const offsets = keyMode === "minor" ? MINOR_SCALE_DEGREES : MAJOR_SCALE_DEGREES;
  const qualities = keyMode === "minor" ? MINOR_DIATONIC_TRIAD_QUALITIES : DIATONIC_TRIAD_QUALITIES;
  const degree = stats
    ? pickWeighted(pool, pool.map((d) => weightForAccuracy(stats[romanNumeralForDegree(d, keyMode)])), rng)
    : pickRandom(pool, rng);
  const rootNote = keyTonic + offsets[degree];
  const quality = qualities[degree];
  const notes = CHORD_INTERVALS[quality].map((o) => rootNote + o);
  return { degree, rootNote, quality, notes, name: romanNumeralForDegree(degree, keyMode) };
}

// Common diatonic progressions, keyed by id. `degrees` are scale-degree indices
// (0-6); each chord's quality comes from the mode's diatonic triads. `modes`
// lists the key modes the progression is written for. `name` uses en-dash
// separated Roman numerals (kept in sync with romanNumeralForDegree by a test).
export const PROGRESSIONS = [
  { id: "I-IV-V-I",     name: "I–IV–V–I",     degrees: [0, 3, 4, 0], modes: ["major"] },
  { id: "ii-V-I",       name: "ii–V–I",            degrees: [1, 4, 0],    modes: ["major"] },
  { id: "I-V-vi-IV",    name: "I–V–vi–IV",    degrees: [0, 4, 5, 3], modes: ["major"] },
  { id: "I-vi-IV-V",    name: "I–vi–IV–V",    degrees: [0, 5, 3, 4], modes: ["major"] },
  { id: "vi-IV-I-V",    name: "vi–IV–I–V",    degrees: [5, 3, 0, 4], modes: ["major"] },
  { id: "I-IV-I-V",     name: "I–IV–I–V",     degrees: [0, 3, 0, 4], modes: ["major"] },
  { id: "i-iv-v-i",     name: "i–iv–v–i",     degrees: [0, 3, 4, 0], modes: ["minor"] },
  { id: "i-VI-III-VII", name: "i–VI–III–VII", degrees: [0, 5, 2, 6], modes: ["minor"] },
  { id: "i-iv-VII-III", name: "i–iv–VII–III", degrees: [0, 3, 6, 2], modes: ["minor"] },
];

export function progressionById(id) {
  return PROGRESSIONS.find((p) => p.id === id) ?? null;
}

export function progressionName(id) {
  return progressionById(id)?.name ?? id;
}

// The progression ids available in a given key mode.
export function progressionsForMode(mode = "major") {
  return PROGRESSIONS.filter((p) => p.modes.includes(mode)).map((p) => p.id);
}

// Build one progression prompt: realize each diatonic chord of a progression in
// the key. `pool` is an optional list of progression ids to draw from (defaults
// to every progression for the mode). Returns
// { id, name, mode, chords: [{ root, quality, notes }], degrees }.
export function buildProgressionPrompt(keyTonic, keyMode = "major", pool = null, rng = Math.random) {
  const ids = pool && pool.length ? pool : progressionsForMode(keyMode);
  const prog = progressionById(pickRandom(ids, rng));
  const degreeOffsets = keyMode === "minor" ? MINOR_SCALE_DEGREES : MAJOR_SCALE_DEGREES;
  const qualities = keyMode === "minor" ? MINOR_DIATONIC_TRIAD_QUALITIES : DIATONIC_TRIAD_QUALITIES;
  const chords = prog.degrees.map((deg) => {
    const root = keyTonic + degreeOffsets[deg];
    const quality = qualities[deg];
    return { root, quality, notes: CHORD_INTERVALS[quality].map((o) => root + o) };
  });
  return { id: prog.id, name: prog.name, mode: keyMode, chords, degrees: [...prog.degrees] };
}

// Resolve a melodic playback direction. 'both' picks asc/desc at random; any
// other value passes through.
export function resolveDirection(trainDirection, rng = Math.random) {
  if (trainDirection === "both") return rng() < 0.5 ? "asc" : "desc";
  return trainDirection;
}

// ---- Grading & scoring -----------------------------------------------------

// The interval the player reproduced: magnitude between their last two notes
// (octave and direction are free). null until two notes are present.
export function reproductionSemitones(answer) {
  if (!Array.isArray(answer) || answer.length < 2) return null;
  return Math.abs(answer[1] - answer[0]);
}

// Points awarded for a correct answer at the given (already-incremented) streak.
export function scoreForStreak(streak) {
  return 100 + (streak - 1) * 25;
}

// Apply one graded answer to a round, returning a NEW round with updated
// counters. Marks phase 'complete' once every prompt has been answered.
export function applyRoundResult(round, correct) {
  const streak = correct ? round.streak + 1 : 0;
  const index = round.index + 1;
  const next = {
    ...round,
    correct: round.correct + (correct ? 1 : 0),
    streak,
    bestStreak: Math.max(round.bestStreak, streak),
    score: round.score + (correct ? scoreForStreak(streak) : 0),
    index,
  };
  if (index >= round.total) next.phase = "complete";
  return next;
}

// ---- Weak-spot stats -------------------------------------------------------

export const RECENT_CAP = 50;

export function emptyIntervalStats() {
  return { byInterval: {}, recent: [] };
}

export function emptyChordStats() {
  return { byQuality: {}, recent: [] };
}

// Record one interval attempt, returning new stats (does not mutate the input).
export function recordIntervalResult(stats, semitones, correct, recentCap = RECENT_CAP) {
  const byInterval = { ...(stats?.byInterval ?? {}) };
  const key = String(semitones);
  const prev = byInterval[key] ?? { attempts: 0, correct: 0 };
  byInterval[key] = {
    attempts: prev.attempts + 1,
    correct: prev.correct + (correct ? 1 : 0),
  };
  const recent = [...(stats?.recent ?? []), { s: semitones, c: correct ? 1 : 0 }];
  while (recent.length > recentCap) recent.shift();
  return { byInterval, recent };
}

// Lowest-accuracy intervals worth surfacing: at least `minAttempts` tries and
// under `threshold` accuracy, up to `limit`, ascending by accuracy.
export function computeWeakSpots(stats, { minAttempts = 3, threshold = 0.85, limit = 3 } = {}) {
  return Object.entries(stats?.byInterval ?? {})
    .filter(([, v]) => v.attempts >= minAttempts)
    .map(([k, v]) => ({ s: Number(k), acc: v.correct / v.attempts }))
    .sort((a, b) => a.acc - b.acc)
    .slice(0, limit)
    .filter((x) => x.acc < threshold);
}

// Record one chord-quality attempt, returning new stats (does not mutate input).
export function recordChordResult(stats, quality, correct, recentCap = RECENT_CAP) {
  const byQuality = { ...(stats?.byQuality ?? {}) };
  const prev = byQuality[quality] ?? { attempts: 0, correct: 0 };
  byQuality[quality] = {
    attempts: prev.attempts + 1,
    correct: prev.correct + (correct ? 1 : 0),
  };
  const recent = [...(stats?.recent ?? []), { q: quality, c: correct ? 1 : 0 }];
  while (recent.length > recentCap) recent.shift();
  return { byQuality, recent };
}

// Weakest chord qualities (no count cap, matching the interval-free chord view).
export function computeChordWeakSpots(stats, { minAttempts = 3, threshold = 0.85 } = {}) {
  return Object.entries(stats?.byQuality ?? {})
    .filter(([, v]) => v.attempts >= minAttempts)
    .map(([q, v]) => ({ q, acc: v.correct / v.attempts }))
    .sort((a, b) => a.acc - b.acc)
    .filter((x) => x.acc < threshold);
}

export function emptyProgressionStats() {
  return { byProgression: {}, recent: [] };
}

export function emptyFunctionStats() {
  return { byFunction: {}, recent: [] };
}

// Record one chord-function attempt, returning new stats (does not mutate
// input). Keyed by Roman numeral (e.g. "IV", "vii°").
export function recordFunctionResult(stats, roman, correct, recentCap = RECENT_CAP) {
  const byFunction = { ...(stats?.byFunction ?? {}) };
  const prev = byFunction[roman] ?? { attempts: 0, correct: 0 };
  byFunction[roman] = {
    attempts: prev.attempts + 1,
    correct: prev.correct + (correct ? 1 : 0),
  };
  const recent = [...(stats?.recent ?? []), { f: roman, c: correct ? 1 : 0 }];
  while (recent.length > recentCap) recent.shift();
  return { byFunction, recent };
}

// Record one progression-identification attempt, returning new stats (does not
// mutate input). Keyed by progression id.
export function recordProgressionResult(stats, id, correct, recentCap = RECENT_CAP) {
  const byProgression = { ...(stats?.byProgression ?? {}) };
  const prev = byProgression[id] ?? { attempts: 0, correct: 0 };
  byProgression[id] = {
    attempts: prev.attempts + 1,
    correct: prev.correct + (correct ? 1 : 0),
  };
  const recent = [...(stats?.recent ?? []), { p: id, c: correct ? 1 : 0 }];
  while (recent.length > recentCap) recent.shift();
  return { byProgression, recent };
}
