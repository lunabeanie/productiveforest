import { createSynth, INSTRUMENTS } from "../midi/synth.js";
import {
  DEVICE_CHANGE,
  NOTE_OFF,
  NOTE_ON,
  getDevices,
  initMidi,
  noteName,
  off as midiOff,
  on as midiOn,
} from "../midi/midi.js";
import {
  CHORD_QUALITY_NAMES,
  LEVELS,
  ROUND_LENGTH,
  applyRoundResult,
  buildChordPrompt,
  buildPrompt,
  computeChordWeakSpots,
  computeWeakSpots,
  keyName,
  mcPoolForLevel,
  nameForSemitones,
  recordChordResult,
  recordIntervalResult,
  reproductionSemitones,
  resolveDirection,
} from "../eartraining/eartraining.js";

const EARTRAINING_STATS_KEY = "productive-forest:eartraining";
const CHORD_STATS_KEY = "productive-forest:eartraining:chords";
// Shared key so the battle instrument picker and MIDI window always use the same voice.
export const BATTLE_INSTRUMENT_KEY = "productive-forest:battle-instrument";

const IS_WHITE_KEY = [true, false, true, false, true, true, false, true, false, true, false, true];
const NUM_WHITE_KEYS = 52;
const WK_W = 12;
const WK_H = 64;
const BK_W = 7;
const BK_H = 40;

const PIANO_KEYS = (() => {
  let whiteIndex = 0;
  const keys = [];
  for (let note = 21; note <= 108; note++) {
    const isWhite = IS_WHITE_KEY[note % 12];
    keys.push({ note, isWhite, wIdx: isWhite ? whiteIndex++ : -1 });
  }
  for (let index = 0; index < keys.length; index++) {
    if (!keys[index].isWhite) keys[index].wIdx = keys[index - 1].wIdx + 1;
  }
  return keys;
})();

function safeLoadStats(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function safeSaveStats(key, stats) {
  try {
    localStorage.setItem(key, JSON.stringify(stats));
  } catch {
    // localStorage can be unavailable in hardened browser contexts.
  }
}

function drawPiano(canvas, pressed) {
  if (!canvas) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const frame = 7;
  const foot = 10;
  const width = NUM_WHITE_KEYS * WK_W + 1;
  const height = frame + WK_H + foot;
  const keyY = frame;

  canvas.width = width * dpr;
  canvas.height = height * dpr;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const g = canvas.getContext("2d");
  g.scale(dpr, dpr);
  g.imageSmoothingEnabled = false;

  g.fillStyle = "#0a1a0d";
  g.fillRect(0, 0, width, height);

  g.fillStyle = "#2e1a08";
  g.fillRect(0, 0, width, frame);
  g.fillStyle = "#6a4820";
  g.fillRect(0, 0, width, 1);
  g.fillStyle = "#4a2e10";
  g.fillRect(0, 1, width, 2);
  g.fillStyle = "#180c04";
  g.fillRect(0, frame - 1, width, 1);

  for (const key of PIANO_KEYS) {
    if (!key.isWhite) continue;
    const x = key.wIdx * WK_W;
    const isPressed = pressed.has(key.note);

    if (isPressed) {
      g.fillStyle = "#2f8038";
      g.fillRect(x + 1, keyY + 1, WK_W - 1, WK_H - 1);
      g.fillStyle = "#46a850";
      g.fillRect(x + 1, keyY + 1, WK_W - 1, 5);
      g.fillStyle = "#3a9a48";
      g.fillRect(x + 1, keyY + 6, 1, WK_H - 11);
      g.fillStyle = "#1e5628";
      g.fillRect(x + 1, keyY + WK_H - 5, WK_W - 1, 5);
    } else {
      g.fillStyle = "#d8c898";
      g.fillRect(x + 1, keyY + 1, WK_W - 1, WK_H - 1);
      g.fillStyle = "#ede4bc";
      g.fillRect(x + 1, keyY + 1, WK_W - 1, 5);
      g.fillStyle = "#c8b888";
      g.fillRect(x + 1, keyY + 6, 1, WK_H - 11);
      g.fillStyle = "#b8a070";
      g.fillRect(x + 1, keyY + WK_H - 5, WK_W - 1, 5);
    }

    g.fillStyle = "#2a1e0a";
    g.fillRect(x, keyY + 1, 1, WK_H);
  }

  g.fillStyle = "#2a1e0a";
  g.fillRect(NUM_WHITE_KEYS * WK_W, keyY + 1, 1, WK_H);
  g.fillRect(0, keyY, width, 1);
  g.fillRect(0, keyY + WK_H, width, 1);

  for (const key of PIANO_KEYS) {
    if (!key.isWhite || key.note % 12 !== 0) continue;
    const x = key.wIdx * WK_W;
    const bright = key.note === 60;
    const dx = x + Math.floor(WK_W / 2) - 1;
    const dy = keyY + WK_H + 3;
    g.fillStyle = bright ? "#5a9040" : "#2e4018";
    g.fillRect(dx, dy, 3, 3);
    if (bright) {
      g.fillStyle = "#82c060";
      g.fillRect(dx, dy, 2, 1);
    }
  }

  for (const key of PIANO_KEYS) {
    if (key.isWhite) continue;
    const x = key.wIdx * WK_W - Math.floor(BK_W / 2);
    const isPressed = pressed.has(key.note);

    g.fillStyle = isPressed ? "#246a34" : "#150f04";
    g.fillRect(x, keyY + 1, BK_W, BK_H);
    g.fillStyle = isPressed ? "#3a9a50" : "#3a2e14";
    g.fillRect(x + 1, keyY + 1, BK_W - 2, 3);
    g.fillStyle = isPressed ? "#2e8040" : "#221a08";
    g.fillRect(x, keyY + 1, 1, BK_H);
    g.fillStyle = isPressed ? "#1e5628" : "#1a1408";
    g.fillRect(x + 1, keyY + BK_H - 3, BK_W - 2, 2);
    g.fillStyle = isPressed ? "#246a34" : "#150f04";
    g.fillRect(x + 2, keyY + BK_H - 1, BK_W - 4, 1);
  }

  g.fillStyle = "#2a1e0a";
  for (const key of PIANO_KEYS) {
    if (!key.isWhite) continue;
    g.fillRect(key.wIdx * WK_W, keyY + 1, 1, BK_H + 2);
  }
  g.fillRect(NUM_WHITE_KEYS * WK_W, keyY + 1, 1, BK_H + 2);
}

function pianoNoteAtEvent(canvas, event) {
  const frame = 7;
  const keyY = frame;
  const width = NUM_WHITE_KEYS * WK_W + 1;
  const height = frame + WK_H + 10;
  const rect = canvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) * (width / rect.width);
  const y = (event.clientY - rect.top) * (height / rect.height);
  if (y < keyY || y > keyY + WK_H) return null;

  if (y <= keyY + 1 + BK_H) {
    for (const key of PIANO_KEYS) {
      if (key.isWhite) continue;
      const bx = key.wIdx * WK_W - Math.floor(BK_W / 2);
      if (x >= bx && x < bx + BK_W) return key.note;
    }
  }

  const whiteIndex = Math.floor(x / WK_W);
  const key = PIANO_KEYS.find((candidate) => candidate.isWhite && candidate.wIdx === whiteIndex);
  return key ? key.note : null;
}

export function createEarTrainingPanel({ elements }) {
  let synth = null;
  let midiReady = false;
  let midiNotesAttached = false;
  const pressedNotes = new Set();
  // Load persisted instrument; fall back to the first in the list (woodwind).
  let currentInstrument = (() => {
    try {
      const saved = localStorage.getItem(BATTLE_INSTRUMENT_KEY);
      return INSTRUMENTS.includes(saved) ? saved : INSTRUMENTS[0];
    } catch { return INSTRUMENTS[0]; }
  })();

  let drill = null;
  let round = null;
  let trainPlayback = "melodic";
  let currentLevel = LEVELS[0];
  let primerEnabled = true;
  let answerMode = "reproduce";
  let trainDirection = "asc";
  let exerciseType = "intervals";
  let chordLevel = "diatonic";
  let mouseNote = null;

  function loadEarStats() {
    const stats = safeLoadStats(EARTRAINING_STATS_KEY, { byInterval: {}, recent: [] });
    return { byInterval: stats.byInterval || {}, recent: stats.recent || [] };
  }

  function saveEarStats(stats) {
    safeSaveStats(EARTRAINING_STATS_KEY, stats);
  }

  function loadChordStats() {
    const stats = safeLoadStats(CHORD_STATS_KEY, { byQuality: {}, recent: [] });
    return { byQuality: stats.byQuality || {}, recent: stats.recent || [] };
  }

  function saveChordStats(stats) {
    safeSaveStats(CHORD_STATS_KEY, stats);
  }

  function setTrainStatus(text) {
    if (elements.status) elements.status.textContent = text;
  }

  function ensureSynth() {
    if (!synth) synth = createSynth();
    synth.setVolume?.(Number(elements.volume?.value ?? 70) / 100);
    synth.resume();
    return synth;
  }

  function stopAudio() {
    synth?.allNotesOff?.();
  }

  // Set the active instrument for both the MIDI window and battle playback.
  // Persists the choice so both UIs are consistent across sessions.
  function setInstrument(name) {
    if (!INSTRUMENTS.includes(name)) return;
    currentInstrument = name;
    try { localStorage.setItem(BATTLE_INSTRUMENT_KEY, name); } catch {}
    elements.instrumentButtons.forEach((button) => {
      button.classList.toggle("active", button.dataset.inst === name);
    });
  }

  function prewarmAudio() {
    if (!synth) synth = createSynth();
    synth.prewarm?.();
  }

  function playTone(note, whenMs = 0, durMs = 500) {
    setTimeout(() => {
      if (!synth) return;
      synth.noteOn(note, 100, currentInstrument);
      setTimeout(() => synth?.noteOff(note), durMs);
    }, whenMs);
  }

  function playPrimer(keyTonic, mode = "major") {
    if (!synth) return 0;
    synth.resume();
    const chordMs = 480;
    const gap = 40;
    // I–IV–V–I, or i–iv–V–i with the harmonic-minor V in minor keys.
    const triads = mode === "minor"
      ? [
        [0, 3, 7],
        [5, 8, 12],
        [7, 11, 14],
        [0, 3, 7],
      ]
      : [
        [0, 4, 7],
        [5, 9, 12],
        [7, 11, 14],
        [0, 4, 7],
      ];
    triads.forEach((triad, index) => {
      const when = index * (chordMs + gap);
      for (const offset of triad) playTone(keyTonic + offset, when, chordMs);
    });
    return triads.length * (chordMs + gap);
  }

  function updateMidiDeviceInfo() {
    const devices = getDevices();
    elements.deviceInfo.textContent = devices.length
      ? devices.map((device) => device.name || "Unknown device").join(", ")
      : "No MIDI keyboard detected";
  }

  function renderWeakSpots(stats = loadEarStats()) {
    if (!elements.stats) return;
    const weak = computeWeakSpots(stats);
    elements.stats.textContent = weak.length
      ? `Weak: ${weak.map((item) => `${nameForSemitones(item.s)} ${Math.round(item.acc * 100)}%`).join(" | ")}`
      : "";
  }

  function renderChordWeakSpots(stats = loadChordStats()) {
    if (!elements.stats) return;
    const weak = computeChordWeakSpots(stats);
    elements.stats.textContent = weak.length
      ? `Weak: ${weak.map((item) => `${item.q} ${Math.round(item.acc * 100)}%`).join(" | ")}`
      : "";
  }

  function updateEarStats(semitones, correct) {
    const stats = recordIntervalResult(loadEarStats(), semitones, correct);
    saveEarStats(stats);
    renderWeakSpots(stats);
  }

  function updateChordStats(quality, correct) {
    const stats = recordChordResult(loadChordStats(), quality, correct);
    saveChordStats(stats);
    renderChordWeakSpots(stats);
  }

  function renderTrainScore() {
    if (!elements.score) return;
    if (!round) {
      elements.score.textContent = "";
      return;
    }
    const context = round.level.keyContext ? `Key: ${keyName(round.keyTonic)}` : "Free";
    const promptNumber = Math.min(round.index + 1, round.total);
    const where = round.phase === "complete" ? "Round complete" : `Prompt ${promptNumber}/${round.total}`;
    const levelLabel = round.level.id === "chord" ? "Chords" : `L${round.level.id} ${round.level.name}`;
    elements.score.textContent =
      `${levelLabel} | ${context} | ${where} | Score ${round.score} | Streak ${round.streak}`;
  }

  function setMcButtonsDisabled(disabled) {
    if (!elements.mc) return;
    elements.mc.querySelectorAll(".midi-train-mc-btn").forEach((button) => {
      button.disabled = disabled;
    });
  }

  function showMcButtons(level) {
    if (!elements.mc) return;
    if (!level || answerMode !== "name") {
      elements.mc.hidden = true;
      elements.mc.innerHTML = "";
      return;
    }
    elements.mc.hidden = false;
    elements.mc.innerHTML = "";
    for (const semitones of mcPoolForLevel(level)) {
      const button = document.createElement("button");
      button.className = "midi-train-btn midi-train-mc-btn";
      button.type = "button";
      button.textContent = nameForSemitones(semitones);
      button.dataset.semitones = String(semitones);
      button.addEventListener("click", () => handleMcAnswer(semitones));
      elements.mc.appendChild(button);
    }
  }

  function showChordMcButtons() {
    if (!elements.mc) return;
    elements.mc.hidden = false;
    elements.mc.innerHTML = "";
    for (const quality of CHORD_QUALITY_NAMES) {
      const button = document.createElement("button");
      button.className = "midi-train-btn midi-train-mc-btn";
      button.type = "button";
      button.textContent = quality.charAt(0).toUpperCase() + quality.slice(1);
      button.dataset.quality = quality;
      button.addEventListener("click", () => handleChordMcAnswer(quality));
      elements.mc.appendChild(button);
    }
  }

  function playDrill() {
    if (!drill || !synth) return;
    synth.resume();
    const low = drill.rootNote;
    const high = drill.rootNote + drill.semitones;
    if (trainPlayback === "harmonic") {
      playTone(low, 0, 900);
      playTone(high, 0, 900);
    } else if (drill.direction === "desc") {
      playTone(high, 0, 550);
      playTone(low, 650, 600);
    } else {
      playTone(low, 0, 550);
      playTone(high, 650, 600);
    }
  }

  function playChordDrill() {
    if (!drill || !synth) return;
    synth.resume();
    const ordered = drill.direction === "desc" ? [...drill.notes].reverse() : [...drill.notes];
    if (trainPlayback === "harmonic") {
      for (const note of ordered) playTone(note, 0, 900);
    } else {
      ordered.forEach((note, index) => playTone(note, index * 220, 600));
    }
  }

  function handleNoteOn({ note, velocity }) {
    pressedNotes.add(note);
    synth?.noteOn(note, velocity, currentInstrument);
    drawPiano(elements.piano, pressedNotes);
    recordAnswerNote(note);
  }

  function handleNoteOff({ note }) {
    pressedNotes.delete(note);
    synth?.noteOff(note);
    drawPiano(elements.piano, pressedNotes);
  }

  function handleMcAnswer(semitones) {
    if (answerMode !== "name") return;
    if (!round || round.phase !== "active") return;
    if (!drill || drill.phase !== "listening") return;
    gradePrompt(semitones);
  }

  function handleChordMcAnswer(quality) {
    if (!round || round.phase !== "active") return;
    if (!drill || drill.phase !== "listening") return;
    gradeChordPrompt(quality);
  }

  function gradeChordPrompt(selectedQuality) {
    if (!round || round.phase !== "active") return;
    if (!drill || drill.phase !== "listening") return;

    drill.phase = "answered";
    setMcButtonsDisabled(true);

    const correct = selectedQuality === drill.quality;
    updateChordStats(drill.quality, correct);

    const result = correct
      ? `Correct: ${drill.name}.`
      : `Miss: you said ${selectedQuality}. It was ${drill.quality}.`;

    round = applyRoundResult(round, correct);
    renderTrainScore();

    if (round.phase === "complete") {
      renderTrainScore();
      showMcButtons(null);
      setTrainStatus(
        `${result} Round complete: ${round.correct}/${round.total} correct, ` +
        `best streak ${round.bestStreak}, score ${round.score}. Start Round to play again.`,
      );
      return;
    }

    const roundId = round.id;
    setTrainStatus(`${result} Next chord...`);
    setTimeout(() => {
      if (round && round.id === roundId && round.phase === "active") nextChordPrompt();
    }, 1300);
  }

  function nextChordPrompt() {
    if (!round || round.phase !== "active") return;
    const direction = resolveDirection(trainDirection);
    drill = { ...buildChordPrompt(round.keyTonic, chordLevel), phase: "listening", answer: [], direction };
    showChordMcButtons();
    setMcButtonsDisabled(true);
    const roundId = round.id;
    const playMs = trainPlayback === "harmonic" ? 1100 : 1300;
    setTimeout(() => {
      if (round && round.id === roundId && drill && drill.phase === "listening") {
        setMcButtonsDisabled(false);
      }
    }, playMs);
    setTrainStatus("Listen, then name the chord quality.");
    renderTrainScore();
    playChordDrill();
  }

  function startChordRound() {
    ensureSynth();
    const keyTonic = 52 + Math.floor(Math.random() * 13);
    round = {
      id: (round?.id ?? 0) + 1,
      keyTonic,
      level: { id: "chord", name: "Chords", keyContext: chordLevel === "diatonic", blurb: "" },
      total: ROUND_LENGTH,
      index: 0,
      score: 0,
      correct: 0,
      streak: 0,
      bestStreak: 0,
      phase: "active",
    };

    if (chordLevel === "diatonic" && primerEnabled) {
      const delay = playPrimer(keyTonic) + 250;
      renderTrainScore();
      setTrainStatus("Establishing the key...");
      const roundId = round.id;
      setTimeout(() => {
        if (round && round.id === roundId && round.phase === "active") nextChordPrompt();
      }, delay);
    } else {
      nextChordPrompt();
    }
  }

  function startRound() {
    if (exerciseType === "chords") {
      startChordRound();
      return;
    }

    ensureSynth();
    const keyTonic = 52 + Math.floor(Math.random() * 13);
    round = {
      id: (round?.id ?? 0) + 1,
      keyTonic,
      level: currentLevel,
      total: ROUND_LENGTH,
      index: 0,
      score: 0,
      correct: 0,
      streak: 0,
      bestStreak: 0,
      phase: "active",
    };

    if (round.level.keyContext && primerEnabled) {
      const delay = playPrimer(keyTonic) + 250;
      renderTrainScore();
      setTrainStatus("Establishing the key...");
      const roundId = round.id;
      setTimeout(() => {
        if (round && round.id === roundId && round.phase === "active") nextPrompt();
      }, delay);
    } else {
      nextPrompt();
    }
  }

  function nextPrompt() {
    if (!round || round.phase !== "active") return;
    const direction = resolveDirection(trainDirection);
    drill = { ...buildPrompt(round.level, round.keyTonic), phase: "listening", answer: [], direction };
    if (elements.lockin) elements.lockin.disabled = true;

    if (answerMode === "name") {
      showMcButtons(round.level);
      setMcButtonsDisabled(true);
      const roundId = round.id;
      const playMs = trainPlayback === "harmonic" ? 1100 : 1400;
      setTimeout(() => {
        if (round && round.id === roundId && drill && drill.phase === "listening") {
          setMcButtonsDisabled(false);
        }
      }, playMs);
      setTrainStatus("Listen, then name the interval.");
    } else {
      showMcButtons(null);
      setTrainStatus("Listen, then explore the keys and lock in your two notes.");
    }

    renderTrainScore();
    playDrill();
  }

  function recordAnswerNote(note) {
    if (exerciseType !== "intervals") return;
    if (answerMode !== "reproduce") return;
    if (!round || round.phase !== "active") return;
    if (!drill || drill.phase !== "listening") return;
    drill.answer.push(note);
    if (drill.answer.length > 2) drill.answer.shift();
    updatePendingAnswer();
  }

  function updatePendingAnswer() {
    if (!round || round.phase !== "active" || !drill || drill.phase !== "listening") return;
    const answer = drill.answer;
    if (elements.lockin) elements.lockin.disabled = answer.length < 2;
    if (answer.length === 0) {
      setTrainStatus("Explore the keys, then play your two notes: low, then high.");
    } else if (answer.length === 1) {
      setTrainStatus(`Your answer so far: ${noteName(answer[0])}. Play the second note.`);
    } else {
      setTrainStatus(`Your answer: ${noteName(answer[0])} -> ${noteName(answer[1])}. Lock it in, or keep exploring.`);
    }
  }

  function gradePrompt(selectedSemitones) {
    if (exerciseType !== "intervals") return;
    if (!round || round.phase !== "active") return;
    if (!drill || drill.phase !== "listening") return;

    let played;
    if (answerMode === "name") {
      played = selectedSemitones;
    } else {
      played = reproductionSemitones(drill.answer);
      if (played === null) return;
    }

    drill.phase = "answered";
    if (elements.lockin) elements.lockin.disabled = true;
    setMcButtonsDisabled(true);

    const correct = played === drill.semitones;
    updateEarStats(drill.semitones, correct);

    const result = correct
      ? `Correct: ${drill.name}.`
      : `Miss: you ${answerMode === "name" ? "said" : "played"} ${nameForSemitones(played)}. It was ${drill.name}.`;

    round = applyRoundResult(round, correct);
    renderTrainScore();

    if (round.phase === "complete") {
      renderTrainScore();
      showMcButtons(null);
      setTrainStatus(
        `${result} Round complete: ${round.correct}/${round.total} correct, ` +
        `best streak ${round.bestStreak}, score ${round.score}. Start Round to play again.`,
      );
      return;
    }

    const roundId = round.id;
    setTrainStatus(`${result} Next interval...`);
    setTimeout(() => {
      if (round && round.id === roundId && round.phase === "active") nextPrompt();
    }, 1300);
  }

  function setTrainPlayback(mode) {
    trainPlayback = mode;
    elements.modeHarmonic?.classList.toggle("active", mode === "harmonic");
    elements.modeMelodic?.classList.toggle("active", mode === "melodic");
  }

  function setLevel(id) {
    const level = LEVELS.find((candidate) => candidate.id === id);
    if (!level) return;
    currentLevel = level;
    elements.levelButtons.forEach((button) => {
      button.classList.toggle("active", Number(button.dataset.level) === id);
    });
    setTrainStatus(`Level ${level.id}: ${level.blurb} Press "Start Round" to begin.`);
  }

  function setAnswerMode(mode) {
    if (exerciseType !== "intervals") return;
    answerMode = mode;
    elements.answerModeButtons.forEach((button) => {
      button.classList.toggle("active", button.dataset.answerMode === mode);
    });
    if (mode === "name") {
      if (round && round.phase === "active" && drill && drill.phase === "listening") {
        showMcButtons(round.level);
      }
    } else {
      showMcButtons(null);
    }
  }

  function setTrainDirection(direction) {
    trainDirection = direction;
    elements.directionButtons.forEach((button) => {
      button.classList.toggle("active", button.dataset.direction === direction);
    });
  }

  function setExerciseType(type) {
    exerciseType = type;
    const isChords = type === "chords";
    if (elements.intervalLevelGroup) elements.intervalLevelGroup.hidden = isChords;
    if (elements.chordLevelGroup) elements.chordLevelGroup.hidden = !isChords;
    if (elements.answerModeGroup) elements.answerModeGroup.hidden = isChords;
    if (elements.lockin) elements.lockin.hidden = isChords;
    elements.exerciseIntervals?.classList.toggle("active", !isChords);
    elements.exerciseChords?.classList.toggle("active", isChords);

    round = null;
    drill = null;
    showMcButtons(null);
    renderTrainScore();
    if (isChords) renderChordWeakSpots(loadChordStats());
    else renderWeakSpots(loadEarStats());

    const hint = isChords
      ? "Chord quality training. Press \"Start Round\" to begin."
      : "Interval training. Press \"Start Round\" to begin.";
    setTrainStatus(hint);
  }

  function setChordLevel(level) {
    chordLevel = level;
    elements.chordLevelButtons.forEach((button) => {
      button.classList.toggle("active", button.dataset.chordLevel === level);
    });
  }

  function attachMidiNoteListeners() {
    if (midiNotesAttached) return;
    midiOn(NOTE_ON, handleNoteOn);
    midiOn(NOTE_OFF, handleNoteOff);
    midiNotesAttached = true;
  }

  function detachMidiNoteListeners() {
    if (!midiNotesAttached) return;
    midiOff(NOTE_ON, handleNoteOn);
    midiOff(NOTE_OFF, handleNoteOff);
    midiNotesAttached = false;
  }

  async function open() {
    elements.overlay.hidden = false;

    if (!midiReady) {
      try {
        await initMidi();
        midiReady = true;
        midiOn(DEVICE_CHANGE, updateMidiDeviceInfo);
      } catch (error) {
        const denied = /denied|security/i.test(error.message);
        elements.deviceInfo.textContent = denied
          ? "MIDI access denied: allow it in browser settings"
          : "Web MIDI not supported in this browser";
      }
    }

    if (midiReady) updateMidiDeviceInfo();
    ensureSynth();
    attachMidiNoteListeners();

    drill = null;
    showMcButtons(null);
    setTrainStatus('Press "Start Round" to begin.');
    if (exerciseType === "chords") renderChordWeakSpots(loadChordStats());
    else renderWeakSpots(loadEarStats());

    requestAnimationFrame(() => drawPiano(elements.piano, pressedNotes));
  }

  function close() {
    detachMidiNoteListeners();
    pressedNotes.clear();
    mouseNote = null;
    drill = null;
    showMcButtons(null);
    stopAudio();
    elements.overlay.hidden = true;
    drawPiano(elements.piano, pressedNotes);
  }

  function isOpen() {
    return !elements.overlay.hidden;
  }

  elements.openButton?.addEventListener("click", open);
  elements.closeButton?.addEventListener("click", close);
  elements.overlay?.addEventListener("click", (event) => {
    if (event.target === elements.overlay) close();
  });
  elements.volume?.addEventListener("input", () => {
    synth?.setVolume(Number(elements.volume.value) / 100);
  });
  elements.instrumentButtons.forEach((button) => {
    button.addEventListener("click", () => {
      const instrument = button.dataset.inst;
      if (!INSTRUMENTS.includes(instrument)) return;
      setInstrument(instrument);
      stopAudio();
    });
  });
  // Sync MIDI window buttons to the loaded (possibly persisted) instrument.
  elements.instrumentButtons.forEach((button) => {
    button.classList.toggle("active", button.dataset.inst === currentInstrument);
  });

  elements.modeHarmonic?.addEventListener("click", () => setTrainPlayback("harmonic"));
  elements.modeMelodic?.addEventListener("click", () => setTrainPlayback("melodic"));
  elements.levelButtons.forEach((button) => {
    button.addEventListener("click", () => setLevel(Number(button.dataset.level)));
  });
  elements.answerModeButtons.forEach((button) => {
    button.addEventListener("click", () => setAnswerMode(button.dataset.answerMode));
  });
  elements.directionButtons.forEach((button) => {
    button.addEventListener("click", () => setTrainDirection(button.dataset.direction));
  });
  elements.primer?.addEventListener("click", () => {
    primerEnabled = !primerEnabled;
    elements.primer.classList.toggle("active", primerEnabled);
    elements.primer.textContent = `Primer: ${primerEnabled ? "on" : "off"}`;
  });
  elements.key?.addEventListener("click", () => {
    ensureSynth();
    const tonic = round?.level.keyContext ? round.keyTonic : 52 + Math.floor(Math.random() * 13);
    playPrimer(tonic);
  });
  elements.exerciseIntervals?.addEventListener("click", () => setExerciseType("intervals"));
  elements.exerciseChords?.addEventListener("click", () => setExerciseType("chords"));
  elements.chordLevelButtons.forEach((button) => {
    button.addEventListener("click", () => setChordLevel(button.dataset.chordLevel));
  });
  elements.newRound?.addEventListener("click", startRound);
  elements.replay?.addEventListener("click", () => {
    if (!drill) return;
    if (exerciseType === "chords") playChordDrill();
    else playDrill();
  });
  elements.lockin?.addEventListener("click", () => {
    if (round?.phase === "active" && drill?.phase === "listening") gradePrompt();
  });
  elements.piano?.addEventListener("pointerdown", (event) => {
    const note = pianoNoteAtEvent(elements.piano, event);
    if (note == null) return;
    event.preventDefault();
    mouseNote = note;
    handleNoteOn({ note, velocity: 100 });
    elements.piano.setPointerCapture?.(event.pointerId);
  });
  elements.piano?.addEventListener("pointerup", () => {
    if (mouseNote == null) return;
    handleNoteOff({ note: mouseNote });
    mouseNote = null;
  });
  elements.piano?.addEventListener("pointercancel", () => {
    if (mouseNote == null) return;
    handleNoteOff({ note: mouseNote });
    mouseNote = null;
  });

  setTrainPlayback(trainPlayback);
  setAnswerMode(answerMode);
  setTrainDirection(trainDirection);
  setChordLevel(chordLevel);
  setExerciseType(exerciseType);

  return {
    open,
    close,
    isOpen,
    ensureSynth,
    stopAudio,
    prewarmAudio,
    playTone,
    playPrimer,
    setInstrument,
  };
}
