import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ROUND_LENGTH,
  LEVELS,
  MAJOR_SCALE,
  nameForSemitones,
  keyName,
  isInKey,
  validDegreesForRoot,
  inKeyNotesAbove,
  mcPoolForLevel,
  buildPrompt,
  buildChordPrompt,
  resolveDirection,
  reproductionSemitones,
  scoreForStreak,
  applyRoundResult,
  recordIntervalResult,
  computeWeakSpots,
  recordChordResult,
  computeChordWeakSpots,
  TRIAD_INTERVALS,
  MINOR_SCALE,
  MINOR_DIATONIC_DEGREES,
  CHORD_INTERVALS,
  ALL_CHORD_QUALITIES,
  chordDisplayName,
  scaleForMode,
  diatonicDegreesForMode,
  buildIntervalPrompt,
  buildChordPromptFromPool,
  buildDiatonicChordPrompt,
  DIATONIC_SEVENTH_QUALITIES,
  MINOR_DIATONIC_TRIAD_QUALITIES,
  PROGRESSIONS,
  romanNumeralForDegree,
  progressionById,
  progressionName,
  progressionsForMode,
  buildProgressionPrompt,
  recordProgressionResult,
  weightForAccuracy,
  buildChordFunctionPrompt,
  recordFunctionResult,
} from "../src/eartraining/eartraining.js";

// A deterministic rng replaying the given values, then repeating the last.
function seqRng(values) {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}

test("nameForSemitones names known intervals and falls back gracefully", () => {
  assert.equal(nameForSemitones(7), "Perfect 5th");
  assert.equal(nameForSemitones(12), "Octave");
  assert.equal(nameForSemitones(1), "Minor 2nd");
  assert.equal(nameForSemitones(13), "13 semitones");
});

test("keyName uses pitch-class names, wraps negatives", () => {
  assert.equal(keyName(60), "C major"); // 60 % 12 === 0
  assert.equal(keyName(62), "D major");
  assert.equal(keyName(59), "B major");
});

test("isInKey recognizes major-scale degrees relative to the tonic", () => {
  // C major (tonic 60): C D E F G A B in key; C#/D#/F#/G#/A# out.
  assert.equal(isInKey(60, 60), true); // C
  assert.equal(isInKey(62, 60), true); // D
  assert.equal(isInKey(61, 60), false); // C#
  assert.equal(isInKey(72, 60), true); // C an octave up
});

test("validDegreesForRoot keeps only in-key tops; tonic root keeps the full scale", () => {
  // From the tonic, every diatonic degree's top note is in key.
  assert.deepEqual(validDegreesForRoot(60, 60), [2, 4, 5, 7, 9, 11, 12]);
});

test("inKeyNotesAbove lists diatonic pitches within an octave", () => {
  // Above C (60) in C major: D E F G A B C => 62,64,65,67,69,71,72
  assert.deepEqual(inKeyNotesAbove(60, 60), [62, 64, 65, 67, 69, 71, 72]);
});

test("mcPoolForLevel maps each level to its answer pool", () => {
  assert.deepEqual(mcPoolForLevel(LEVELS[0]), [2, 4, 5, 7, 9, 11, 12]); // degrees
  assert.equal(mcPoolForLevel(LEVELS[2]).length, 9); // minor discrimination pool
  assert.equal(mcPoolForLevel(LEVELS[3]).length, 12); // all
});

test("buildPrompt(degrees) anchors on the tonic and stays in key", () => {
  const p = buildPrompt(LEVELS[0], 60, () => 0);
  assert.equal(p.rootNote, 60);
  assert.ok(MAJOR_SCALE.includes(((p.rootNote + p.semitones - 60) % 12 + 12) % 12));
  assert.equal(p.name, nameForSemitones(p.semitones));
});

test("buildPrompt(inKey) yields two diatonic notes", () => {
  const p = buildPrompt(LEVELS[1], 60, seqRng([0, 0.3, 0.6]));
  assert.equal(isInKey(p.rootNote, 60), true);
  assert.equal(isInKey(p.rootNote + p.semitones, 60), true);
  assert.ok(p.semitones > 0 && p.semitones <= 12);
});

test("buildPrompt(chromatic) draws root in register and interval from pool", () => {
  const minor = buildPrompt(LEVELS[2], 60, () => 0);
  assert.equal(minor.rootNote, 52); // 52 + floor(0*13)
  assert.equal(minor.semitones, 1); // first of MINOR_DISCRIM
  const all = buildPrompt(LEVELS[3], 60, () => 0);
  assert.equal(all.semitones, 1); // first of ALL_INTERVALS
});

test("buildChordPrompt(diatonic) builds the triad on a scale degree", () => {
  const p = buildChordPrompt(60, "diatonic", () => 0); // degree 0 => I major
  assert.equal(p.rootNote, 60);
  assert.equal(p.quality, "major");
  assert.deepEqual(p.notes, [60, 64, 67]);
  assert.equal(p.name, "major");
});

test("buildChordPrompt(free) picks any root and quality", () => {
  const p = buildChordPrompt(60, "free", () => 0);
  assert.equal(p.rootNote, 52);
  assert.equal(p.quality, "major");
  assert.deepEqual(p.notes, TRIAD_INTERVALS.major.map((o) => 52 + o));
});

test("resolveDirection passes through fixed, randomizes 'both'", () => {
  assert.equal(resolveDirection("asc"), "asc");
  assert.equal(resolveDirection("desc"), "desc");
  assert.equal(resolveDirection("both", () => 0.2), "asc");
  assert.equal(resolveDirection("both", () => 0.8), "desc");
});

test("reproductionSemitones is magnitude of last two notes, null until two", () => {
  assert.equal(reproductionSemitones([60]), null);
  assert.equal(reproductionSemitones([]), null);
  assert.equal(reproductionSemitones([60, 67]), 7);
  assert.equal(reproductionSemitones([67, 60]), 7); // direction-free
});

test("scoreForStreak rewards longer streaks", () => {
  assert.equal(scoreForStreak(1), 100);
  assert.equal(scoreForStreak(2), 125);
  assert.equal(scoreForStreak(5), 200);
});

test("applyRoundResult updates counters immutably and completes the round", () => {
  const base = { id: 1, total: ROUND_LENGTH, index: 0, score: 0, correct: 0, streak: 0, bestStreak: 0, phase: "active" };

  const a = applyRoundResult(base, true);
  assert.equal(a.correct, 1);
  assert.equal(a.streak, 1);
  assert.equal(a.bestStreak, 1);
  assert.equal(a.score, 100);
  assert.equal(a.index, 1);
  assert.equal(a.phase, "active");
  assert.equal(base.index, 0); // input untouched

  const b = applyRoundResult(a, false);
  assert.equal(b.streak, 0);
  assert.equal(b.bestStreak, 1); // best preserved
  assert.equal(b.score, 100); // no points on a miss

  const last = applyRoundResult({ ...base, index: ROUND_LENGTH - 1 }, true);
  assert.equal(last.phase, "complete");
});

test("recordIntervalResult accumulates attempts and caps recent history", () => {
  let stats = recordIntervalResult(undefined, 6, false);
  assert.deepEqual(stats.byInterval["6"], { attempts: 1, correct: 0 });
  stats = recordIntervalResult(stats, 6, true);
  assert.deepEqual(stats.byInterval["6"], { attempts: 2, correct: 1 });
  assert.equal(stats.recent.length, 2);

  // Cap recent.
  let capped = { byInterval: {}, recent: [] };
  for (let i = 0; i < 60; i++) capped = recordIntervalResult(capped, 1, true, 50);
  assert.equal(capped.recent.length, 50);
});

test("computeWeakSpots surfaces low-accuracy intervals over the attempt floor", () => {
  const stats = {
    byInterval: {
      "6": { attempts: 5, correct: 1 }, // 20%
      "8": { attempts: 4, correct: 1 }, // 25%
      "7": { attempts: 10, correct: 10 }, // 100% — excluded
      "2": { attempts: 2, correct: 0 }, // too few attempts — excluded
    },
    recent: [],
  };
  const weak = computeWeakSpots(stats);
  assert.deepEqual(weak.map((w) => w.s), [6, 8]); // ascending by accuracy
  assert.equal(computeWeakSpots({ byInterval: {}, recent: [] }).length, 0);
});

test("minor mode: scale, key names, in-key checks, diatonic degrees", () => {
  assert.deepEqual(scaleForMode("minor"), MINOR_SCALE);
  assert.deepEqual(scaleForMode(), [0, 2, 4, 5, 7, 9, 11]);
  assert.equal(keyName(57, "minor"), "A minor");
  assert.equal(keyName(57), "A major");
  // A minor (tonic 57): A B C D E F G in key; C# (61) out, C (60) in.
  assert.equal(isInKey(60, 57, "minor"), true);
  assert.equal(isInKey(61, 57, "minor"), false);
  assert.deepEqual(diatonicDegreesForMode("minor"), MINOR_DIATONIC_DEGREES);
  assert.deepEqual(validDegreesForRoot(57, 57, "minor"), MINOR_DIATONIC_DEGREES);
  // Above A (57) in A minor: B C D E F G A => 59,60,62,64,65,67,69
  assert.deepEqual(inKeyNotesAbove(57, 57, "minor"), [59, 60, 62, 64, 65, 67, 69]);
});

test("chord registry covers triads and sevenths with display names", () => {
  assert.deepEqual(CHORD_INTERVALS.dominant7, [0, 4, 7, 10]);
  assert.deepEqual(CHORD_INTERVALS.augmented, [0, 4, 8]);
  assert.deepEqual(CHORD_INTERVALS.minor7flat5, [0, 3, 6, 10]);
  assert.ok(ALL_CHORD_QUALITIES.includes("diminished7"));
  assert.equal(chordDisplayName("dominant7"), "Dominant 7th");
  assert.equal(chordDisplayName("major"), "Major");
  assert.equal(chordDisplayName("mystery"), "mystery"); // graceful fallback
  // Every registered quality has a real display name (not the raw id).
  for (const q of ALL_CHORD_QUALITIES) assert.notEqual(chordDisplayName(q), q);
});

test("buildIntervalPrompt(tonic) anchors on the tonic and filters to in-key tops", () => {
  const p = buildIntervalPrompt({ pool: [5, 7, 12], rootMode: "tonic", keyTonic: 60 }, () => 0);
  assert.equal(p.rootNote, 60);
  assert.equal(p.semitones, 5);
  assert.equal(p.name, "Perfect 4th");
});

test("buildIntervalPrompt(roving) keeps both notes in the chosen key mode", () => {
  for (const r of [0, 0.3, 0.6, 0.95]) {
    const p = buildIntervalPrompt(
      { pool: [1, 2, 3, 4, 5], rootMode: "roving", keyTonic: 57, keyMode: "minor" },
      () => r,
    );
    assert.equal(isInKey(p.rootNote, 57, "minor"), true);
    assert.equal(isInKey(p.rootNote + p.semitones, 57, "minor"), true);
    assert.ok([1, 2, 3, 4, 5].includes(p.semitones));
  }
});

test("buildIntervalPrompt(chromatic) draws root in register and interval from pool", () => {
  const p = buildIntervalPrompt({ pool: [6], rootMode: "chromatic" }, () => 0);
  assert.equal(p.rootNote, 52);
  assert.equal(p.semitones, 6);
});

test("buildChordPromptFromPool draws root and quality from the pool", () => {
  const p = buildChordPromptFromPool(["dominant7", "major7"], seqRng([0, 0.9]));
  assert.equal(p.rootNote, 52);
  assert.equal(p.quality, "major7");
  assert.deepEqual(p.notes, [52, 56, 59, 63]);
  assert.equal(p.name, "Major 7th");
});

test("buildDiatonicChordPrompt: minor-key triads and major-key sevenths", () => {
  // A minor, degree 0 => i minor.
  const minorI = buildDiatonicChordPrompt(57, "minor", {}, () => 0);
  assert.equal(minorI.quality, "minor");
  assert.deepEqual(minorI.notes, [57, 60, 64]);

  // Degree index 1 in minor => ii diminished.
  const minorII = buildDiatonicChordPrompt(57, "minor", {}, () => 1 / 7 + 0.001);
  assert.equal(minorII.quality, MINOR_DIATONIC_TRIAD_QUALITIES[1]);

  // C major sevenths, degree 4 (index) => V7 dominant on G.
  const five = 4 / 7 + 0.001;
  const domSeven = buildDiatonicChordPrompt(60, "major", { sevenths: true }, () => five);
  assert.equal(domSeven.quality, DIATONIC_SEVENTH_QUALITIES[4]);
  assert.equal(domSeven.quality, "dominant7");
  assert.deepEqual(domSeven.notes, [67, 71, 74, 77]);
});

test("progression registry names match derived Roman numerals", () => {
  for (const prog of PROGRESSIONS) {
    const mode = prog.modes[0];
    const derived = prog.degrees.map((d) => romanNumeralForDegree(d, mode)).join("–");
    assert.equal(prog.name, derived, prog.id);
  }
});

test("romanNumeralForDegree cases by diatonic quality and mode", () => {
  assert.equal(romanNumeralForDegree(0, "major"), "I");
  assert.equal(romanNumeralForDegree(1, "major"), "ii");
  assert.equal(romanNumeralForDegree(6, "major"), "vii°");
  assert.equal(romanNumeralForDegree(0, "minor"), "i");
  assert.equal(romanNumeralForDegree(1, "minor"), "ii°");
  assert.equal(romanNumeralForDegree(2, "minor"), "III");
});

test("buildProgressionPrompt realizes diatonic chords in the key", () => {
  const p = buildProgressionPrompt(60, "major", ["I-IV-V-I"], () => 0);
  assert.equal(p.id, "I-IV-V-I");
  assert.equal(p.mode, "major");
  assert.deepEqual(p.chords.map((c) => c.root), [60, 65, 67, 60]);
  assert.deepEqual(p.chords[0].notes, [60, 64, 67]); // C major (I)
  assert.deepEqual(p.chords[1].notes, [65, 69, 72]); // F major (IV)
  assert.ok(p.chords.every((c) => c.notes.length === 3));
});

test("buildProgressionPrompt uses minor diatonic qualities in minor keys", () => {
  const p = buildProgressionPrompt(57, "minor", ["i-iv-v-i"], () => 0); // A minor
  assert.equal(p.chords[0].quality, "minor"); // i
  assert.deepEqual(p.chords[0].notes, [57, 60, 64]); // A minor triad
  assert.equal(p.chords[1].quality, "minor"); // iv
});

test("progression id helpers and mode filtering", () => {
  assert.equal(progressionName("ii-V-I"), "ii–V–I");
  assert.equal(progressionName("nope"), "nope"); // graceful fallback
  assert.ok(progressionById("I-IV-V-I"));
  assert.equal(progressionById("nope"), null);
  assert.ok(progressionsForMode("major").includes("I-IV-V-I"));
  assert.ok(!progressionsForMode("major").includes("i-iv-v-i"));
  assert.ok(progressionsForMode("minor").includes("i-iv-v-i"));
});

test("recordProgressionResult accumulates by id and caps recent", () => {
  let stats = recordProgressionResult(undefined, "ii-V-I", true);
  stats = recordProgressionResult(stats, "ii-V-I", false);
  assert.deepEqual(stats.byProgression["ii-V-I"], { attempts: 2, correct: 1 });
  assert.equal(stats.recent.length, 2);
});

test("buildChordFunctionPrompt builds the diatonic triad on the picked degree", () => {
  // C major, degree pool [0, 3, 4]: rng 0.4 -> index 1 -> IV on F.
  const p = buildChordFunctionPrompt({ keyTonic: 60, keyMode: "major", pool: [0, 3, 4] }, () => 0.4);
  assert.equal(p.degree, 3);
  assert.equal(p.name, "IV");
  assert.equal(p.quality, "major");
  assert.deepEqual(p.notes, [65, 69, 72]); // F major triad

  // A minor, degree 1 => ii diminished on B.
  const minor = buildChordFunctionPrompt({ keyTonic: 57, keyMode: "minor", pool: [1] }, () => 0);
  assert.equal(minor.name, "ii°");
  assert.equal(minor.quality, "diminished");
  assert.deepEqual(minor.notes, [59, 62, 65]);
});

test("buildChordFunctionPrompt biases toward weak degrees when given stats", () => {
  const pool = [0, 3, 4];
  // Uniform: rng 0.25 lands on the first entry (I)...
  assert.equal(buildChordFunctionPrompt({ keyTonic: 60, pool }, () => 0.25).degree, 0);
  // ...but stats keyed by Roman numeral steer the same roll to the weak V.
  const stats = {
    I: { attempts: 10, correct: 10 },
    IV: { attempts: 10, correct: 10 },
    V: { attempts: 10, correct: 1 },
  };
  assert.equal(buildChordFunctionPrompt({ keyTonic: 60, pool, stats }, () => 0.9).degree, 4);
  assert.equal(buildChordFunctionPrompt({ keyTonic: 60, pool, stats }, () => 0.4).degree, 4);
});

test("recordFunctionResult accumulates by Roman numeral and caps recent", () => {
  let stats = recordFunctionResult(undefined, "IV", true);
  stats = recordFunctionResult(stats, "IV", false);
  stats = recordFunctionResult(stats, "vii°", false);
  assert.deepEqual(stats.byFunction["IV"], { attempts: 2, correct: 1 });
  assert.deepEqual(stats.byFunction["vii°"], { attempts: 1, correct: 0 });
  assert.equal(stats.recent.length, 3);
});

test("weightForAccuracy: unseen full weight, mastered low, struggled high", () => {
  assert.equal(weightForAccuracy(undefined), 1);
  assert.equal(weightForAccuracy({ attempts: 0, correct: 0 }), 1);
  assert.ok(Math.abs(weightForAccuracy({ attempts: 4, correct: 4 }) - 0.3) < 1e-9); // floor
  assert.ok(weightForAccuracy({ attempts: 4, correct: 0 }) > 1); // struggled outweighs unseen
});

test("buildIntervalPrompt biases toward weak intervals when given stats", () => {
  // Uniform pick at rng 0.2 chooses the first (mastered) interval...
  assert.equal(buildIntervalPrompt({ pool: [3, 4], rootMode: "chromatic" }, () => 0.2).semitones, 3);
  // ...but inverse-accuracy weighting steers to the weak major 3rd.
  const stats = { "3": { attempts: 10, correct: 10 }, "4": { attempts: 10, correct: 0 } };
  assert.equal(buildIntervalPrompt({ pool: [3, 4], rootMode: "chromatic", stats }, () => 0.2).semitones, 4);
});

test("buildChordPromptFromPool biases toward weak qualities when given stats", () => {
  const stats = { major: { attempts: 10, correct: 10 }, minor: { attempts: 10, correct: 0 } };
  assert.equal(buildChordPromptFromPool(["major", "minor"], () => 0.2, stats).quality, "minor");
});

test("chord stats record and surface weak qualities", () => {
  let stats = recordChordResult(undefined, "diminished", false);
  stats = recordChordResult(stats, "diminished", false);
  stats = recordChordResult(stats, "diminished", true);
  assert.deepEqual(stats.byQuality.diminished, { attempts: 3, correct: 1 });
  const weak = computeChordWeakSpots(stats);
  assert.deepEqual(weak.map((w) => w.q), ["diminished"]);
});
