// Economy — converts productive time into Productivity Points (PP) and spends
// PP on forest growth.
//
// PURE: no DOM, no chrome.*. The whole game-state envelope lives here so the
// new-tab page only has to call earn() and persist the result.

import {
  createForest,
  planNextStep,
  applyStep,
  unlockablePlantTypes,
  migrateForestLayout,
  PLOT_COUNT,
} from './forest.js';
import { mulberry32, mixSeed } from './rng.js';

// Transparent conversion rate: 1 minute of productive time = this many PP.
export const PP_PER_MINUTE = 96;

// Drip interval: how many ms between releasing growth to the viewer. The SW
// releases on this cadence while the page is open, giving smooth visible growth.
// Background (page closed) batches several drips per 30s alarm.
export const DRIP_MS = 8000;

// How many growth steps are released per drip tick. The world is now a looping
// ring with ~4.5x as many plots as the layout this cadence was tuned at, so a
// single step per 8s would make a full forest take ~4.5x longer in wall-clock.
// Releasing proportionally more steps per drip keeps the fill *time* roughly
// constant; since each step also costs ~4.5x less PP (GROWTH_COST_SCALE), the PP
// drained per drip stays about the same. The steps spread around the ring, so
// the per-screen visible cadence still reads as roughly one change every 8s.
const PACING_PLOT_REFERENCE = 162; // plot count the 1-step/8s cadence was tuned at
export const GROWTH_STEPS_PER_DRIP = Math.max(1, Math.round(PLOT_COUNT / PACING_PLOT_REFERENCE));

export function ppFromActiveMs(ms) {
  return (Math.max(0, ms) / 60000) * PP_PER_MINUTE;
}

export function migrateGameState(state) {
  if (!state?.forest) return state;
  const forest = migrateForestLayout(state.forest);
  return forest === state.forest ? state : { ...state, forest };
}

// Spend a PP budget on growth, one affordable step at a time. Returns a new
// forest and any leftover PP (too little to afford the next step — it banks
// and rolls over). Deterministic for a given (forest, pp).
export function spend(forest, pp, options = {}) {
  const maxSteps = options.maxSteps ?? 10000;
  let remaining = pp;
  let current = migrateForestLayout(forest);
  const steps = [];

  for (let i = 0; i < maxSteps; i++) {
    const step = planNextStep(current, { focus: options.focus });
    if (step.kind === 'none') break; // forest is full and mature
    if (step.cost > remaining) break; // can't afford the next step yet
    current = applyStep(current, step);
    remaining -= step.cost;
    steps.push(step);
  }

  return { forest: current, pp: remaining, steps };
}

// The persisted top-level game state.
//   pp             — unspent growth budget (rolls over)
//   totalPPEarned  — lifetime total, for stats
//   prestigeCount  — how many times the forest has fully matured and reset
//   forest         — the forest model
export function createGameState(seed) {
  return {
    version: 1,
    pp: 0,
    totalPPEarned: 0,
    prestigeCount: 0,
    creatures: [
      { id: 1, type: 'squirrel', unlockedAt: null, history: null },
      { id: 2, type: 'bunny',    unlockedAt: null, history: null },
    ],
    unlockedPlants: [],
    forest: createForest(seed),
  };
}

// True when every plot is occupied and every entity has reached its effective
// max stage. Most trees stop at stage 2; old-growth trees can continue.
export function isForestComplete(state) {
  state = migrateGameState(state);
  return planNextStep(state.forest).kind === 'none';
}

// The forest has matured — reset it to a fresh bare field, carry the lifetime
// stats forward, and bump the prestige counter. Each prestige gets a new random
// seed so the next forest looks different, and awards one reward (see below).

// Creature types available as prestige rewards. Each prestige draws only from
// types the player doesn't yet own. Once every type is owned, no creature is
// awarded — that's the intended "collection complete" end state.
export const PRESTIGE_CREATURES = [
  'squirrel',
  'bunny',
  'fox',
  'butterfly',
  'bumblebee',
  'hedgehog',
  'deer',
  'cardinal',
  'owl',
  'songbird',
  'frog',
  'fairy',
  'eldritch-horror',
];
// Special plants that can be unlocked as a prestige reward. Once unlocked, a
// type joins that forest's theme pool (see generateTheme in forest.js). Derived
// from the taxonomy so adding an unlock-gated member auto-extends this pool.
export const UNLOCKABLE_PLANTS = unlockablePlantTypes();

// Each prestige awards one plant AND one creature, both drawn randomly from what
// the player doesn't own yet. When a category is fully collected, no reward is
// given for that category. Both RNG rolls are always consumed from the stream so
// the draw order stays deterministic regardless of collection state.
// The draw is seeded from the forest seed + prestige count, deterministic for a
// given run but unpredictable across runs.
// `timestamp` is the wall-clock ms for the reward.
// `contributions` — the per-forest earning summary attached to the reward for
// Almanac detail views. Null for rewards from before this feature was added.
export function prestige(state, { timestamp = Date.now(), contributions = null } = {}) {
  state = migrateGameState(state);
  const existingCreatures = state.creatures ?? [];
  const unlockedPlants = state.unlockedPlants ?? [];
  const newPrestigeCount = (state.prestigeCount ?? 0) + 1;

  const rng = mulberry32(mixSeed(state.forest.seed, newPrestigeCount));

  // Always consume both rolls so the stream is deterministic regardless of
  // how many types are already owned.
  const plantRoll    = rng();
  const creatureRoll = rng();

  let newUnlockedPlants = unlockedPlants;
  let newPlantHistory = state.plantHistory ?? [];
  let newCreatures = existingCreatures;

  // ── Plant reward ─────────────────────────────────────────────────────────────
  const lockedPlants = UNLOCKABLE_PLANTS.filter((p) => !unlockedPlants.includes(p));
  if (lockedPlants.length > 0) {
    const pickedPlant = lockedPlants[Math.floor(plantRoll * lockedPlants.length)];
    newUnlockedPlants = [...unlockedPlants, pickedPlant];
    newPlantHistory = [...newPlantHistory, { type: pickedPlant, unlockedAt: timestamp, history: contributions }];
  }

  // ── Creature reward ───────────────────────────────────────────────────────────
  const ownedTypes = new Set(existingCreatures.map((c) => c.type));
  const lockedCreatures = PRESTIGE_CREATURES.filter((t) => !ownedTypes.has(t));
  if (lockedCreatures.length > 0) {
    const pickedType = lockedCreatures[Math.floor(creatureRoll * lockedCreatures.length)];
    const nextId = existingCreatures.length > 0
      ? Math.max(...existingCreatures.map((c) => c.id)) + 1
      : 3;
    newCreatures = [...existingCreatures, { id: nextId, type: pickedType, unlockedAt: timestamp, history: contributions }];
  }

  return {
    ...state,
    pp: 0,
    forest: createForest(undefined, newUnlockedPlants),
    prestigeCount: newPrestigeCount,
    creatures: newCreatures,
    unlockedPlants: newUnlockedPlants,
    plantHistory: newPlantHistory,
  };
}

// ── Onboarding helpers ────────────────────────────────────────────────────────
// These are pure, tested helpers shared by the onboarding flow and the dev-skip
// button. They never touch the forest reset (that's prestige's job).

// Grant a specific plant + creature reward without a prestige cycle.
// Mirrors the mutations prestige() does for its rewards, minus the forest reset.
export function grantReward(state, { plantType, creatureType, timestamp = Date.now(), history = null } = {}) {
  const existingCreatures = state.creatures ?? [];
  const unlockedPlants = state.unlockedPlants ?? [];
  const plantHistory = state.plantHistory ?? [];

  const nextId = existingCreatures.length > 0
    ? Math.max(...existingCreatures.map((c) => c.id)) + 1
    : 3;

  const newUnlockedPlants = plantType ? [...unlockedPlants, plantType] : unlockedPlants;
  const newPlantHistory = plantType
    ? [...plantHistory, { type: plantType, unlockedAt: timestamp, history }]
    : plantHistory;
  const newCreatures = creatureType
    ? [...existingCreatures, { id: nextId, type: creatureType, unlockedAt: timestamp, history }]
    : existingCreatures;

  return {
    ...state,
    creatures: newCreatures,
    unlockedPlants: newUnlockedPlants,
    plantHistory: newPlantHistory,
    forest: {
      ...state.forest,
      unlockedPlants: newUnlockedPlants,
    },
  };
}

// Return `count` distinct unowned creature types for the "choose 1 of 3" card.
// Falls back to the full pool if fewer than count remain unowned.
export function pickOnboardingChoices(state, { count = 3, rng = Math.random } = {}) {
  const ownedTypes = new Set((state.creatures ?? []).map((c) => c.type));
  const unowned = PRESTIGE_CREATURES.filter((t) => !ownedTypes.has(t));
  const pool = unowned.length >= count ? unowned : [...PRESTIGE_CREATURES];
  const choices = [];
  const remaining = [...pool];
  for (let i = 0; i < count && remaining.length > 0; i++) {
    const idx = Math.floor(rng() * remaining.length);
    choices.push(remaining.splice(idx, 1)[0]);
  }
  return choices;
}

// Pick one not-yet-unlocked plant for the onboarding gift.
export function pickFirstPlant(state, rng = Math.random) {
  const unlocked = state.unlockedPlants ?? [];
  const locked = UNLOCKABLE_PLANTS.filter((p) => !unlocked.includes(p));
  const pool = locked.length > 0 ? locked : UNLOCKABLE_PLANTS;
  return pool[Math.floor(rng() * pool.length)];
}

// Pick one random plant + one random creature — used by the dev skip button.
export function randomReward(state, rng = Math.random) {
  return {
    plantType: pickFirstPlant(state, rng),
    creatureType: pickOnboardingChoices(state, { count: 1, rng })[0],
  };
}

// ── Core earn ──────────────────────────────────────────────────────────────────

// Earn PP and immediately invest it in growth — PP is a growth budget, not a
// hoarded currency, so anything affordable is spent right away and the
// remainder banks. Returns a new state (never mutates the input).
export function earn(state, pp, options = {}) {
  state = migrateGameState(state);
  const gained = Math.max(0, pp);
  const result = spend(state.forest, state.pp + gained, options);
  return {
    ...state,
    pp: result.pp,
    totalPPEarned: state.totalPPEarned + gained,
    forest: result.forest,
  };
}
