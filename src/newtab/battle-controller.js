import {
  actionCountFor,
  attackTargetPoolFor,
  battleOutcome,
  buildBattleEnemyTypes,
  createBattle,
  pickBounceTarget,
  pickRandomBounceTarget,
  pickRandomLiving,
  pickRandomTargetableWithReplacement,
  pickRandomUnitsWithReplacement,
  pickRandomTargetable,
} from "../battle/battle.js";
import {
  aoeConfigForSkill,
  bigPokeConfigForSkill,
  bounceConfigForSkill,
  chainConfigForSkill,
  chainDamageForHit,
  getSkill,
  isPureDamageSkill,
  isRangedSkill,
  isSwiftSkill,
  multiTargetConfigForSkill,
  pickActiveSkill,
  postHitDebuffConfigForSkill,
  randomDebuffConfigForSkill,
  resolveSkillHeal,
  resolveSkillAttack,
  runPassiveTrigger,
  skillDamage,
  skillEffectApplications,
  swindleConfigForSkill,
  supportConfigForSkill,
} from "../battle/skills.js";
import {
  applyStatus,
  clearRoundEnd,
  clearSideTurnEnd,
  consumeStack,
  getStatusEffect,
  removeStatus,
  stacksOf,
} from "../battle/statusEffects.js";
import { INSTRUMENTS } from "../midi/synth.js";
import {
  CHORD_QUALITY_NAMES,
  LEVELS,
  buildChordPrompt,
  buildPrompt,
  chordDisplayName,
  keyName,
  mcPoolForLevel,
  nameForSemitones,
  recordChordResult,
  recordFunctionResult,
  recordIntervalResult,
  recordProgressionResult,
} from "../eartraining/eartraining.js";
import {
  JOURNEY_LEVELS,
  buildJourneyDrill,
  enemyCountForLevel,
  isLevelUnlocked,
  keyContextForLevel,
  levelById,
  levelIndexById,
  nextLevelId,
  normalizeJourneyProgress,
  recordJourneyResult,
  stageById,
  starsForResult,
} from "../eartraining/curriculum.js";

// Journey progress + shared weak-spot stats live in localStorage (viewer-side
// only — never game state). The stats keys are the same ones the ear-training
// panel writes, so battle drills feed the same weak-spot readout.
const JOURNEY_PROGRESS_KEY = "productive-forest:eartraining:journey";
const EARTRAINING_STATS_KEY = "productive-forest:eartraining";
const CHORD_STATS_KEY = "productive-forest:eartraining:chords";
const PROGRESSION_STATS_KEY = "productive-forest:eartraining:progressions";
const FUNCTION_STATS_KEY = "productive-forest:eartraining:functions";
// Shared instrument key with the MIDI window — both pickers read/write the same value.
const BATTLE_INSTRUMENT_KEY = "productive-forest:battle-instrument";
// Default readable pause for one announcement.
const ANNOUNCE_MS = 600;

function safeLoad(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function safeSave(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // localStorage can be unavailable in hardened browser contexts.
  }
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function randomLiving(units) {
  return pickRandomLiving(units);
}

function randomTargetable(units) {
  return pickRandomTargetable(units);
}

function randomLivingWithReplacement(units, count) {
  return pickRandomUnitsWithReplacement(units, count);
}

function randomTargetableWithReplacement(units, count) {
  return pickRandomTargetableWithReplacement(units, count);
}

export function createBattleController({
  elements,
  renderer,
  getPartyCreatures,
  displayName,
  ensureSynth,
  stopAudio,
  playTone,
  playPrimer,
  setInstrument,
}) {
  let battle = null;
  let battleId = 0;
  // Battle mode — remembered across battles so the player's last choice is
  // there when they open a new fight. 'journey' is the progression mode and
  // the default; 'free' is the pick-your-own toggles; 'auto' skips drills (Normal mode).
  let battleMode = "journey";
  // Last Ear Training sub-choice, so clicking "Ear Training" restores the previous pick.
  let lastEarTrainingMode = "journey";
  let earTrainingIntervals = true;  // free play: quiz intervals
  let earTrainingChords = false;    // free play: quiz chords
  // Journey state: persisted progress plus the level highlighted in the picker.
  let journeyProgress = normalizeJourneyProgress(safeLoad(JOURNEY_PROGRESS_KEY, null));
  let journeySelectedId = journeyProgress.current;
  let pendingNextLevelId = null; // set on a journey win for the Next Level button
  // Instrument for drill playback — shared with the MIDI window via localStorage.
  let battleInstrument = (() => {
    try {
      const saved = localStorage.getItem(BATTLE_INSTRUMENT_KEY);
      return INSTRUMENTS.includes(saved) ? saved : INSTRUMENTS[0];
    } catch { return INSTRUMENTS[0]; }
  })();

  function saveJourneyProgress() {
    safeSave(JOURNEY_PROGRESS_KEY, journeyProgress);
  }

  // ---- Announce + pause (the one definition of "X happened — let it read") --
  //
  // Every named beat in the flow (effect applied, effect consumed, passive
  // activating, counter, dodge) goes through `announce`: a color-coded name
  // float over the unit, an optional log line, and a pause so the player can
  // read it. Events discovered inside the renderer's *synchronous* impact
  // callbacks are queued with `queueAnnounce` and replayed one-by-one by
  // `flushAnnouncements` once the ability's animation has resolved.

  // A flow pause between beats.
  function pause(ms) {
    return ms > 0 ? wait(ms) : Promise.resolve();
  }

  // Float color by status-effect kind; passives use their own gold tone.
  function toneFor(kind) {
    if (kind === "buff" || kind === "debuff" || kind === "status") return kind;
    return "neutral";
  }

  // Semantic aura colors keyed by role.
  const AURA = {
    attack:   '#5ab8f5', // blue  — acting on your own turn
    counter:  '#f5e55a', // yellow — counter-passive reacting
    negative: '#f55a5a', // red   — negative condition activating/consuming
    positive: '#5af58e', // green — positive condition activating (future use)
    passive:  '#b85af5', // purple — non-counter passive triggering
  };

  // Show `label` over a unit, optionally log, then pause. Returns false when
  // the battle ended/changed mid-pause so callers can bail.
  // Optional `aura` CSS color: flashed on for the duration then cleared.
  async function announce(unitId, label, { tone = "neutral", log = null, ms = ANNOUNCE_MS, aura = null } = {}) {
    if (!battle) return false;
    const id = battle.id;
    if (aura) renderer.battle.setAura(unitId, aura);
    renderer.battle.showActionText(unitId, label, tone);
    if (log) addBattleLog(log);
    await pause(ms);
    if (aura) renderer.battle.setAura(unitId, null);
    return Boolean(battle) && battle.id === id;
  }

  let pendingAnnouncements = [];

  function queueAnnounce(unitId, label, opts = {}) {
    pendingAnnouncements.push({ unitId, label, opts });
  }

  function clearAnnouncements() {
    pendingAnnouncements = [];
  }

  // Replay queued announcements in order. Safe to call with an empty queue.
  async function flushAnnouncements(battleIdAtStart) {
    while (pendingAnnouncements.length > 0) {
      if (!battle || battle.id !== battleIdAtStart) {
        clearAnnouncements();
        return false;
      }
      const next = pendingAnnouncements.shift();
      await announce(next.unitId, next.label, next.opts);
    }
    return Boolean(battle) && battle.id === battleIdAtStart;
  }

  // Record one drill answer into the shared weak-spot stats (same keys the
  // ear-training panel uses, so practice accumulates across both).
  function recordDrillStats(exercise, drill, correct) {
    if (exercise === "progressions") {
      const stats = recordProgressionResult(safeLoad(PROGRESSION_STATS_KEY, { byProgression: {}, recent: [] }), drill.id, correct);
      safeSave(PROGRESSION_STATS_KEY, stats);
    } else if (exercise === "functions") {
      const stats = recordFunctionResult(safeLoad(FUNCTION_STATS_KEY, { byFunction: {}, recent: [] }), drill.name, correct);
      safeSave(FUNCTION_STATS_KEY, stats);
    } else if (exercise === "chords") {
      const stats = recordChordResult(safeLoad(CHORD_STATS_KEY, { byQuality: {}, recent: [] }), drill.quality, correct);
      safeSave(CHORD_STATS_KEY, stats);
    } else {
      const stats = recordIntervalResult(safeLoad(EARTRAINING_STATS_KEY, { byInterval: {}, recent: [] }), drill.semitones, correct);
      safeSave(EARTRAINING_STATS_KEY, stats);
    }
  }

  // The weak-spot stat maps that bias journey drill picks toward what the
  // player misses (intervals by semitone, free chords by quality, chord
  // functions by Roman numeral).
  function loadDrillStats() {
    return {
      intervals: safeLoad(EARTRAINING_STATS_KEY, { byInterval: {} }).byInterval ?? {},
      chords: safeLoad(CHORD_STATS_KEY, { byQuality: {} }).byQuality ?? {},
      functions: safeLoad(FUNCTION_STATS_KEY, { byFunction: {} }).byFunction ?? {},
    };
  }

  function startRendererForParty(party, enemyCount) {
    const enemyTypes = buildBattleEnemyTypes(enemyCount ?? Math.max(2, party.length));
    renderer.battle.start({ allyCreatureIds: party.map((creature) => creature.id), enemyTypes });
  }

  function open() {
    const party = getPartyCreatures();
    if (party.length === 0) return;
    startRendererForParty(party);
    elements.bar.hidden = false;
    startBattle();
  }

  function close() {
    battle = null;
    battleId++;
    clearAnnouncements();
    renderer.battle.end();
    elements.bar.hidden = true;
    elements.feedback.hidden = true;
    stopAudio();
  }

  function startBattle() {
    battleId++;
    clearAnnouncements();
    const id = battleId;
    const party = getPartyCreatures();
    if (party.length === 0) {
      close();
      return;
    }

    const enemies = renderer.battle.listEnemies();
    battle = createBattle({ id, partyCreatures: party, enemies, displayName });
    // exercise is set in startReadyBattle once the player confirms options.

    for (const unit of [...battle.allies, ...battle.enemies]) {
      renderer.battle.setHp(unit.id, unit.hp, unit.maxHp);
    }

    elements.result.hidden = true;
    elements.controls.hidden = false;
    clearBattleLog();
    addBattleLog("Choose Start when you're ready.");
    beginBattleReady();
  }

  function addBattleLog(message) {
    if (!battle) return;
    battle.log.push(message);

    const p = document.createElement("p");
    p.textContent = message;
    elements.log.appendChild(p);
    while (elements.log.children.length > 20) elements.log.removeChild(elements.log.firstChild);
    elements.log.scrollTop = elements.log.scrollHeight;
  }

  function clearBattleLog() {
    elements.log.innerHTML = "";
  }

  function setBattlePhaseLabel(text) {
    elements.phaseLabel.textContent = text;
  }

  function showBattleStartButton(visible) {
    elements.start.hidden = !visible;
  }

  function renderInstrumentPicker() {
    if (!elements.instBtns) return;
    elements.instBtns.forEach((button) => {
      button.classList.toggle("is-selected", button.dataset.inst === battleInstrument);
    });
  }

  function showBattleAudioButtons(visible) {
    elements.replay.hidden = !visible;
    elements.replayTogether.hidden = !visible;
    elements.key.hidden = !visible;
    if (elements.instrumentPicker) elements.instrumentPicker.hidden = !visible;
  }

  function showBattleOptions(visible) {
    elements.options.hidden = !visible;
  }

  function readyPhaseLabelForMode() {
    if (battleMode === "auto") return "Normal mode — press Start to begin!";
    if (battleMode === "free") return "Ear Training — choose your drill mix, then press Start.";
    return "Ear Training — pick a level, then press Start.";
  }

  function renderJourneyPicker() {
    const level = levelById(journeySelectedId) ?? JOURNEY_LEVELS[0];
    journeySelectedId = level.id;
    const index = levelIndexById(level.id);
    const stage = stageById(level.stage);
    const entry = journeyProgress.levels[level.id];
    const stars = entry?.stars ?? 0;

    elements.journeyStage.textContent = `${stage.name} — Level ${index + 1}/${JOURNEY_LEVELS.length}`;
    elements.journeyName.textContent = level.name;
    elements.journeyStars.textContent = "★".repeat(stars) + "☆".repeat(3 - stars);
    elements.journeyBlurb.textContent = level.blurb;

    const next = nextLevelId(level.id);
    elements.journeyPrev.disabled = index <= 0;
    elements.journeyNext.disabled = !next || !isLevelUnlocked(journeyProgress, next);
  }

  function renderBattleOptions() {
    const isNormal = battleMode === "auto";
    elements.modeNormal.classList.toggle("is-selected", isNormal);
    elements.modeEarTraining.classList.toggle("is-selected", !isNormal);
    elements.earTrainingSubmenu.hidden = isNormal;
    elements.modeFree.classList.toggle("is-selected", battleMode === "free");
    elements.modeJourney.classList.toggle("is-selected", battleMode === "journey");
    elements.earModes.hidden = battleMode !== "free";
    elements.journey.hidden = battleMode !== "journey";
    elements.exIntervals.classList.toggle("is-selected", earTrainingIntervals);
    elements.exChords.classList.toggle("is-selected", earTrainingChords);
    elements.earError.hidden = true;
    if (battleMode === "journey") renderJourneyPicker();
  }

  function setBattleMode(mode) {
    if (!battle || battle.phase !== "ready") return;
    battleMode = mode;
    setBattlePhaseLabel(readyPhaseLabelForMode());
    renderBattleOptions();
  }

  function stepJourneyLevel(delta) {
    if (!battle || battle.phase !== "ready") return;
    const index = levelIndexById(journeySelectedId);
    const target = JOURNEY_LEVELS[index + delta];
    if (!target || !isLevelUnlocked(journeyProgress, target.id)) return;
    journeySelectedId = target.id;
    renderJourneyPicker();
  }

  function toggleIntervals() {
    if (!battle || battle.phase !== "ready") return;
    earTrainingIntervals = !earTrainingIntervals;
    renderBattleOptions();
  }

  function toggleChords() {
    if (!battle || battle.phase !== "ready") return;
    earTrainingChords = !earTrainingChords;
    renderBattleOptions();
  }

  async function showBattleFeedback(correct, correctName) {
    const feedback = elements.feedback;
    feedback.className = `battle-feedback ${correct ? "correct" : "wrong"}`;
    feedback.innerHTML = "";

    const headline = document.createElement("div");
    headline.className = "battle-feedback__headline";
    headline.textContent = correct ? "Correct!" : "Wrong!";
    feedback.appendChild(headline);

    if (!correct && correctName) {
      const answer = document.createElement("div");
      answer.className = "battle-feedback__answer";
      answer.textContent = correctName;
      feedback.appendChild(answer);
    }

    feedback.hidden = false;
    await wait(correct ? 700 : 1150);
    feedback.hidden = true;
  }

  function hideChoiceButtons() {
    elements.mc.hidden = true;
  }

  // Render the answer buttons for the current drill. `values` are what gets
  // graded (semitone numbers or quality ids); `labels` are what the player reads.
  function showChoiceButtons({ values, labels }) {
    elements.mc.hidden = false;
    elements.mc.innerHTML = "";
    values.forEach((value, index) => {
      const button = document.createElement("button");
      button.className = "battle-btn battle-mc-btn";
      button.type = "button";
      button.textContent = labels[index];
      button.addEventListener("click", () => handleBattleAnswer(value));
      elements.mc.appendChild(button);
    });
  }

  // Free-play answer pools (journey levels carry their own pools).
  function freeIntervalChoices() {
    const values = mcPoolForLevel(LEVELS[0]);
    return { values, labels: values.map(nameForSemitones) };
  }

  function freeChordChoices() {
    return {
      values: [...CHORD_QUALITY_NAMES],
      labels: CHORD_QUALITY_NAMES.map((quality) => quality[0].toUpperCase() + quality.slice(1)),
    };
  }

  function setBattleMcDisabled(disabled) {
    elements.mc.querySelectorAll(".battle-mc-btn").forEach((button) => {
      button.disabled = disabled;
    });
  }

  function handleBattleAnswer(answer) {
    if (!battle || battle.phase !== "awaiting") return;
    if (!battle.drill || battle.drill.phase !== "listening") return;
    gradeBattlePrompt(answer);
  }

  function beginBattleReady() {
    if (!battle) return;
    battle.phase = "ready";
    battle.turn = null;
    setBattlePhaseLabel(readyPhaseLabelForMode());
    renderBattleOptions();
    showBattleOptions(true);
    showBattleStartButton(true);
    hideChoiceButtons();
    showBattleAudioButtons(false);
  }

  function startReadyBattle() {
    if (!battle || battle.phase !== "ready") return;

    if (battleMode === "journey") {
      startJourneyBattle(journeySelectedId);
      return;
    }

    // Free play with no drill type selected → show error, block start.
    if (battleMode === "free" && !earTrainingIntervals && !earTrainingChords) {
      elements.earError.hidden = false;
      return;
    }

    battle.mode = battleMode;
    battle.earTrainingEnabled = battleMode === "free";
    battle.earTrainingIntervals = earTrainingIntervals;
    battle.earTrainingChords = earTrainingChords;

    // Determine starting exercise type (re-randomised each drill if mixed).
    if (battle.earTrainingEnabled) {
      if (earTrainingIntervals && earTrainingChords) {
        battle.exercise = Math.random() < 0.5 ? "intervals" : "chords";
      } else {
        battle.exercise = earTrainingIntervals ? "intervals" : "chords";
      }
    }

    showBattleOptions(false);
    showBattleStartButton(false);

    const modeDesc = !battle.earTrainingEnabled ? "Normal"
      : earTrainingIntervals && earTrainingChords ? "Intervals + Chords"
      : earTrainingIntervals ? "Intervals" : "Chords";
    addBattleLog(`Battle begins! (${modeDesc})`);
    beginPlayerTurn();
  }

  // Launch a journey battle for the given level: re-stage the renderer with the
  // stage's enemy count, rebuild the battle, and (for tonal levels) play the
  // cadence primer to establish the key before the first drill.
  function startJourneyBattle(levelId) {
    const level = levelById(levelId);
    if (!level || !isLevelUnlocked(journeyProgress, levelId)) return;
    const party = getPartyCreatures();
    if (party.length === 0) {
      close();
      return;
    }

    journeySelectedId = levelId;
    pendingNextLevelId = null;
    journeyProgress = { ...journeyProgress, current: levelId };
    saveJourneyProgress();

    renderer.battle.end();
    startRendererForParty(party);

    battleId++;
    clearAnnouncements();
    const id = battleId;
    battle = createBattle({ id, partyCreatures: party, enemies: renderer.battle.listEnemies(), displayName });
    for (const unit of [...battle.allies, ...battle.enemies]) {
      renderer.battle.setHp(unit.id, unit.hp, unit.maxHp);
    }

    const { keyContext, keyMode } = keyContextForLevel(level);
    battle.mode = "journey";
    battle.earTrainingEnabled = true;
    battle.keyMode = keyMode;
    battle.journey = { levelId, correct: 0, total: 0 };

    elements.result.hidden = true;
    elements.controls.hidden = false;
    clearBattleLog();
    const stage = stageById(level.stage);
    addBattleLog(`${stage.name} — ${level.name}: ${level.blurb}`);
    showBattleOptions(false);
    showBattleStartButton(false);
    hideChoiceButtons();
    showBattleAudioButtons(false);

    if (keyContext) {
      ensureSynth();
      setBattlePhaseLabel(`Listen — the key is ${keyName(battle.keyTonic, keyMode)}.`);
      const delay = playPrimer(battle.keyTonic, keyMode) + 300;
      setTimeout(() => {
        if (!battle || battle.id !== id) return;
        beginPlayerTurn();
      }, delay);
    } else {
      beginPlayerTurn();
    }
  }

  async function beginPlayerTurn() {
    if (!battle) return;
    const id = battle.id;
    battle.turn = "player-attack";
    showBattleStartButton(false);
    hideChoiceButtons();
    showBattleAudioButtons(false);

    if (!battle.earTrainingEnabled) {
      // Auto-battle: 2 player actions, no prompt required.
      battle.phase = "resolving";
      setBattlePhaseLabel("Your party attacks!");
      await applyOnTurnStartPassives(id, "ally");
      if (!battle || battle.id !== id) return;
      if (checkBattleEnd()) return;
      await applyStartTurnStatuses(battle.allies, id);
      if (!battle || battle.id !== id) return;
      if (checkBattleEnd()) return;
      for (let i = 0; i < 2; i++) {
        if (!battle.allies.some((u) => u.hp > 0) || !battle.enemies.some((u) => u.hp > 0)) break;
        const ok = await takeAction(battle.allies, battle.enemies, id);
        if (!battle || battle.id !== id) return;
        if (!ok && checkBattleEnd()) return;
      }
      if (!battle || battle.id !== id) return;
      clearSideTurnEffects(battle.allies);
      if (!battle || battle.id !== id) return;
      beginEnemyTurn();
      return;
    }

    // Ear-training path: wait for the player to answer a drill.
    battle.phase = "command";
    await applyOnTurnStartPassives(id, "ally");
    if (!battle || battle.id !== id) return;
    if (checkBattleEnd()) return;
    await applyStartTurnStatuses(battle.allies, id);
    if (!battle || battle.id !== id) return;
    if (checkBattleEnd()) return;
    executePlayerAttack();
  }

  function executePlayerAttack() {
    if (!battle || battle.phase !== "command" || battle.turn !== "player-attack") return;
    battle.phase = "awaiting";
    presentBattleDrill(); // sets phase label after picking exercise type
  }

  async function beginEnemyTurn() {
    if (!battle) return;
    const id = battle.id;
    battle.turn = "enemy-attack";
    showBattleStartButton(false);

    if (!battle.earTrainingEnabled) {
      // Auto-battle: 2 enemy actions, no prompt required.
      battle.phase = "resolving";
      setBattlePhaseLabel("Enemies attack!");
      await applyOnTurnStartPassives(id, "enemy");
      if (!battle || battle.id !== id) return;
      if (checkBattleEnd()) return;
      await applyStartTurnStatuses(battle.enemies, id);
      if (!battle || battle.id !== id) return;
      if (checkBattleEnd()) return;
      for (let i = 0; i < 2; i++) {
        if (!battle.enemies.some((u) => u.hp > 0) || !battle.allies.some((u) => u.hp > 0)) break;
        const ok = await takeAction(battle.enemies, battle.allies, id);
        if (!battle || battle.id !== id) return;
        if (!ok && checkBattleEnd()) return;
      }
      if (!battle || battle.id !== id) return;
      clearSideTurnEffects(battle.enemies);
      clearRoundEffects();
      if (!battle || battle.id !== id) return;
      beginPlayerTurn();
      return;
    }

    // Ear-training path: present a drill to the player.
    battle.phase = "awaiting";
    await applyOnTurnStartPassives(id, "enemy");
    if (!battle || battle.id !== id) return;
    if (checkBattleEnd()) return;
    await applyStartTurnStatuses(battle.enemies, id);
    if (!battle || battle.id !== id) return;
    if (checkBattleEnd()) return;
    presentBattleDrill(); // sets phase label after picking exercise type
  }

  function presentBattleDrill() {
    ensureSynth();

    if (battle.mode === "journey") {
      // Journey: the level's curriculum spec decides the drill and choices,
      // with picks biased toward the player's weak spots.
      const level = levelById(battle.journey.levelId);
      const journeyDrill = buildJourneyDrill(level, battle.keyTonic, Math.random, loadDrillStats());
      battle.exercise = journeyDrill.kind;
      battle.drill = { ...journeyDrill.prompt, phase: "listening" };
      showChoiceButtons(journeyDrill.choices);
    } else {
      // Free play. Mixed mode: randomly pick exercise type for this drill.
      if (battle.earTrainingIntervals && battle.earTrainingChords) {
        battle.exercise = Math.random() < 0.5 ? "chords" : "intervals";
      }
      if (battle.exercise === "chords") {
        battle.drill = { ...buildChordPrompt(battle.keyTonic, "diatonic"), phase: "listening" };
        showChoiceButtons(freeChordChoices());
      } else {
        battle.drill = { ...buildPrompt(LEVELS[0], battle.keyTonic), phase: "listening" };
        showChoiceButtons(freeIntervalChoices());
      }
    }

    const isProgression = battle.exercise === "progressions";
    const isFunctions = battle.exercise === "functions";
    const isChords = battle.exercise === "chords";
    const isPlayerTurn = battle.turn === "player-attack";
    if (isFunctions) {
      setBattlePhaseLabel(isPlayerTurn
        ? "Which chord of the key?"
        : "Defend! Which chord of the key?");
    } else {
      const drillNoun = isProgression ? "progression" : isChords ? "chord" : "interval";
      setBattlePhaseLabel(isPlayerTurn
        ? `Name the ${drillNoun}!`
        : `Defend! Name the ${drillNoun}.`);
    }

    setBattleMcDisabled(true);
    showBattleAudioButtons(true);
    renderInstrumentPicker();

    const id = battle.id;
    // Progressions, chords, and functions play as block harmony; intervals melodically.
    const dur = playBattleDrill(isProgression || isFunctions || isChords ? "harmonic" : "melodic");
    setTimeout(() => {
      if (!battle || battle.id !== id) return;
      setBattleMcDisabled(false);
    }, Math.max(1200, (dur || 1400) + 200));
  }

  // Play the current drill. Returns the approximate total playback time (ms) so
  // the caller can gate the answer buttons until it finishes.
  function playBattleDrill(mode = "melodic") {
    if (!battle?.drill) return 0;
    ensureSynth();

    const drill = battle.drill;

    // Progression: play each diatonic chord in sequence (harmonic = block
    // chords, melodic = a quick arpeggio per chord).
    if (Array.isArray(drill.chords)) {
      const chordMs = 760;
      const step = chordMs + 90;
      drill.chords.forEach((chord, index) => {
        const when = index * step;
        if (mode === "harmonic") {
          for (const note of chord.notes) playTone(note, when, chordMs);
        } else {
          chord.notes.forEach((note, n) => playTone(note, when + n * 110, chordMs - n * 60));
        }
      });
      return drill.chords.length * step;
    }

    if (drill.notes) {
      if (mode === "harmonic") {
        for (const note of drill.notes) playTone(note, 0, 900);
        return 900;
      }
      drill.notes.forEach((note, index) => playTone(note, index * 230, 600));
      return drill.notes.length * 230 + 400;
    }

    const low = drill.rootNote;
    const high = drill.rootNote + drill.semitones;
    if (mode === "harmonic") {
      playTone(low, 0, 900);
      playTone(high, 0, 900);
      return 900;
    }
    playTone(low, 0, 550);
    playTone(high, 650, 600);
    return 1250;
  }

  // Push a unit's current status effects to the renderer so its icons (above the
  // HP bar) stay in sync.
  function syncEffects(unit) {
    renderer.battle.setEffects(unit.id, unit.effects ?? []);
  }

  function positionForUnit(unit) {
    return renderer.battle.unitPosition?.(unit.id) ?? null;
  }

  function hasPassive(unit, id) {
    return Array.isArray(unit?.passives) && unit.passives.includes(id);
  }

  // Apply a status effect to a unit, intercepting debuffs on units with the
  // Positive Mentality passive (Frog). A debuff application is converted into
  // 1 Empowered stack + 1 Joy Guard instead of the original debuff.
  //
  // Every application queues a color-coded "+Name" announcement (replayed by
  // the next flush) — so any new effect added to the registry is announced
  // automatically, with no flow changes. `logText` overrides the generic
  // gains/suffers log line when the call site has a richer story to tell.
  function applyEffectOrConvert(recipient, id, opts = {}, logText) {
    const def = getStatusEffect(id);
    if (def?.kind === "debuff" && hasPassive(recipient, "positive-mentality")) {
      recipient.effects = applyStatus(recipient.effects, "empowered", { stacks: 1 });
      recipient.effects = applyStatus(recipient.effects, "joy-guard", { stacks: 1 });
      syncEffects(recipient);
      queueAnnounce(recipient.id, "Positive Mentality!", {
        tone: "passive",
        aura: AURA.passive,
        log: `  ${recipient.name} (Positive Mentality) converts ${def.name} into power!`,
      });
      queueAnnounce(recipient.id, "+Empowered", { tone: "buff" });
      queueAnnounce(recipient.id, "+Joy Guard", { tone: "buff" });
      return;
    }
    recipient.effects = applyStatus(recipient.effects, id, opts);
    syncEffects(recipient);
    if (def) {
      const stacks = opts.stacks ?? 1;
      const suffix = stacks > 1 ? ` ×${stacks}` : "";
      queueAnnounce(recipient.id, `+${def.name}${suffix}`, {
        tone: toneFor(def.kind),
        log: logText ?? `  ${recipient.name} ${def.kind === "buff" ? "gains" : "suffers"} ${def.name}${suffix}.`,
      });
    }
  }

  function applyAbilityImpact(actor, target, skill, damage, battleIdAtStart) {
    if (!battle || battle.id !== battleIdAtStart) return;
    const hadFluttered = stacksOf(actor.effects, "fluttered") > 0;
    const swift = isSwiftSkill(skill);
    const pure = isPureDamageSkill(skill);

    // Swift attacks cannot be dodged. Pure-damage attacks still obey dodge.
    // Also extract any incoming damage multiplier (e.g. Spiky Boi halves ranged).
    let incomingMultiplier = 1;
    if (!swift) {
      const beforeAttack = runPassiveTrigger(target, "beforeAttack", {
        attacker: actor,
        attackSkill: skill,
        rng: Math.random,
      });
      if (beforeAttack.dodged) {
        if (hadFluttered) {
          actor.effects = removeStatus(actor.effects, "fluttered");
          syncEffects(actor);
        }
        // Credit the dodge to its passive by name (purple), then the verdict.
        for (const firedPassive of beforeAttack.fired ?? []) {
          queueAnnounce(target.id, `${firedPassive.name}!`, { tone: "passive", aura: AURA.passive });
        }
        queueAnnounce(target.id, "Dodged!", {
          log: `  ${target.name} dodged ${actor.name}'s ${skill.name}.`,
        });
        return false;
      }
      // Pure damage cannot be mitigated — ignore any multiplier from passives.
      if (!pure && beforeAttack.damageMultiplier !== undefined) {
        incomingMultiplier = beforeAttack.damageMultiplier;
      }
    }

    // Swindle: transfer one of actor's debuffs to target and steal one of
    // target's buffs — both happen before damage; each transfer adds bonus dmg.
    const swindle = swindleConfigForSkill(skill);
    let swindleBonus = 0;
    if (swindle) {
      const actorDebuffs = actor.effects.filter((e) => e.kind === "debuff");
      if (actorDebuffs.length > 0) {
        const pick = actorDebuffs[Math.floor(Math.random() * actorDebuffs.length)];
        actor.effects = consumeStack(actor.effects, pick.id, 1);
        syncEffects(actor);
        applyEffectOrConvert(target, pick.id, { stacks: 1 },
          `  ${actor.name} transfers ${pick.name} onto ${target.name}.`);
        swindleBonus += swindle.bonusPerTransfer;
      }
      const targetBuffs = target.effects.filter((e) => e.kind === "buff");
      if (targetBuffs.length > 0) {
        const pick = targetBuffs[Math.floor(Math.random() * targetBuffs.length)];
        target.effects = consumeStack(target.effects, pick.id, 1);
        actor.effects = applyStatus(actor.effects, pick.id, { stacks: 1 });
        syncEffects(target);
        syncEffects(actor);
        queueAnnounce(actor.id, `+${pick.name}`, {
          tone: "buff",
          log: `  ${actor.name} steals ${pick.name} from ${target.name}.`,
        });
        swindleBonus += swindle.bonusPerTransfer;
      }
    }

    // Unified base damage: explicit override (e.g. bounce decay) → skill base.
    // Apply swindle bonus, then incoming multiplier, then Big Poke amplification.
    let baseDmg = (damage !== undefined ? damage : skillDamage(skill)) + swindleBonus;
    if (incomingMultiplier !== 1) baseDmg = Math.max(0, Math.round(baseDmg * incomingMultiplier));

    // Big Poke: if target already has bleed, deal +50% damage and apply 1 extra
    // bleed stack (on top of the skill's normal 2 stacks, after effects apply).
    let bigPokeExtraBleed = false;
    if (bigPokeConfigForSkill(skill) && stacksOf(target.effects, "bleed") > 0) {
      baseDmg = Math.max(0, Math.round(baseDmg * 1.5));
      bigPokeExtraBleed = true;
    }

    // Empowered: Frog's Positive Mentality buff. Each stack adds +50% outgoing
    // damage; one stack is consumed per attack. Applies even on swift/pure.
    // Consumed-on-use → announce the activation.
    const empoweredStacks = stacksOf(actor.effects, "empowered");
    if (empoweredStacks > 0) {
      baseDmg = Math.max(0, Math.round(baseDmg * 1.5));
      actor.effects = consumeStack(actor.effects, "empowered", 1);
      syncEffects(actor);
      queueAnnounce(actor.id, "Empowered!", { tone: "buff", aura: AURA.positive });
    }

    // Fluttered halves this attack's damage in resolveSkillAttack (non-swift,
    // non-pure) — announce the consumed-on-use activation alongside the hit.
    if (hadFluttered && !swift && !pure) {
      queueAnnounce(actor.id, "Fluttered!", { tone: "debuff", aura: AURA.negative });
    }

    let { damage: dealt, targetHp } = resolveSkillAttack(skill, actor, target, { damage: baseDmg });

    // Joy Guard halved the damage inside resolveSkillAttack — announce before
    // it is removed below.
    if (!swift && !pure && stacksOf(target.effects, "joy-guard") > 0) {
      queueAnnounce(target.id, "Joy Guard!", { tone: "buff", aura: AURA.positive });
    }

    // Scrappy Shield absorption: each stack absorbs 10 HP before HP is reduced.
    // Pure and swift damage bypass shields entirely.
    if (!swift && !pure) {
      const shieldStacks = stacksOf(target.effects, "scrappy-shield");
      if (shieldStacks > 0 && dealt > 0) {
        const shieldHp = shieldStacks * 10;
        const absorbed = Math.min(dealt, shieldHp);
        const stacksConsumed = Math.ceil(absorbed / 10);
        target.effects = consumeStack(target.effects, "scrappy-shield", stacksConsumed);
        syncEffects(target);
        dealt = Math.max(0, dealt - absorbed);
        targetHp = Math.max(0, target.hp - dealt);
        if (absorbed > 0) {
          queueAnnounce(target.id, "Shield!", {
            tone: "buff",
            log: `  ${target.name}'s shield absorbs ${absorbed} dmg.`,
          });
        }
      }
    }

    target.hp = targetHp;
    if (hadFluttered) {
      actor.effects = removeStatus(actor.effects, "fluttered");
      syncEffects(actor);
    }
    // Joy Guard is only consumed when it actually modified the damage (non-swift, non-pure).
    if (!swift && !pure && stacksOf(target.effects, "joy-guard") > 0) {
      target.effects = removeStatus(target.effects, "joy-guard");
    }
    renderer.battle.setHp(target.id, target.hp, target.maxHp);
    renderer.battle.showDamageText(target.id, dealt);
    // On-target impact glyph (a no-op unless the skill names one via animationKey).
    if (skill.animationKey) renderer.battle.showImpact(target.id, skill.animationKey);
    syncEffects(target);

    // Apply the skill's status effects (e.g. Kick -> Stun, Big Poke -> 2 Bleed).
    // Debuffs on units with Positive Mentality are intercepted and converted.
    for (const app of skillEffectApplications(skill)) {
      const recipient = app.target === "self" ? actor : target;
      applyEffectOrConvert(recipient, app.id, { stacks: app.stacks });
    }
    // Big Poke extra bleed (only if the amplification condition was met).
    if (bigPokeExtraBleed) {
      applyEffectOrConvert(target, "bleed", { stacks: 1 },
        `  Big Poke extra bleed! ${target.name} now has ${stacksOf(target.effects, "bleed") + 1} stack(s).`);
    }

    // Random debuff (e.g. Fairy Dust): pick one debuff id from the pool per
    // hit. The application announce carries the name automatically.
    const randomDebuff = randomDebuffConfigForSkill(skill);
    if (randomDebuff && target.hp > 0) {
      const debuffId = randomDebuff.pool[Math.floor(Math.random() * randomDebuff.pool.length)];
      applyEffectOrConvert(target, debuffId, { stacks: 1 });
    }

    if (target.hp <= 0) renderer.battle.killed(target.id);
    addBattleLog(`  ${actor.name} ${skill.name} -> ${target.name}: ${dealt} dmg (${target.hp} HP)`);
    return true;
  }

  // Start-of-turn status ticks (Bleed today): each tick is a consumed-on-use
  // activation, so it announces the effect's name alongside its damage number.
  async function applyStartTurnStatuses(units, battleIdAtStart) {
    for (const unit of units) {
      if (!battle || battle.id !== battleIdAtStart || unit.hp <= 0) continue;
      const bleedStacks = stacksOf(unit.effects, "bleed");
      if (bleedStacks <= 0) continue;
      const damage = bleedStacks * 10;
      unit.hp = Math.max(0, unit.hp - damage);
      unit.effects = consumeStack(unit.effects, "bleed", 1);
      renderer.battle.setHp(unit.id, unit.hp, unit.maxHp);
      renderer.battle.showDamageText(unit.id, damage);
      syncEffects(unit);
      if (unit.hp <= 0) renderer.battle.killed(unit.id);
      await announce(unit.id, "Bleed!", {
        tone: "debuff",
        aura: AURA.negative,
        log: `  ${unit.name} bleeds for ${damage} dmg (${unit.hp} HP)`,
      });
    }
  }

  // Run onTurnStart passive triggers for ALL living units (both sides). Called
  // at the start of every side's turn before actions.
  // `currentSide` ("ally"|"enemy") gates passives that only fire on their own
  // team's turn (e.g. Bad Friend) vs. every turn (e.g. Sweet and Spicy).
  async function applyOnTurnStartPassives(battleIdAtStart, currentSide) {
    if (!battle) return;
    const allUnits = [...battle.allies, ...battle.enemies];
    for (const unit of allUnits) {
      if (!battle || battle.id !== battleIdAtStart || unit.hp <= 0) continue;
      const result = runPassiveTrigger(unit, "onTurnStart", { rng: Math.random });

      // Announce the firing passive(s) by name (gold) once, just before the
      // first sub-action actually executes — never for gated/no-op results.
      let passivesAnnounced = false;
      const announcePassives = async () => {
        if (passivesAnnounced) return;
        passivesAnnounced = true;
        for (const firedPassive of result.fired ?? []) {
          await announce(unit.id, `${firedPassive.name}!`, { tone: "passive", aura: AURA.passive });
        }
      };

      if (result.healRandomAlly) {
        const team = unit.side === "ally" ? battle.allies : battle.enemies;
        const healTarget = pickRandomLiving(team);
        if (healTarget) {
          await announcePassives();
          if (!battle || battle.id !== battleIdAtStart) return;
          const amount = Math.round((result.healRandomAlly.percent ?? 0) * healTarget.maxHp);
          healTarget.hp = Math.min(healTarget.maxHp, healTarget.hp + amount);
          renderer.battle.setHp(healTarget.id, healTarget.hp, healTarget.maxHp);
          renderer.battle.showHealText?.(healTarget.id, amount);
          addBattleLog(`  ${unit.name} heals ${healTarget.name} for ${amount} HP.`);
          await pause(300);
        }
      }
      if (!battle || battle.id !== battleIdAtStart) return;

      if (result.damageRandomEnemy) {
        const foes = unit.side === "ally" ? battle.enemies : battle.allies;
        const dmgTarget = pickRandomLiving(foes);
        if (dmgTarget) {
          await announcePassives();
          if (!battle || battle.id !== battleIdAtStart) return;
          const amount = Math.round((result.damageRandomEnemy.percent ?? 0) * dmgTarget.maxHp);
          dmgTarget.hp = Math.max(0, dmgTarget.hp - amount);
          renderer.battle.setHp(dmgTarget.id, dmgTarget.hp, dmgTarget.maxHp);
          renderer.battle.showDamageText(dmgTarget.id, amount);
          addBattleLog(`  ${unit.name} deals ${amount} pure dmg to ${dmgTarget.name} (${dmgTarget.hp} HP).`);
          if (dmgTarget.hp <= 0) renderer.battle.killed(dmgTarget.id);
          await pause(300);
        }
      }
      if (!battle || battle.id !== battleIdAtStart) return;

      // Cleanse: only on the unit's own team's turn. Removes 1 random debuff stack
      // from a random ally with debuffs and heals them for 20% max HP.
      if (result.cleanseTeam && unit.side === currentSide) {
        const team = unit.side === "ally" ? battle.allies : battle.enemies;
        const candidates = team.filter((a) => a.hp > 0 && a.effects.some((e) => e.kind === "debuff"));
        if (candidates.length > 0) {
          await announcePassives();
          if (!battle || battle.id !== battleIdAtStart) return;
          const cleanseTarget = candidates[Math.floor(Math.random() * candidates.length)];
          const debuffs = cleanseTarget.effects.filter((e) => e.kind === "debuff");
          const picked = debuffs[Math.floor(Math.random() * debuffs.length)];
          cleanseTarget.effects = consumeStack(cleanseTarget.effects, picked.id, 1);
          syncEffects(cleanseTarget);
          const healAmount = Math.round(0.20 * cleanseTarget.maxHp);
          cleanseTarget.hp = Math.min(cleanseTarget.maxHp, cleanseTarget.hp + healAmount);
          renderer.battle.setHp(cleanseTarget.id, cleanseTarget.hp, cleanseTarget.maxHp);
          renderer.battle.showHealText?.(cleanseTarget.id, healAmount);
          await announce(cleanseTarget.id, `-${picked.name}`, {
            tone: "buff",
            log: `  ${unit.name} (Cleanse) removes ${picked.name} from ${cleanseTarget.name} and heals ${healAmount} HP.`,
          });
        }
      }
      if (!battle || battle.id !== battleIdAtStart) return;

      // Bad Friend: only on the unit's own team's turn and only when below full HP.
      if (result.badFriendSwap && unit.side === currentSide && unit.hp < unit.maxHp) {
        const team = unit.side === "ally" ? battle.allies : battle.enemies;
        const fullHpAllies = team.filter((a) => a.id !== unit.id && a.hp > 0 && a.hp >= a.maxHp);
        if (fullHpAllies.length > 0) {
          await announcePassives();
          if (!battle || battle.id !== battleIdAtStart) return;
          const ally = fullHpAllies[Math.floor(Math.random() * fullHpAllies.length)];
          const owlPct = unit.hp / unit.maxHp;
          // ally is at full HP so allyPct = 1.0; owl gets full, ally gets owl's %
          unit.hp = unit.maxHp;
          ally.hp = Math.min(ally.maxHp, Math.max(1, Math.round(owlPct * ally.maxHp)));
          renderer.battle.setHp(unit.id, unit.hp, unit.maxHp);
          renderer.battle.setHp(ally.id, ally.hp, ally.maxHp);
          addBattleLog(`  ${unit.name} (Bad Friend) swaps HP% with ${ally.name}!`);
          await pause(400);
        }
      }
      if (!battle || battle.id !== battleIdAtStart) return;
      if (checkBattleEnd()) return;
    }
  }

  function applyAbilityHeal(actor, recipient, skill, amount, battleIdAtStart) {
    if (!battle || battle.id !== battleIdAtStart) return;
    const { targetHp } = resolveSkillHeal(skill, actor, recipient, { amount });
    const before = recipient.hp;
    recipient.hp = targetHp;
    const actual = recipient.hp - before;
    renderer.battle.setHp(recipient.id, recipient.hp, recipient.maxHp);
    renderer.battle.showHealText?.(recipient.id, actual);
    addBattleLog(`  ${actor.name} ${skill.name} -> ${recipient.name}: +${actual} HP (${recipient.hp} HP)`);
  }

  function applySupportBuff(actor, recipient, statusId, battleIdAtStart) {
    if (!battle || battle.id !== battleIdAtStart || !statusId) return;
    recipient.effects = applyStatus(recipient.effects, statusId, { stacks: 1 });
    syncEffects(recipient);
    const name = getStatusEffect(statusId)?.name ?? statusId;
    queueAnnounce(recipient.id, `+${name}`, {
      tone: "buff",
      log: `  ${actor.name} cheers on ${recipient.name} (+${name}).`,
    });
  }

  // Run one unit's active ability against a target with the given skill. Melee
  // skills move to the target and strike (lunge); ranged skills stay put and
  // send a projectile. The skill's name floats over the attacker; damage floats
  // over the target; the skill's status effects land on impact.
  //
  // Events that happen inside the synchronous impact callbacks (effect
  // applications, consumed buffs, dodges) are queued during the animation and
  // replayed one-by-one right after it — this wrapper guarantees the flush on
  // every exit path, so the canonical beat is always:
  //   telegraph → animate/impact → announce each queued event → (counters etc.)
  async function performAbility(actor, target, skill, battleIdAtStart, opts = {}) {
    const result = await performAbilityAnimation(actor, target, skill, battleIdAtStart, opts);
    await flushAnnouncements(battleIdAtStart);
    renderer.battle.setAura(actor.id, null);
    return result;
  }

  async function performAbilityAnimation(actor, target, skill, battleIdAtStart, opts = {}) {
    // Telegraph name + aura before the action for both melee and ranged so the
    // player can read it before the character moves or the projectile fires.
    renderer.battle.showActionText(actor.id, opts.repeat ? `${skill.name}!` : skill.name);
    renderer.battle.setAura(actor.id, opts.counter ? AURA.counter : AURA.attack);
    await pause(700);
    if (!battle || battle.id !== battleIdAtStart) return { damagedTargets: [], primaryTarget: null };
    const bounce = bounceConfigForSkill(skill);
    const chain = chainConfigForSkill(skill);
    const multiTarget = multiTargetConfigForSkill(skill);
    const support = supportConfigForSkill(skill);
    const aoe = aoeConfigForSkill(skill);
    const damagedTargets = [];
    let primaryTarget = null;
    let counterTarget = null;

    if (isRangedSkill(skill) && support) {
      const actorTeam = Array.isArray(opts.actorTeam) ? opts.actorTeam : [actor];
      const allies = actorTeam.filter((unit) => unit.hp > 0);
      const healVisuals = allies.slice(0, support.healProjectileCount);
      const quietHeals = allies.slice(support.healProjectileCount);
      const buffTarget = randomLiving(allies.filter((unit) => unit.id !== actor.id)) ?? actor;

      for (const recipient of healVisuals) {
        await renderer.battle.projectile(actor.id, recipient.id, { key: skill.projectileKey }, () => {
          applyAbilityHeal(actor, recipient, skill, undefined, battleIdAtStart);
        });
        if (!battle || battle.id !== battleIdAtStart) return { damagedTargets, primaryTarget: null };
      }
      for (const recipient of quietHeals) {
        applyAbilityHeal(actor, recipient, skill, undefined, battleIdAtStart);
      }
      if (buffTarget) {
        await renderer.battle.projectile(actor.id, buffTarget.id, { key: support.buffProjectileKey }, () => {
          applySupportBuff(actor, buffTarget, support.buffStatus, battleIdAtStart);
        });
        if (!battle || battle.id !== battleIdAtStart) return { damagedTargets, primaryTarget: null };
      }
      return { damagedTargets, primaryTarget: null };
    }

    if (isRangedSkill(skill) && multiTarget) {
      const targetPool = Array.isArray(opts.targetPool) ? opts.targetPool : [target];
      const actorTeam = Array.isArray(opts.actorTeam) ? opts.actorTeam : [actor];
      const damageTargets = multiTarget.withReplacement
        ? randomTargetableWithReplacement(targetPool, multiTarget.damageHits)
        : targetPool.filter((u) => u.hp > 0).slice(0, multiTarget.damageHits);
      const healTargets = multiTarget.withReplacement
        ? randomLivingWithReplacement(actorTeam, multiTarget.healHits)
        : actorTeam.filter((u) => u.hp > 0).slice(0, multiTarget.healHits);

      if (damageTargets.length > 0) primaryTarget = damageTargets[0];

      // Launch all projectiles simultaneously so they travel together.
      await Promise.all([
        ...damageTargets.map((impactTarget) =>
          renderer.battle.projectile(actor.id, impactTarget.id, { key: skill.projectileKey }, () => {
            const hit = applyAbilityImpact(actor, impactTarget, skill, undefined, battleIdAtStart);
            if (hit) {
              damagedTargets.push(impactTarget);
              if (impactTarget === primaryTarget) counterTarget = impactTarget;
            }
          }),
        ),
        ...healTargets.map((recipient) =>
          renderer.battle.projectile(actor.id, recipient.id, { key: skill.projectileKey }, () => {
            applyAbilityHeal(actor, recipient, skill, multiTarget.healAmount, battleIdAtStart);
          }),
        ),
      ]);
      if (!battle || battle.id !== battleIdAtStart) return { damagedTargets, primaryTarget: counterTarget };

      return { damagedTargets, primaryTarget: counterTarget };
    }

    if (isRangedSkill(skill) && aoe) {
      // AOE skill (e.g. Unsettling Aura): hits every living unit in the target pool
      // simultaneously. Post-hit, applies a random debuff to one living target.
      const targetPool = Array.isArray(opts.targetPool) ? opts.targetPool : (target ? [target] : []);
      const allTargets = targetPool.filter((u) => u.hp > 0);
      if (allTargets.length > 0) { primaryTarget = allTargets[0]; counterTarget = allTargets[0]; }

      await Promise.all(allTargets.map((enemy) =>
        renderer.battle.projectile(actor.id, enemy.id, { key: skill.projectileKey }, () => {
          const hit = applyAbilityImpact(actor, enemy, skill, undefined, battleIdAtStart);
          if (hit) damagedTargets.push(enemy);
        }),
      ));
      if (!battle || battle.id !== battleIdAtStart) return { damagedTargets, primaryTarget: counterTarget };

      // Post-hit debuff: apply to one random living target (the application
      // announce carries the name automatically).
      const postHitDebuff = postHitDebuffConfigForSkill(skill);
      if (postHitDebuff) {
        const living = targetPool.filter((u) => u.hp > 0);
        for (let i = 0; i < (postHitDebuff.count ?? 1); i++) {
          const pick = living.length > 0 ? living[Math.floor(Math.random() * living.length)] : null;
          if (pick) {
            applyEffectOrConvert(pick, postHitDebuff.debuffId, { stacks: postHitDebuff.stacks ?? 1 });
          }
        }
      }
      return { damagedTargets, primaryTarget: counterTarget };
    }

    if (chain) {
      // Chain skill (Bouncing Acorn / Fairy Dust / Fast Feather): fire the
      // primary hit, then chain up to chain.maxChains additional times to random
      // enemies in radius. requireFullHp gates whether chains fire at all.
      // Works for both ranged (projectile) and melee (lunge) skills.
      const targetPool = Array.isArray(opts.targetPool) ? opts.targetPool : [target];
      primaryTarget = target;
      const ranged = isRangedSkill(skill);

      // Primary hit.
      const primaryDmg = chainDamageForHit(skill, 0);
      if (ranged) {
        await renderer.battle.projectile(actor.id, target.id, { key: skill.projectileKey }, () => {
          const hit = applyAbilityImpact(actor, target, skill, primaryDmg, battleIdAtStart);
          if (hit) { damagedTargets.push(target); counterTarget = target; }
        });
      } else {
        await renderer.battle.lunge(actor.id, target.id, () => {
          const hit = applyAbilityImpact(actor, target, skill, primaryDmg, battleIdAtStart);
          if (hit) { damagedTargets.push(target); counterTarget = target; }
        });
      }
      if (!battle || battle.id !== battleIdAtStart) return { damagedTargets, primaryTarget: counterTarget };

      // Chain hops — skipped when requireFullHp is true and actor is not at full HP.
      if (!chain.requireFullHp || actor.hp >= actor.maxHp) {
        const hitIds = new Set([target.id]);
        let lastHit = target;
        for (let hop = 1; hop <= chain.maxChains; hop++) {
          const chainTarget = pickRandomBounceTarget(targetPool, lastHit, hitIds, positionForUnit, chain.radius);
          if (!chainTarget) break;
          const chainDmg = chainDamageForHit(skill, hop);
          if (ranged) {
            await renderer.battle.projectile(lastHit.id, chainTarget.id, { key: skill.projectileKey }, () => {
              const hit = applyAbilityImpact(actor, chainTarget, skill, chainDmg, battleIdAtStart);
              if (hit) damagedTargets.push(chainTarget);
            });
          } else {
            await renderer.battle.lunge(actor.id, chainTarget.id, () => {
              const hit = applyAbilityImpact(actor, chainTarget, skill, chainDmg, battleIdAtStart);
              if (hit) damagedTargets.push(chainTarget);
            });
          }
          if (!battle || battle.id !== battleIdAtStart) return { damagedTargets, primaryTarget: counterTarget };
          hitIds.add(chainTarget.id);
          lastHit = chainTarget;
        }
      }
    } else if (isRangedSkill(skill)) {
      const targetPool = Array.isArray(opts.targetPool) ? opts.targetPool : [target];
      const hitIds = new Set();
      let sourceId = actor.id;
      let currentTarget = target;
      let hitIndex = 0;
      primaryTarget = target;

      while (currentTarget) {
        const damage = bounce ? bounceDamageForHit(skill, hitIndex) : undefined;
        const impactTarget = currentTarget;
        await renderer.battle.projectile(sourceId, impactTarget.id, { key: skill.projectileKey }, () => {
          const hit = applyAbilityImpact(actor, impactTarget, skill, damage, battleIdAtStart);
          if (hit) {
            damagedTargets.push(impactTarget);
            if (impactTarget === primaryTarget) counterTarget = impactTarget;
          }
        });
        if (!battle || battle.id !== battleIdAtStart) return { damagedTargets, primaryTarget: counterTarget };
        hitIds.add(impactTarget.id);
        if (!bounce || hitIndex >= bounce.maxBounces) break;

        sourceId = impactTarget.id;
        currentTarget = pickBounceTarget(targetPool, impactTarget, hitIds, positionForUnit, bounce.radius);
        hitIndex++;
      }
    } else {
      primaryTarget = target;
      await renderer.battle.lunge(actor.id, target.id, () => {
        const hit = applyAbilityImpact(actor, target, skill, undefined, battleIdAtStart);
        if (hit) {
          damagedTargets.push(target);
          counterTarget = target;
        }
      });
    }
    return { damagedTargets, primaryTarget: counterTarget };
  }

  async function maybePerformCounter(attacker, attackSkill, primaryTarget, defenderTeam, attackerTeam, battleIdAtStart, opts = {}) {
    if (opts.counter) return true;
    if (isSwiftSkill(attackSkill)) return true; // Swift attacks cannot be countered.
    const defender = primaryTarget;
    if (!defender || defender.hp <= 0) return true;
    const counter = runPassiveTrigger(defender, "onAttacked", {
      attacker,
      attackSkill,
      wasCounter: Boolean(opts.counter),
    });
    const counterSkill = getSkill(counter.counterSkillId);

    // Announce the reacting passive(s) by name before their effects play out.
    // Yellow aura held from passive-name announce through the full counter reaction.
    if (counter.statusToAttacker?.id || counterSkill) {
      renderer.battle.setAura(defender.id, AURA.counter);
      for (const firedPassive of counter.fired ?? []) {
        if (!await announce(defender.id, `${firedPassive.name}!`, { tone: "passive" })) {
          renderer.battle.setAura(defender.id, null);
          return false;
        }
      }
    }

    if (counter.statusToAttacker?.id) {
      applyEffectOrConvert(attacker, counter.statusToAttacker.id, {
        stacks: counter.statusToAttacker.stacks ?? 1,
      });
      if (!await flushAnnouncements(battleIdAtStart)) {
        renderer.battle.setAura(defender.id, null);
        return false;
      }
    }
    if (!counterSkill) {
      renderer.battle.setAura(defender.id, null);
      return true;
    }
    // Paralyze blocks melee counter-attacks; a stack is consumed per blocked counter.
    if (!isRangedSkill(counterSkill) && stacksOf(defender.effects, "paralyze") > 0) {
      renderer.battle.setAura(defender.id, null);
      defender.effects = consumeStack(defender.effects, "paralyze", 1);
      syncEffects(defender);
      await announce(defender.id, "Paralyzed!", {
        tone: "debuff",
        aura: AURA.negative,
        log: `  ${defender.name} is Paralyzed! Melee counter canceled.`,
      });
      return Boolean(battle) && battle.id === battleIdAtStart;
    }
    // performAbility will re-apply AURA.counter (via opts.counter) and clear it on finish.
    renderer.battle.setAura(defender.id, null);
    addBattleLog(`  ${defender.name} counters with ${counterSkill.name}!`);
    await performAbility(defender, attacker, counterSkill, battleIdAtStart, {
      counter: true,
      targetPool: attackerTeam,
      actorTeam: defenderTeam,
    });
    if (!battle || battle.id !== battleIdAtStart) return false;
    if (checkBattleEnd()) return false;
    return true;
  }

  function teamForUnit(unit, actors, targets) {
    return actors.some((candidate) => candidate.id === unit?.id) ? actors : targets;
  }

  // One actor's action: skipped (action lost) if Stunned, otherwise it picks a
  // random active and attacks a random living target. Lucky-Paws-style
  // afterAttack passives may grant a single immediate repeat on the same target.
  // Returns false if the battle ended/changed and the caller should bail.
  async function takeAction(actors, targets, battleIdAtStart) {
    const actor = randomLiving(actors);
    if (!actor) return false;

    // Stun: a stunned actor loses this action; burn one stack (a consumed-on-
    // use activation, announced by name).
    if (stacksOf(actor.effects, "stun") > 0) {
      actor.effects = consumeStack(actor.effects, "stun", 1);
      syncEffects(actor);
      await announce(actor.id, "Stunned!", {
        tone: "debuff",
        aura: AURA.negative,
        ms: 650,
        log: `  ${actor.name} is stunned and loses an action.`,
      });
      return battle && battle.id === battleIdAtStart;
    }

    const skill = pickActiveSkill(actor);

    // Paralyze: blocks melee actions only. A stack is consumed per blocked attempt.
    if (stacksOf(actor.effects, "paralyze") > 0 && !isRangedSkill(skill)) {
      actor.effects = consumeStack(actor.effects, "paralyze", 1);
      syncEffects(actor);
      await announce(actor.id, "Paralyzed!", {
        tone: "debuff",
        aura: AURA.negative,
        ms: 650,
        log: `  ${actor.name} is Paralyzed! Melee attack canceled.`,
      });
      return battle && battle.id === battleIdAtStart;
    }
    const multiTarget = multiTargetConfigForSkill(skill);
    const support = supportConfigForSkill(skill);
    const aoe = aoeConfigForSkill(skill);
    const hadSilly = stacksOf(actor.effects, "silly") > 0;
    const targetPool = attackTargetPoolFor(actor, actors, targets);
    const target = (multiTarget || support || aoe) ? null : randomTargetable(targetPool);
    if (!multiTarget && !support && !aoe && !target) return false;
    if ((multiTarget || aoe) && targetPool.filter((u) => u.hp > 0).length === 0) return false;
    if (support && actors.filter((u) => u.hp > 0).length === 0) return false;

    // Silly: flash red to signal the condition is consuming before the attack goes blue.
    if (hadSilly && !support) {
      if (!await announce(actor.id, "Silly!", {
        tone: "debuff",
        aura: AURA.negative,
        ms: 500,
        log: `  ${actor.name} is Silly and attacks their own allies!`,
      })) return false;
    }

    const result = await performAbility(actor, target, skill, battleIdAtStart, {
      targetPool,
      actorTeam: actors,
    });
    if (!battle || battle.id !== battleIdAtStart) return false;
    if (checkBattleEnd()) return false;
    if (hadSilly && !support) {
      actor.effects = removeStatus(actor.effects, "silly");
      syncEffects(actor);
    }
    if (!await maybePerformCounter(
      actor,
      skill,
      result.primaryTarget,
      teamForUnit(result.primaryTarget, actors, targets),
      actors,
      battleIdAtStart,
    )) return false;

    // afterAttack passives (e.g. Lucky Paws, Scrappy): repeat attack or self-buff.
    // The firing passive announces by name (purple) before its effect plays out.
    const after = runPassiveTrigger(actor, "afterAttack", { rng: Math.random });
    const willSelfBuff = after.applyToSelf?.id && actor.hp > 0;
    const willRepeat = !multiTarget && !aoe && after.repeatAttack && actor.hp > 0 && target?.hp > 0;
    if (willSelfBuff || willRepeat) {
      for (const firedPassive of after.fired ?? []) {
        if (!await announce(actor.id, `${firedPassive.name}!`, { tone: "passive", aura: AURA.passive })) return false;
      }
    }
    if (willSelfBuff) {
      actor.effects = applyStatus(actor.effects, after.applyToSelf.id, {
        stacks: after.applyToSelf.stacks ?? 1,
      });
      syncEffects(actor);
      const selfBuffDef = getStatusEffect(after.applyToSelf.id);
      if (!await announce(actor.id, `+${selfBuffDef?.name ?? after.applyToSelf.id}`, {
        tone: toneFor(selfBuffDef?.kind),
        log: `  ${actor.name} gains ${selfBuffDef?.name ?? after.applyToSelf.id}.`,
      })) return false;
    }
    if (willRepeat) {
      addBattleLog(`  Lucky! ${actor.name} strikes again.`);
      const repeatResult = await performAbility(actor, target, skill, battleIdAtStart, {
        repeat: true,
        targetPool,
        actorTeam: actors,
      });
      if (!battle || battle.id !== battleIdAtStart) return false;
      if (checkBattleEnd()) return false;
      if (!await maybePerformCounter(
        actor,
        skill,
        repeatResult.primaryTarget,
        teamForUnit(repeatResult.primaryTarget, actors, targets),
        actors,
        battleIdAtStart,
      )) return false;
    }
    return true;
  }

  // End-of-round cleanup: wipe non-persistent effects from every unit (Stun and
  // other persistsThroughRound effects survive).
  function clearRoundEffects() {
    if (!battle) return;
    for (const unit of [...battle.allies, ...battle.enemies]) {
      const next = clearRoundEnd(unit.effects);
      if (next.length !== (unit.effects?.length ?? 0)) {
        unit.effects = next;
        syncEffects(unit);
      }
    }
  }

  function clearSideTurnEffects(units) {
    for (const unit of units) {
      const next = clearSideTurnEnd(unit.effects);
      if (next.length !== (unit.effects?.length ?? 0)) {
        unit.effects = next;
        syncEffects(unit);
      }
    }
  }

  async function gradeBattlePrompt(selected) {
    if (!battle || battle.phase !== "awaiting") return;
    if (!battle.drill || battle.drill.phase !== "listening") return;

    battle.drill.phase = "answered";
    battle.phase = "resolving";
    setBattleMcDisabled(true);
    showBattleAudioButtons(false);

    const isProgression = battle.exercise === "progressions";
    const isFunctions = battle.exercise === "functions";
    const isChords = battle.exercise === "chords";
    const correct = isProgression
      ? selected === battle.drill.id
      : isFunctions
        ? selected === battle.drill.degree
        : isChords
          ? selected === battle.drill.quality
          : selected === battle.drill.semitones;
    // Function drills name the Roman numeral with its quality as a learning
    // hint (e.g. "IV (Major)"); other drills keep their natural names.
    const drillName = isFunctions
      ? `${battle.drill.name} (${chordDisplayName(battle.drill.quality)})`
      : isChords
        ? chordDisplayName(battle.drill.quality)
        : battle.drill.name;
    const id = battle.id;
    const isPlayerTurn = battle.turn === "player-attack";

    // Every graded drill feeds the shared weak-spot stats; journey battles also
    // accumulate the accuracy that grades the level's stars.
    recordDrillStats(battle.exercise, battle.drill, correct);
    if (battle.journey) {
      battle.journey.total += 1;
      if (correct) battle.journey.correct += 1;
    }

    const actionCount = actionCountFor(isPlayerTurn, correct);
    const actors = isPlayerTurn ? battle.allies : battle.enemies;
    const targets = isPlayerTurn ? battle.enemies : battle.allies;

    if (isPlayerTurn) {
      addBattleLog(correct
        ? `Correct: ${drillName}. Your party gets 2 actions!`
        : `Miss: it was ${drillName}. Your party gets 1 action.`);
    } else {
      addBattleLog(correct
        ? `Correct: ${drillName}. Blocked; enemy gets 1 action.`
        : `Miss: it was ${drillName}. Enemy gets 2 actions!`);
    }

    await showBattleFeedback(correct, drillName);
    if (!battle || battle.id !== id) return;

    for (let i = 0; i < actionCount; i++) {
      const livingActors = actors.filter((u) => u.hp > 0);
      const livingTargets = targets.filter((u) => u.hp > 0);
      if (livingActors.length === 0 || livingTargets.length === 0) break;

      const ok = await takeAction(actors, targets, id);
      if (!battle || battle.id !== id) return;
      if (!ok && checkBattleEnd()) return;
    }

    if (!battle || battle.id !== id) return;
    clearSideTurnEffects(actors);
    if (!battle || battle.id !== id) return;
    if (isPlayerTurn) {
      beginEnemyTurn();
    } else {
      // A full round (player turn + enemy turn) just finished — clear effects
      // that don't persist (Stun and friends survive).
      clearRoundEffects();
      if (!battle || battle.id !== id) return;
      beginPlayerTurn();
    }
  }

  function checkBattleEnd() {
    if (!battle) return true;
    const outcome = battleOutcome(battle.allies, battle.enemies);
    if (outcome) {
      endBattle(outcome);
      return true;
    }
    return false;
  }

  function endBattle(result) {
    // Idempotent: end-of-battle checks can fire more than once for the same
    // outcome, and journey progress must only be recorded once.
    if (!battle || battle.phase === "win" || battle.phase === "lose") return;
    battle.phase = result;
    hideChoiceButtons();
    showBattleStartButton(false);
    showBattleAudioButtons(false);
    setBattlePhaseLabel("");
    elements.feedback.hidden = true;
    elements.controls.hidden = true;
    elements.resultText.textContent = result === "win"
      ? "Victory! Your party won!"
      : "Defeated! Your party was knocked out.";

    // Journey: grade the level, persist progress, and offer the next level.
    pendingNextLevelId = null;
    elements.resultStars.hidden = true;
    elements.nextLevel.hidden = true;
    if (battle.journey) {
      const { levelId, correct, total } = battle.journey;
      const won = result === "win";
      journeyProgress = recordJourneyResult(journeyProgress, levelId, { won, correct, total });
      saveJourneyProgress();

      const stars = starsForResult(won, correct, total);
      const accuracy = total > 0 ? Math.round((correct / total) * 100) : 100;
      const level = levelById(levelId);
      elements.resultStars.textContent = won
        ? `${level.name}: ${"★".repeat(stars)}${"☆".repeat(3 - stars)} (${accuracy}% accuracy)`
        : `${level.name}: try again — every battle trains your ear.`;
      elements.resultStars.hidden = false;

      const next = nextLevelId(levelId);
      if (won && next && isLevelUnlocked(journeyProgress, next)) {
        pendingNextLevelId = next;
        const nextLevel = levelById(next);
        elements.nextLevel.textContent = `Next: ${nextLevel.name}`;
        elements.nextLevel.hidden = false;
      }
    }
    elements.result.hidden = false;
  }

  function battleAgain() {
    // Journey replays the same level (same enemy sizing, fresh drills).
    if (battle?.journey) {
      startJourneyBattle(battle.journey.levelId);
      return;
    }
    renderer.battle.end();
    const party = getPartyCreatures();
    if (party.length === 0) return;
    startRendererForParty(party);
    elements.result.hidden = true;
    elements.controls.hidden = false;
    startBattle();
  }

  function continueToNextLevel() {
    if (!pendingNextLevelId) return;
    startJourneyBattle(pendingNextLevelId);
  }

  function replayKey() {
    ensureSynth();
    playPrimer(battle?.keyTonic ?? 60, battle?.keyMode ?? "major");
  }

  elements.openButton.addEventListener("click", open);
  elements.closeButton.addEventListener("click", close);
  elements.again.addEventListener("click", battleAgain);
  elements.resultClose.addEventListener("click", close);
  elements.start.addEventListener("click", startReadyBattle);
  elements.modeNormal.addEventListener("click", () => setBattleMode("auto"));
  elements.modeEarTraining.addEventListener("click", () => setBattleMode(lastEarTrainingMode));
  elements.modeFree.addEventListener("click", () => {
    lastEarTrainingMode = "free";
    setBattleMode("free");
  });
  elements.modeJourney.addEventListener("click", () => {
    lastEarTrainingMode = "journey";
    setBattleMode("journey");
  });
  elements.journeyPrev.addEventListener("click", () => stepJourneyLevel(-1));
  elements.journeyNext.addEventListener("click", () => stepJourneyLevel(1));
  elements.nextLevel.addEventListener("click", continueToNextLevel);
  elements.exIntervals.addEventListener("click", toggleIntervals);
  elements.exChords.addEventListener("click", toggleChords);
  elements.replay.addEventListener("click", () => { if (battle?.drill) playBattleDrill("melodic"); });
  elements.replayTogether.addEventListener("click", () => { if (battle?.drill) playBattleDrill("harmonic"); });
  elements.key.addEventListener("click", replayKey);
  if (elements.instBtns) {
    elements.instBtns.forEach((button) => {
      button.addEventListener("click", () => {
        const inst = button.dataset.inst;
        if (!INSTRUMENTS.includes(inst)) return;
        battleInstrument = inst;
        setInstrument?.(inst);
        renderInstrumentPicker();
      });
    });
  }

  function getUnit(id) {
    if (!battle) return null;
    return [...battle.allies, ...battle.enemies].find((u) => u.id === id) ?? null;
  }

  return { open, close, isActive: () => Boolean(battle), getUnit };
}
