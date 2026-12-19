// Typing rules — how typed text is scored against a passage and turned into
// forest growth. Ported from Starlight Meadow's prose engine.
//
// PURE: no DOM, no chrome.*, no Date. The typing panel feeds it strings and
// renders what comes back; the service worker only ever sees "this many correct
// characters from this reading".

import { PP_PER_MINUTE } from '../core/economy.js';

// PP earned per correctly typed character (the space after a word counts too).
// At 0.5, ~40 WPM (~200 chars/min) earns ~100 PP/min — about the same as a
// minute of focus time (PP_PER_MINUTE = 96) — and one forest takes roughly
// 700–1,400 words. Tune here; everything downstream derives from it.
export const TYPING_PP_PER_CHAR = 0.5;

// Upper bound on growth steps spent immediately for one credited word. Average
// step costs ~1.4–1.8 PP, so a typical word (~3 PP) lands ~2 visible steps;
// the cap only matters for very long words. Leftover PP stays banked and drips.
export const TYPING_STEPS_PER_WORD = 4;

export function ppForChars(chars) {
  const n = Number(chars);
  return Number.isFinite(n) && n > 0 ? n * TYPING_PP_PER_CHAR : 0;
}

// Equivalent focus-minutes for a number of typed characters (for display).
export function typingMinutesEquivalent(chars) {
  return ppForChars(chars) / PP_PER_MINUTE;
}

export function wordsPerMinute(chars, elapsedMs) {
  if (!(elapsedMs > 0) || !(chars > 0)) return 0;
  return (chars / 5) / (elapsedMs / 60000);
}

// Collapse whitespace so a passage is a clean single-spaced line of words.
export function normalizePassage(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

function same(a, b, strict) {
  return strict ? a === b : a.toLowerCase() === b.toLowerCase();
}

// Splits typed prose into per-word chunks aligned to the target words. A Space
// only ends a word once you've typed at least that word's length; a Space typed
// earlier stays INSIDE the word as an ordinary wrong character (e.g. "d g" for
// "dog" marks the "o" as a typo) instead of skipping ahead to the next word.
export function splitTypedWords(typed, targetWords) {
  const words = [];
  let cur = '';
  for (let i = 0; i < typed.length; i++) {
    const ch = typed[i];
    const w = words.length;
    if (ch === ' ' && (w >= targetWords.length || cur.length >= targetWords[w].length)) {
      words.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  words.push(cur);
  return words;
}

// Score `typed` against `target`.
// Returns {
//   words: [{ index, target, typed, finished, correct }],
//   complete,        // every word typed and the last one finished
//   correctWords,    // finished + exactly right
//   errorWords,      // finished + wrong
// }
// A word is finished when a later word has begun (a Space ended it), or when it
// is the passage's last word and has been typed to full length — so the final
// word never needs a trailing space.
export function analyzePassage(typed, target, { strict = false } = {}) {
  const targetWords = normalizePassage(target).split(' ').filter(Boolean);
  const typedWords = splitTypedWords(String(typed ?? ''), targetWords);
  const words = [];
  let correctWords = 0;
  let errorWords = 0;

  for (let i = 0; i < targetWords.length; i++) {
    const t = targetWords[i];
    const has = i < typedWords.length;
    const u = has ? typedWords[i] : '';
    const isLast = i === targetWords.length - 1;
    const finished = has && (i < typedWords.length - 1 || (isLast && u.length >= t.length));
    const correct = finished && u.length === t.length && same(u, t, strict);
    if (finished && correct) correctWords++;
    else if (finished) errorWords++;
    words.push({ index: i, target: t, typed: u, finished, correct });
  }

  const lastWord = words[words.length - 1];
  const complete = words.length > 0 && lastWord.finished;
  return { words, complete, correctWords, errorWords };
}

// Words that just became creditable: finished, correct, and not already in
// `credited` (a Set of word indices). Each comes with the characters it is worth
// — the word plus its trailing space (the passage's last word has none). Fixing
// a typo and finishing the word again credits it then; backspacing over an
// already-credited word never credits it twice.
export function newlyCreditedWords(analysis, credited = new Set()) {
  const out = [];
  const last = analysis.words.length - 1;
  for (const w of analysis.words) {
    if (!w.correct || credited.has(w.index)) continue;
    out.push({ index: w.index, word: w.target, chars: w.target.length + (w.index < last ? 1 : 0) });
  }
  return out;
}

// Per-character render states for the target passage:
//   'ok'   typed and right        'err'  typed and wrong
//   'miss' skipped (word ended early)
//   'cur'  the next character to type
//   'rem'  not reached yet
// Spaces between words get their own entry (state of the space slot), so the
// array lines up 1:1 with the normalized target string.
export function charStates(typed, target, { strict = false } = {}) {
  const text = normalizePassage(target);
  const targetWords = text.split(' ').filter(Boolean);
  const typedWords = splitTypedWords(String(typed ?? ''), targetWords);
  const lastTyped = typedWords.length - 1;
  const states = [];

  for (let w = 0; w < targetWords.length; w++) {
    const t = targetWords[w];
    const u = w < typedWords.length ? typedWords[w] : null;
    const ended = u != null && w < lastTyped;
    for (let j = 0; j < t.length; j++) {
      if (u == null) states.push('rem');
      else if (j < u.length) {
        // An over-long word marks its last character wrong so the error shows.
        const overflow = j === t.length - 1 && u.length > t.length;
        states.push(!overflow && same(u[j], t[j], strict) ? 'ok' : 'err');
      } else if (ended) states.push('miss');
      else if (w === lastTyped && j === u.length) states.push('cur');
      else states.push('rem');
    }
    if (w < targetWords.length - 1) {
      // The space after word w: done once word w+1 has begun.
      if (ended) states.push('ok');
      else if (u != null && w === lastTyped && u.length >= t.length) states.push('cur');
      else states.push('rem');
    }
  }
  return states;
}
