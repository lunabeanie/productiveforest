import { test } from "node:test";
import assert from "node:assert/strict";

import {
  TYPING_PP_PER_CHAR,
  ppForChars,
  wordsPerMinute,
  normalizePassage,
  splitTypedWords,
  analyzePassage,
  newlyCreditedWords,
  charStates,
} from "../src/typing/typing.js";
import { createGameState, earn, isForestComplete, PP_PER_MINUTE } from "../src/core/economy.js";
import { planNextStep, createForest, applyStep, wrappedDeltaX, WORLD_WIDTH } from "../src/core/forest.js";
import { addReadingContribution, summarizeContributions } from "../src/core/productivity.js";

// ── Scoring ──────────────────────────────────────────────────────────────────

test("normalizePassage collapses whitespace", () => {
  assert.equal(normalizePassage("  Tell me,\n O muse,   of that  "), "Tell me, O muse, of that");
});

test("a space typed early stays inside the word as a typo", () => {
  assert.deepEqual(splitTypedWords("d g", ["dog", "ran"]), ["d g"]);
  assert.deepEqual(splitTypedWords("dog ran", ["dog", "ran"]), ["dog", "ran"]);
});

test("analyzePassage marks finished words right or wrong", () => {
  const a = analyzePassage("the cat sat", "The cat sat down");
  assert.equal(a.correctWords, 3 - 1, "'sat' is not finished until a space follows (not the last word)");
  assert.equal(a.words[0].correct, true, "case-insensitive by default");
  assert.equal(a.words[2].finished, false);
  assert.equal(a.complete, false);

  const wrong = analyzePassage("teh cat ", "The cat sat");
  assert.equal(wrong.words[0].correct, false);
  assert.equal(wrong.errorWords, 1);
  assert.equal(wrong.correctWords, 1);
});

test("strict mode is case-sensitive", () => {
  const a = analyzePassage("the ", "The cat", { strict: true });
  assert.equal(a.words[0].correct, false);
});

test("the last word finishes without a trailing space", () => {
  const a = analyzePassage("sing to me", "Sing to me");
  assert.equal(a.complete, true);
  assert.equal(a.correctWords, 3);
});

test("newlyCreditedWords credits each correct word once, with its space", () => {
  const target = "Sing to me";
  const credited = new Set();
  let fresh = newlyCreditedWords(analyzePassage("sing ", target), credited);
  assert.deepEqual(fresh.map((w) => [w.word, w.chars]), [["Sing", 5]]);
  fresh.forEach((w) => credited.add(w.index));

  // Backspacing and retyping an already-credited word never credits it again.
  fresh = newlyCreditedWords(analyzePassage("sing ", target), credited);
  assert.equal(fresh.length, 0);

  fresh = newlyCreditedWords(analyzePassage("sing to me", target), credited);
  assert.deepEqual(fresh.map((w) => [w.word, w.chars]), [["to", 3], ["me", 2]], "last word has no space");
});

test("a typo is credited once it's fixed and the word is finished", () => {
  const target = "wine dark sea";
  const credited = new Set();
  assert.equal(newlyCreditedWords(analyzePassage("wien ", target), credited).length, 0);
  const fresh = newlyCreditedWords(analyzePassage("wine ", target), credited);
  assert.equal(fresh.length, 1);
});

test("charStates lines up 1:1 with the passage", () => {
  const target = "ab cd";
  assert.deepEqual(charStates("", target), ["cur", "rem", "rem", "rem", "rem"]);
  assert.deepEqual(charStates("ax", target), ["ok", "err", "cur", "rem", "rem"]);
  assert.deepEqual(charStates("ab c", target), ["ok", "ok", "ok", "ok", "cur"]);
  // Word ended early (space after typing at least its length is required, so
  // a long-enough wrong word ends it): "ab" done, "cd" untouched.
  assert.equal(charStates("abc", target)[1], "err", "over-long word marks its last char wrong");
  assert.equal(charStates("ab c", target).length, normalizePassage(target).length);
});

// ── Economy ──────────────────────────────────────────────────────────────────

test("typing rate is roughly a focus minute per minute at ~40 WPM", () => {
  assert.equal(ppForChars(10), 10 * TYPING_PP_PER_CHAR);
  assert.equal(ppForChars(-3), 0);
  const ppPerMinuteAt40Wpm = ppForChars(40 * 5);
  assert.ok(ppPerMinuteAt40Wpm > PP_PER_MINUTE * 0.75 && ppPerMinuteAt40Wpm < PP_PER_MINUTE * 1.5);
});

test("wordsPerMinute uses 5 chars per word", () => {
  assert.equal(wordsPerMinute(250, 60000), 50);
  assert.equal(wordsPerMinute(0, 1000), 0);
  assert.equal(wordsPerMinute(100, 0), 0);
});

test("a forest can be completed by typing alone", () => {
  let state = createGameState(7);
  let words = 0;
  while (!isForestComplete(state) && words < 20000) {
    state = earn(state, ppForChars(6), { maxSteps: 4, focus: { x: 0, halfWidth: 300 } });
    words++;
  }
  assert.ok(isForestComplete(state), "focus must never stop a forest from finishing");
  assert.ok(words > 300 && words < 3000, `took ${words} words`);
});

// ── Focused growth ───────────────────────────────────────────────────────────

test("wrappedDeltaX takes the short way around the ring", () => {
  assert.equal(wrappedDeltaX(10, 0), 10);
  assert.equal(wrappedDeltaX(WORLD_WIDTH / 2 - 10, -WORLD_WIDTH / 2 + 10), -20);
});

test("focus biases growth toward the visible slice", () => {
  const focus = { x: 600, halfWidth: 300 };
  let forest = createForest(123);
  forest = applyStep(forest, planNextStep(forest)); // the founding sapling
  let inView = 0;
  let total = 0;
  for (let i = 0; i < 60; i++) {
    const step = planNextStep(forest, { focus });
    if (step.kind === "none") break;
    const plotIndex = step.kind === "plant" ? step.plot : forest.entities.find((e) => e.id === step.id).plot;
    if (Math.abs(wrappedDeltaX(forest.plots[plotIndex].x, focus.x)) <= focus.halfWidth) inView++;
    total++;
    forest = applyStep(forest, step);
  }
  assert.ok(inView / total > 0.9, `${inView}/${total} steps landed in view`);
});

test("no focus leaves growth planning unchanged", () => {
  const forest = createForest(99);
  assert.deepEqual(planNextStep(forest), planNextStep(forest, {}));
  assert.deepEqual(planNextStep(forest), planNextStep(forest, { focus: null }));
});

// ── Reading history ──────────────────────────────────────────────────────────

test("addReadingContribution groups by work and tracks sections and words", () => {
  let c = { focusPP: 0, domains: [], tasks: [] };
  c = addReadingContribution(c, { title: "The Odyssey", section: "Book I", source: "wikisource", pp: 3, words: 1 });
  c = addReadingContribution(c, { title: "The Odyssey", section: "Book I", pp: 2, words: 1 });
  c = addReadingContribution(c, { title: "The Odyssey", section: "Book II", pp: 4, words: 2 });
  c = addReadingContribution(c, { title: "Octopus", pp: 1, words: 1 });
  assert.equal(c.reading.length, 2);
  const odyssey = c.reading.find((r) => r.title === "The Odyssey");
  assert.deepEqual(odyssey.sections, ["Book I", "Book II"]);
  assert.equal(odyssey.pp, 9);
  assert.equal(odyssey.words, 4);
  assert.equal(odyssey.source, "wikisource");

  const summary = summarizeContributions(c);
  assert.equal(summary.readingPP, 10);
  assert.equal(summary.readingWords, 5);
  assert.equal(summary.totalPP, 10);
  assert.equal(summary.hasProductivity, true);
  assert.equal(summary.readingEntries[0].label, "The Odyssey");
});

test("older contribution records without reading still summarize", () => {
  const summary = summarizeContributions({ focusPP: 96, domains: [], tasks: [] });
  assert.equal(summary.readingPP, 0);
  assert.deepEqual(summary.readingEntries, []);
});
