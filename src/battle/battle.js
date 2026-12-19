// Pure battle rules for the forest minigame.
//
// This module holds the *rules* of a battle — party selection, unit/enemy
// construction, whose-turn-gets-how-many-actions, damage, and win/lose — as
// deterministic functions over plain data. It has no DOM, no audio, no
// renderer, and no game-state writes, so it can be unit-tested in Node like
// `src/core/*`. The presentation (buttons, sound, lunge animations, async turn
// sequencing) stays in the viewer (`src/newtab/newtab.js`) and calls in here.
//
// Anything that needs randomness takes an injectable `rng` (defaulting to
// Math.random) so tests can pin it down.

import { PRESTIGE_CREATURES } from "../core/economy.js";
import { abilitiesForType, targetWeightForUnit } from "./skills.js";
import { stacksOf } from "./statusEffects.js";

// Starter party for a fresh player, and the per-side cap.
export const BATTLE_PARTY_TYPES = ["squirrel", "bunny"];
export const BATTLE_PARTY_MAX = 5;

// Placeholder unit stats. HP only — there is NO "Attack" stat. Damage comes
// entirely from each ability's Base Damage (the raw number on the ability; see
// skills.js) plus explicit modifiers. Per-creature stat overrides live in
// BATTLE_TYPE_STATS.
export const BATTLE_DEFAULTS = { maxHp: 100 };
export const BATTLE_TYPE_STATS = {
  deer: { maxHp: 120 },
  cardinal: { maxHp: 110 },
  "eldritch-horror": { maxHp: 90 },
};

// Enemies are drawn from the existing animal cast.
export const BATTLE_ENEMY_TYPES = PRESTIGE_CREATURES;

// ---- Small shared helpers --------------------------------------------------

export function idsEqual(a, b) {
  if (a.length !== b.length) return false;
  return a.every((id, i) => id === b[i]);
}

export function battleUnitName(type) {
  const words = String(type ?? "")
    .split("-")
    .flatMap((part) => part.split(/\s+/))
    .filter(Boolean);
  if (words.length === 0) return "Ally";
  return words.map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");
}

// ---- Party selection -------------------------------------------------------

// Clean a list of selected creature ids against what the player actually owns:
// drop unknown/duplicate ids, cap at BATTLE_PARTY_MAX. If nothing valid is
// left, fall back to the starter party types (squirrel/bunny) when owned.
export function normalizeBattlePartyIds(ids, creatures) {
  const owned = Array.isArray(creatures) ? creatures : [];
  const validIds = new Set(owned.map((c) => c.id));
  const seen = new Set();
  const cleaned = [];

  for (const id of Array.isArray(ids) ? ids : []) {
    if (!validIds.has(id) || seen.has(id)) continue;
    seen.add(id);
    cleaned.push(id);
    if (cleaned.length >= BATTLE_PARTY_MAX) return cleaned;
  }

  if (cleaned.length > 0) return cleaned;

  for (const type of BATTLE_PARTY_TYPES) {
    const creature = owned.find((c) => c.type === type);
    if (!creature || seen.has(creature.id)) continue;
    seen.add(creature.id);
    cleaned.push(creature.id);
    if (cleaned.length >= BATTLE_PARTY_MAX) break;
  }

  return cleaned;
}

// Ensure a saved state has the starter battle creatures (squirrel/bunny),
// injecting any that are missing so a brand-new player always has a party.
// Preferred ids 1/2 are used when free; injected rewards carry no unlock
// history. Returns the input unchanged when nothing is missing.
export function withStarterBattleCreatures(saved) {
  const creatures = Array.isArray(saved.creatures) ? saved.creatures : [];
  const ownedTypes = new Set(creatures.map((c) => c.type));
  const missingTypes = BATTLE_PARTY_TYPES.filter((type) => !ownedTypes.has(type));
  if (missingTypes.length === 0) return saved;

  const usedIds = new Set(creatures.map((c) => c.id));
  let nextId = creatures.length > 0 ? Math.max(...creatures.map((c) => c.id)) + 1 : 1;
  const additions = missingTypes.map((type) => {
    const preferredId = type === "squirrel" ? 1 : 2;
    const id = usedIds.has(preferredId) ? nextId++ : preferredId;
    usedIds.add(id);
    return { id, type, unlockedAt: null, history: null };
  });

  return { ...saved, creatures: [...creatures, ...additions] };
}

// ---- Battle construction ---------------------------------------------------

// Generate `count` enemy types (clamped to 1..BATTLE_PARTY_MAX) drawn at
// random from `types`.
export function buildBattleEnemyTypes(count, rng = Math.random, types = BATTLE_ENEMY_TYPES) {
  const n = Math.min(BATTLE_PARTY_MAX, Math.max(1, count));
  return Array.from({ length: n }, (_, i) =>
    types[Math.floor(rng() * types.length)] ?? types[i % types.length],
  );
}

// Build the battle state object from the chosen party and staged enemies.
// `enemies` are `{ id, type }` (as reported by the renderer). `displayName`
// maps a type to a readable label for the enemy roster.
export function createBattle({
  id,
  partyCreatures,
  enemies,
  displayName = battleUnitName,
  rng = Math.random,
}) {
  const statsForType = (type) => ({ ...BATTLE_DEFAULTS, ...(BATTLE_TYPE_STATS[type] ?? {}) });
  return {
    id,
    allies: partyCreatures.map((creature) => {
      const stats = statsForType(creature.type);
      return {
        id: creature.id,
        type: creature.type,
        name: battleUnitName(creature.type),
        side: "ally",
        hp: stats.maxHp,
        maxHp: stats.maxHp,
        ...abilitiesForType(creature.type), // { actives: [...], passives: [...] }
        effects: [], // active buffs/debuffs/status (see statusEffects.js)
      };
    }),
    enemies: enemies.map((enemy, i) => {
      const stats = statsForType(enemy.type);
      return {
        id: enemy.id,
        type: enemy.type,
        name: `${displayName(enemy.type)} ${i + 1}`,
        side: "enemy",
        hp: stats.maxHp,
        maxHp: stats.maxHp,
        ...abilitiesForType(enemy.type),
        effects: [],
      };
    }),
    turn: null,
    phase: "ready",
    log: [],
    keyTonic: 52 + Math.floor(rng() * 13),
    drill: null,
  };
}

// ---- Combat rules ----------------------------------------------------------

export function livingUnits(units) {
  return units.filter((u) => u.hp > 0);
}

export function hasHideaway(unit) {
  return Array.isArray(unit?.passives) && unit.passives.includes("hideaway");
}

export function targetableUnits(units) {
  const live = livingUnits(units);
  const directTargets = live.filter((unit) => !hasHideaway(unit));
  return directTargets.length > 0 ? directTargets : live;
}

export function attackTargetPoolFor(actor, actors, targets) {
  if (stacksOf(actor?.effects, "silly") <= 0) return targets;
  const allies = livingUnits(actors).filter((unit) => unit.id !== actor?.id);
  return [...targets, ...allies];
}

export function pickRandomLiving(units, rng = Math.random) {
  const live = livingUnits(units);
  return live.length ? live[Math.floor(rng() * live.length)] : null;
}

export function pickRandomTargetable(units, rng = Math.random) {
  const targets = targetableUnits(units);
  return pickWeightedUnit(targets, rng);
}

export function pickRandomUnitsWithReplacement(units, count, rng = Math.random) {
  const live = livingUnits(units);
  const n = Math.max(0, count ?? 0);
  if (live.length === 0 || n === 0) return [];
  return Array.from({ length: n }, () => live[Math.floor(rng() * live.length)]);
}

export function pickRandomTargetableWithReplacement(units, count, rng = Math.random) {
  const targets = targetableUnits(units);
  const n = Math.max(0, count ?? 0);
  if (targets.length === 0 || n === 0) return [];
  return Array.from({ length: n }, () => pickWeightedUnit(targets, rng));
}

export function pickWeightedUnit(units, rng = Math.random) {
  const pool = Array.isArray(units) ? units : [];
  if (pool.length === 0) return null;
  const weights = pool.map((unit) => Math.max(0, targetWeightForUnit(unit)));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) return pool[Math.floor(rng() * pool.length)];
  let roll = rng() * total;
  for (let i = 0; i < pool.length; i++) {
    roll -= weights[i];
    if (roll < 0) return pool[i];
  }
  return pool[pool.length - 1];
}

// Like pickBounceTarget but picks uniformly at random among valid candidates in
// radius rather than nearest-first. Used by Fast Feather's conditional chain.
export function pickRandomBounceTarget(units, lastTarget, alreadyHitIds, positionFor, radius, rng = Math.random) {
  if (!lastTarget || typeof positionFor !== "function" || radius <= 0) return null;
  const origin = positionFor(lastTarget);
  if (!origin) return null;
  const hitIds = alreadyHitIds instanceof Set ? alreadyHitIds : new Set(alreadyHitIds ?? []);
  const candidates = [];
  for (const unit of livingUnits(units)) {
    if (hitIds.has(unit.id)) continue;
    const pos = positionFor(unit);
    if (!pos) continue;
    const distance = Math.hypot(
      (pos.wx ?? pos.x ?? 0) - (origin.wx ?? origin.x ?? 0),
      (pos.wy ?? pos.y ?? 0) - (origin.wy ?? origin.y ?? 0),
    );
    if (distance <= radius) candidates.push(unit);
  }
  return candidates.length > 0 ? candidates[Math.floor(rng() * candidates.length)] : null;
}

export function pickBounceTarget(units, lastTarget, alreadyHitIds, positionFor, radius) {
  if (!lastTarget || typeof positionFor !== "function" || radius <= 0) return null;
  const origin = positionFor(lastTarget);
  if (!origin) return null;
  const hitIds = alreadyHitIds instanceof Set ? alreadyHitIds : new Set(alreadyHitIds ?? []);
  let best = null;
  let bestDistance = Infinity;

  for (const unit of livingUnits(units)) {
    if (hitIds.has(unit.id)) continue;
    const pos = positionFor(unit);
    if (!pos) continue;
    const distance = Math.hypot((pos.wx ?? pos.x ?? 0) - (origin.wx ?? origin.x ?? 0),
      (pos.wy ?? pos.y ?? 0) - (origin.wy ?? origin.y ?? 0));
    if (distance > radius) continue;
    if (distance < bestDistance) {
      best = unit;
      bestDistance = distance;
    }
  }

  return best;
}

// How many actions the acting side gets this turn. A correct interval answer
// rewards the player (2 vs 1) and blunts the enemy (1 vs 2 on a miss).
export function actionCountFor(isPlayerTurn, correct) {
  if (isPlayerTurn) return correct ? 2 : 1;
  return correct ? 1 : 2;
}

// (Damage resolution now lives in skills.js `resolveSkillAttack`, driven by an
// ability's Base Damage — there is no Attack stat to read here.)

// "win" when every enemy is down, "lose" when every ally is down, else null.
// Enemies are checked first, so a simultaneous wipe reads as a win.
export function battleOutcome(allies, enemies) {
  if (livingUnits(enemies).length === 0) return "win";
  if (livingUnits(allies).length === 0) return "lose";
  return null;
}
