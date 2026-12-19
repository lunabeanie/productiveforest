import { test } from "node:test";
import assert from "node:assert/strict";

import {
  JOURNEY_LEVELS,
  JOURNEY_STAGES,
  buildJourneyDrill,
  defaultJourneyProgress,
  drillChoices,
  enemyCountForLevel,
  firstUnclearedLevelId,
  isLevelCleared,
  isLevelUnlocked,
  keyContextForLevel,
  levelById,
  levelIndexById,
  nextLevelId,
  normalizeJourneyProgress,
  recordJourneyResult,
  stageById,
  starsForResult,
} from "../src/eartraining/curriculum.js";
import { CHORD_INTERVALS, isInKey, progressionById } from "../src/eartraining/eartraining.js";

// A deterministic rng replaying the given values, then repeating the last.
function seqRng(values) {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}

test("ladder integrity: unique ids, known stages, well-formed drills", () => {
  const ids = new Set();
  for (const level of JOURNEY_LEVELS) {
    assert.ok(!ids.has(level.id), `duplicate level id ${level.id}`);
    ids.add(level.id);
    assert.ok(stageById(level.stage), `unknown stage ${level.stage} on ${level.id}`);
    assert.ok(level.name && level.blurb);
    const d = level.drill;
    assert.ok(["intervals", "chords", "mixed", "progression", "function"].includes(d.type));
    if (d.type === "intervals") assert.ok(Array.isArray(d.pool) && d.pool.length >= 2);
    if (d.type === "chords" && d.chordMode === "pool") {
      for (const q of d.pool) assert.ok(CHORD_INTERVALS[q], `unknown chord quality ${q}`);
    }
    if (d.type === "function") {
      assert.ok(Array.isArray(d.pool) && d.pool.length >= 2);
      assert.ok(d.pool.every((deg) => Number.isInteger(deg) && deg >= 0 && deg <= 6),
        `bad degree pool on ${level.id}`);
      assert.ok(d.keyContext, `function level ${level.id} needs key context`);
    }
    if (d.type === "progression") {
      assert.ok(Array.isArray(d.pool) && d.pool.length >= 2);
      for (const id of d.pool) {
        const prog = progressionById(id);
        assert.ok(prog, `unknown progression ${id}`);
        assert.ok(prog.modes.includes(d.keyMode), `${id} not valid in ${d.keyMode}`);
      }
    }
  }
  // Every stage has at least one level, and enemy counts are sane.
  for (const stage of JOURNEY_STAGES) {
    assert.ok(JOURNEY_LEVELS.some((l) => l.stage === stage.id), `empty stage ${stage.id}`);
    assert.ok(stage.enemies >= 1 && stage.enemies <= 5);
  }
});

test("lookups: levelById/levelIndexById/nextLevelId/enemyCountForLevel", () => {
  const first = JOURNEY_LEVELS[0];
  assert.equal(levelById(first.id), first);
  assert.equal(levelById("nope"), null);
  assert.equal(levelIndexById(first.id), 0);
  assert.equal(nextLevelId(first.id), JOURNEY_LEVELS[1].id);
  assert.equal(nextLevelId(JOURNEY_LEVELS[JOURNEY_LEVELS.length - 1].id), null);
  assert.equal(enemyCountForLevel(first), stageById(first.stage).enemies);
});

test("unlock chain: only the frontier is reachable", () => {
  const progress = defaultJourneyProgress();
  assert.equal(isLevelUnlocked(progress, JOURNEY_LEVELS[0].id), true);
  assert.equal(isLevelUnlocked(progress, JOURNEY_LEVELS[1].id), false);

  const afterWin = recordJourneyResult(progress, JOURNEY_LEVELS[0].id, { won: true, correct: 8, total: 8 });
  assert.equal(isLevelCleared(afterWin, JOURNEY_LEVELS[0].id), true);
  assert.equal(isLevelUnlocked(afterWin, JOURNEY_LEVELS[1].id), true);
  assert.equal(isLevelUnlocked(afterWin, JOURNEY_LEVELS[2].id), false);
  assert.equal(afterWin.current, JOURNEY_LEVELS[1].id);
});

test("starsForResult grades accuracy, zero on a loss", () => {
  assert.equal(starsForResult(false, 10, 10), 0);
  assert.equal(starsForResult(true, 9, 10), 3);
  assert.equal(starsForResult(true, 7, 10), 2);
  assert.equal(starsForResult(true, 3, 10), 1);
  assert.equal(starsForResult(true, 0, 0), 1); // win with no drills still clears
});

test("recordJourneyResult keeps best stars/accuracy and counts clears; losses are no-ops", () => {
  const id = JOURNEY_LEVELS[0].id;
  let progress = defaultJourneyProgress();

  progress = recordJourneyResult(progress, id, { won: true, correct: 7, total: 10 });
  assert.equal(progress.levels[id].stars, 2);
  assert.equal(progress.levels[id].clears, 1);

  // A worse replay never downgrades.
  progress = recordJourneyResult(progress, id, { won: true, correct: 1, total: 10 });
  assert.equal(progress.levels[id].stars, 2);
  assert.equal(progress.levels[id].bestAccuracy, 0.7);
  assert.equal(progress.levels[id].clears, 2);

  // A better replay upgrades.
  progress = recordJourneyResult(progress, id, { won: true, correct: 10, total: 10 });
  assert.equal(progress.levels[id].stars, 3);

  // Losses record nothing.
  const afterLoss = recordJourneyResult(progress, JOURNEY_LEVELS[1].id, { won: false, correct: 9, total: 10 });
  assert.equal(afterLoss.levels[JOURNEY_LEVELS[1].id], undefined);
});

test("normalizeJourneyProgress repairs junk and locked current", () => {
  assert.deepEqual(normalizeJourneyProgress(null), defaultJourneyProgress());
  assert.deepEqual(normalizeJourneyProgress("garbage"), defaultJourneyProgress());

  const repaired = normalizeJourneyProgress({
    current: JOURNEY_LEVELS[5].id, // locked — nothing cleared
    levels: { nope: { stars: 3 }, [JOURNEY_LEVELS[0].id]: { stars: 99, bestAccuracy: 7, clears: -2 } },
  });
  // clears was clamped to 0, so the first level is NOT cleared and the
  // frontier (and repaired current) is the first level.
  assert.equal(isLevelCleared(repaired, JOURNEY_LEVELS[0].id), false);
  assert.equal(repaired.current, JOURNEY_LEVELS[0].id);
  assert.equal(repaired.current, firstUnclearedLevelId(repaired));
  assert.equal(repaired.levels.nope, undefined);
  assert.equal(repaired.levels[JOURNEY_LEVELS[0].id].stars, 3);
  assert.equal(repaired.levels[JOURNEY_LEVELS[0].id].bestAccuracy, 1);
});

test("drillChoices: interval levels offer their pool, chord levels their qualities", () => {
  const homeBase = levelById("first-steps-1");
  const choices = drillChoices(homeBase.drill);
  assert.equal(choices.kind, "intervals");
  assert.deepEqual(choices.values, [5, 7, 12]);
  assert.deepEqual(choices.labels, ["Perfect 4th", "Perfect 5th", "Octave"]);

  const triads = drillChoices(levelById("triads-2").drill);
  assert.equal(triads.kind, "chords");
  assert.deepEqual(triads.values, ["major", "minor", "diminished"]);

  const sevenths = drillChoices(levelById("seventh-chords-3").drill);
  assert.deepEqual(sevenths.values, ["major7", "minor7", "dominant7", "minor7flat5"]);
});

test("buildJourneyDrill: tonic interval level anchors on the key tonic", () => {
  const drill = buildJourneyDrill(levelById("first-steps-1"), 60, () => 0);
  assert.equal(drill.kind, "intervals");
  assert.equal(drill.prompt.rootNote, 60);
  assert.ok([5, 7, 12].includes(drill.prompt.semitones));
  assert.deepEqual(drill.choices.values, [5, 7, 12]);
});

test("buildJourneyDrill: minor-key roving level keeps both notes in the minor key", () => {
  const level = levelById("minor-keys-2");
  for (const r of [0, 0.25, 0.5, 0.75, 0.999]) {
    const drill = buildJourneyDrill(level, 57, () => r); // A minor
    assert.equal(isInKey(drill.prompt.rootNote, 57, "minor"), true);
    assert.equal(isInKey(drill.prompt.rootNote + drill.prompt.semitones, 57, "minor"), true);
  }
});

test("buildJourneyDrill: chord pool level builds notes from the registry", () => {
  const drill = buildJourneyDrill(levelById("seventh-chords-1"), 60, () => 0);
  assert.equal(drill.kind, "chords");
  assert.equal(drill.prompt.quality, "major");
  assert.deepEqual(drill.prompt.notes, [52, 56, 59]);
  assert.deepEqual(drill.choices.values, ["major", "dominant7"]);
});

test("buildJourneyDrill: mixed level branches on rng", () => {
  const level = levelById("grand-mix-2");
  const chords = buildJourneyDrill(level, 60, seqRng([0.1, 0.5, 0.5]));
  assert.equal(chords.kind, "chords");
  const intervals = buildJourneyDrill(level, 60, seqRng([0.9, 0.5, 0.5]));
  assert.equal(intervals.kind, "intervals");
});

test("progression levels build a chord sequence with Roman-numeral choices", () => {
  const drill = buildJourneyDrill(levelById("progressions-1"), 60, () => 0);
  assert.equal(drill.kind, "progressions");
  assert.ok(Array.isArray(drill.prompt.chords) && drill.prompt.chords.length >= 3);
  assert.deepEqual(drill.choices.values, ["I-IV-V-I", "ii-V-I", "I-V-vi-IV"]);
  assert.ok(drill.choices.labels.every((l) => l.includes("–"))); // en-dash separated
  // Each chord is realized as actual notes.
  assert.ok(drill.prompt.chords.every((c) => Array.isArray(c.notes) && c.notes.length >= 3));
});

test("function levels build an in-key chord with Roman-numeral choices", () => {
  // The Pillars: I/IV/V in a major key. rng 0 picks the first pool entry (I).
  const drill = buildJourneyDrill(levelById("functions-1"), 60, () => 0);
  assert.equal(drill.kind, "functions");
  assert.equal(drill.prompt.degree, 0);
  assert.equal(drill.prompt.name, "I");
  assert.deepEqual(drill.prompt.notes, [60, 64, 67]); // C major triad on the tonic
  assert.deepEqual(drill.choices.values, [0, 3, 4]);
  assert.deepEqual(drill.choices.labels, ["I", "IV", "V"]);

  // Minor-key level labels use minor-mode numerals.
  const minor = drillChoices(levelById("functions-4").drill);
  assert.deepEqual(minor.labels, ["i", "ii°", "III", "iv", "v", "VI", "VII"]);
});

test("function drills bias toward weak degrees when given stats", () => {
  const level = levelById("functions-1"); // pool [0, 3, 4] => I, IV, V
  // Uniform: rng 0.2 lands on the first entry (I)...
  assert.equal(buildJourneyDrill(level, 60, () => 0.2).prompt.degree, 0);
  // ...but with I and V mastered and IV weak, the same roll steers to IV.
  const stats = { functions: {
    I: { attempts: 10, correct: 10 },
    IV: { attempts: 10, correct: 0 },
    V: { attempts: 10, correct: 10 },
  } };
  assert.equal(buildJourneyDrill(level, 60, () => 0.2, stats).prompt.degree, 3);
});

test("function levels carry key context for the primer", () => {
  assert.deepEqual(keyContextForLevel(levelById("functions-1")), { keyContext: true, keyMode: "major" });
  assert.deepEqual(keyContextForLevel(levelById("functions-4")), { keyContext: true, keyMode: "minor" });
});

test("progression levels carry the right key context for the primer", () => {
  assert.deepEqual(keyContextForLevel(levelById("progressions-1")), { keyContext: true, keyMode: "major" });
  assert.deepEqual(keyContextForLevel(levelById("progressions-3")), { keyContext: true, keyMode: "minor" });
});

test("buildJourneyDrill biases interval picks toward weak spots when given stats", () => {
  const level = levelById("shades-of-minor-2"); // chromatic pool [3, 4]
  // rng 0.2 over a uniform pick lands on the mastered minor 3rd...
  assert.equal(buildJourneyDrill(level, 60, () => 0.2).prompt.semitones, 3);
  // ...but with stats showing the major 3rd is weak, the weight steers to it.
  const stats = { intervals: { "3": { attempts: 8, correct: 8 }, "4": { attempts: 8, correct: 0 } } };
  assert.equal(buildJourneyDrill(level, 60, () => 0.2, stats).prompt.semitones, 4);
});

test("keyContextForLevel reports primer need and key mode", () => {
  assert.deepEqual(keyContextForLevel(levelById("first-steps-1")), { keyContext: true, keyMode: "major" });
  assert.deepEqual(keyContextForLevel(levelById("minor-keys-1")), { keyContext: true, keyMode: "minor" });
  assert.deepEqual(keyContextForLevel(levelById("shades-of-minor-1")), { keyContext: false, keyMode: "major" });
  assert.deepEqual(keyContextForLevel(levelById("grand-mix-2")), { keyContext: false, keyMode: "major" });
});
