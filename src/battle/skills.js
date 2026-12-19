// Animal abilities (active + passive) for the battle minigame.
//
// PURE: no DOM, no audio, no renderer, no game-state writes — deterministic
// data + functions, unit-tested in test/skills.test.js. The presentation (the
// move-to-target lunge, projectile flight, ability-name text, damage numbers)
// lives in the viewer + renderer and calls in here for the *rules*: what a
// skill is, how much damage it does, which animal has which abilities, and the
// melee/ranged counter relationship.
//
// Each animal has one or more ACTIVE abilities (an attack, usually with
// effects) and one or more PASSIVE abilities (triggered automatically). For now
// every animal has exactly one of each, but everything below is array-shaped so
// adding more later needs no rewrite of the foundation.
//
// Dependency direction is one-way: skills.js -> statusEffects.js (skills
// reference effects by id), never the reverse, so there is no import cycle.

import { getStatusEffect, EFFECT_HOOKS, stacksOf } from "./statusEffects.js";

export const SKILL_KINDS = ["active", "passive"];

// Active attacks are either melee (move to the target and strike) or ranged
// (stay put and send a projectile). The distinction drives the animation flow
// and the counter rules below, and future effects will branch on it.
export const ATTACK_RANGES = ["melee", "ranged"];

// Optional modifiers that change how an ability interacts with the combat
// system. A modifier is set on the skill definition and checked at resolution.
// Currently defined:
//   'swift' — cannot be countered, cannot be dodged, and damage is not
//             modified by debuffs on the attacker or buffs on the target.
export const SKILL_MODIFIERS = ["swift"];

// Damage types control how the damage value interacts with defensive effects.
//   'normal' — affected by modifiers (bleed, fluttered, joy-guard, shields).
//   'pure'   — bypasses all modifiers and shields; cannot be reduced or blocked.
//              Distinct from the 'swift' modifier (which also affects dodge/counter).
export const DAMAGE_TYPES = ["normal", "pure"];

// Passive trigger points are the same vocabulary as status-effect hooks, so the
// two systems speak one language.
export const PASSIVE_TRIGGERS = EFFECT_HOOKS;

const SKILLS = new Map();

// A skill's `effects` entries can be a bare id string or an object. Normalize to
// { id, stacks, target } so application is uniform. target 'self' applies to the
// attacker, anything else applies to the struck target.
function normalizeEffect(e) {
  if (typeof e === "string") return { id: e, stacks: 1, target: "target" };
  return { id: e.id, stacks: e.stacks ?? 1, target: e.target ?? "target" };
}

function normalizeSkill(def) {
  const base = {
    id: def.id,
    name: def.name ?? def.id,
    kind: SKILL_KINDS.includes(def.kind) ? def.kind : "active",
    modifier: SKILL_MODIFIERS.includes(def.modifier) ? def.modifier : null,
    description: def.description ?? null,
    // Status effects this skill applies (normalized; ids into the statusEffects
    // registry).
    effects: (Array.isArray(def.effects) ? def.effects : []).map(normalizeEffect),
    meta: def.meta ?? {},
  };
  if (base.kind === "active") {
    return {
      ...base,
      range: ATTACK_RANGES.includes(def.range) ? def.range : "melee",
      // Base Damage: the ability's raw, hardcoded damage number. There is no
      // Attack stat; final damage is this value plus explicit modifiers applied
      // at resolve time (none yet). Defaults to 0 — set it on every damaging
      // ability.
      baseDamage: def.baseDamage ?? 0,
      // Damage type: 'pure' bypasses all modifiers and shields. 'normal' is the
      // default — affected by bleed, fluttered, joy-guard, and scrappy-shield.
      damageType: DAMAGE_TYPES.includes(def.damageType) ? def.damageType : "normal",
      // Optional custom art keys; null = use the default placeholder animation
      // / projectile (see abilityFrames.js + the renderer).
      animationKey: def.animationKey ?? null,
      projectileKey: def.projectileKey ?? null,
      targeting: def.targeting ?? "single-enemy",
    };
  }
  // passive
  return {
    ...base,
    triggers: Array.isArray(def.triggers) ? def.triggers : [],
    // Optional pure handlers keyed by trigger name; absent for placeholders.
    handlers: def.handlers ?? {},
  };
}

// Register a skill definition. Returns its id.
export function defineSkill(def) {
  if (!def || !def.id) throw new Error("skill needs an id");
  SKILLS.set(def.id, normalizeSkill(def));
  return def.id;
}

export function getSkill(id) {
  return SKILLS.get(id) ?? null;
}

export function listSkills() {
  return [...SKILLS.values()];
}

export function isRangedSkill(skill) {
  return !!skill && skill.kind === "active" && skill.range === "ranged";
}

export function isSwiftSkill(skill) {
  return !!skill && skill.modifier === "swift";
}

// Pure-damage skills bypass all modifiers and shields (but unlike swift, they
// can still be dodged and countered — pure describes the damage only).
export function isPureDamageSkill(skill) {
  return !!skill && skill.kind === "active" && skill.damageType === "pure";
}

// Returns the swindle config if this is a Swindle-type skill, else null.
// { bonusPerTransfer: number }
export function swindleConfigForSkill(skill) {
  return skill?.meta?.swindle ?? null;
}

// Returns true if this is a Big Poke skill (bleed amplification on hit).
export function bigPokeConfigForSkill(skill) {
  return !!(skill?.meta?.bigPoke);
}

// Returns the chain config if this skill chains additional hits, else null.
// { maxChains, radius, damageDecay, requireFullHp }
// requireFullHp: chain only fires when the actor is at full HP (Fast Feather).
export function chainConfigForSkill(skill) {
  const c = skill?.meta?.chain;
  if (!c) return null;
  return {
    maxChains: Math.max(0, c.maxChains ?? 1),
    radius: Math.max(0, c.radius ?? BOUNCING_ACORN_BOUNCE_RADIUS),
    damageDecay: Math.max(0, c.damageDecay ?? 1),
    requireFullHp: c.requireFullHp ?? false,
  };
}

// Returns the random-debuff config if each hit of this skill applies a random
// debuff from a pool, else null. { pool: string[] }
export function randomDebuffConfigForSkill(skill) {
  return skill?.meta?.randomDebuff ?? null;
}

// Returns the AOE config if this skill hits all units in the target pool, else null.
// { targetAll: "enemies" | "allies" }
export function aoeConfigForSkill(skill) {
  return skill?.meta?.aoe ?? null;
}

// Returns the post-hit debuff config if this skill applies a debuff to a random
// target after all hits land, else null. { debuffId, stacks, count }
export function postHitDebuffConfigForSkill(skill) {
  return skill?.meta?.postHitDebuff ?? null;
}

// ---- Generic placeholder actives -------------------------------------------

// The default Base Damage for the generic placeholder abilities.
const BASIC_BASE_DAMAGE = 10;
export const BOUNCING_ACORN_BOUNCE_RADIUS = 20;
export const BOUNCING_ACORN_MAX_BOUNCES = 2;

// Strike — the generic melee ability: move to the target, strike, return. The
// bare placeholder (default hop, no effects) for melee animals without a
// signature ability of their own.
defineSkill({
  id: "strike",
  name: "Strike",
  kind: "active",
  range: "melee",
  baseDamage: BASIC_BASE_DAMAGE,
  animationKey: "impact-blunt",
  projectileKey: null,
  effects: [],
  description: `Deals ${BASIC_BASE_DAMAGE} damage in melee.`,
});

// Shoot - the generic ranged ability. No custom projectile art yet, so it uses
// the default placeholder acorn.
defineSkill({
  id: "shoot",
  name: "Shoot",
  kind: "active",
  range: "ranged",
  baseDamage: BASIC_BASE_DAMAGE,
  animationKey: null,
  projectileKey: "acorn",
  effects: [],
  description: `Deals ${BASIC_BASE_DAMAGE} damage from range.`,
});

// ---- Signature abilities ---------------------------------------------------

defineSkill({
  id: "bouncing-acorn",
  name: "Bouncing Acorn",
  kind: "active",
  range: "ranged",
  baseDamage: 40,
  animationKey: "impact-blunt",
  projectileKey: "acorn",
  effects: [],
  description: "Launches an acorn for 40 damage that chains up to 2 times (20 → 10 per chain hop).",
  meta: {
    chain: {
      radius: BOUNCING_ACORN_BOUNCE_RADIUS,
      maxChains: BOUNCING_ACORN_MAX_BOUNCES,
      damageDecay: 0.5,
      requireFullHp: false,
    },
  },
});

defineSkill({
  id: "sonatina",
  name: "Sonatina",
  kind: "active",
  range: "ranged",
  baseDamage: 20,
  animationKey: "impact-magic",
  projectileKey: "music-note",
  effects: [],
  description: "Fires 2 music notes at enemies for 20 damage each, then heals 2 allies for 20 HP each.",
  meta: {
    multiTarget: {
      damageHits: 2,
      healHits: 2,
      healAmount: 20,
      withReplacement: true,
    },
  },
});

defineSkill({
  id: "gore",
  name: "Gore",
  kind: "active",
  range: "melee",
  baseDamage: 20,
  animationKey: "impact-slash",
  projectileKey: null,
  effects: [{ id: "bleed", stacks: 2, target: "target" }],
  description: "Deals 20 damage and applies 2 stacks of Bleed (10 dmg/stack at turn start; -20% outgoing damage per stack).",
});

defineSkill({
  id: "silly-sting",
  name: "Silly Sting",
  kind: "active",
  range: "melee",
  baseDamage: 20,
  animationKey: "impact-jab",
  projectileKey: null,
  effects: [{ id: "silly", stacks: 1, target: "target" }],
  description: "Deals 20 damage and inflicts Silly — the target's next attack may hit its own allies.",
});

defineSkill({
  id: "spread-joy",
  name: "Spread Joy",
  kind: "active",
  range: "ranged",
  baseDamage: 0,
  animationKey: null,
  projectileKey: "joy",
  effects: [],
  targeting: "support-team",
  description: "Heals all allies for 10% max HP and grants one ally Joy Guard (halves next incoming damage).",
  meta: {
    support: {
      healPercent: 0.1,
      healProjectileCount: 3,
      buffStatus: "joy-guard",
      buffProjectileKey: "joy-guard",
    },
  },
});

// Kick — the Bunny's signature melee ability: a flat 30 Base Damage and applies
// 1 stack of Stun to the target.
defineSkill({
  id: "kick",
  name: "Kick",
  kind: "active",
  range: "melee",
  baseDamage: 30,
  animationKey: "impact-blunt",
  projectileKey: null,
  effects: [{ id: "stun", stacks: 1, target: "target" }],
  description: "Deals 30 damage and Stuns the target, causing it to lose its next action.",
});

// ---- Passives --------------------------------------------------------------

// Swift Wing — Cardinal's signature melee attack. Modifier: swift.
// Cannot be countered or dodged; damage bypasses all modifiers.
defineSkill({
  id: "swift-wing",
  name: "Swift Wing",
  kind: "active",
  range: "melee",
  modifier: "swift",
  baseDamage: 50,
  animationKey: "impact-slash",
  projectileKey: null,
  effects: [],
  description: "Deals 50 damage. Cannot be countered or dodged; damage ignores all modifiers.",
});

// Instinct — placeholder passive (does nothing yet). Exists so every animal can
// carry a passive and the assignment/trigger plumbing is in place.
defineSkill({
  id: "instinct",
  name: "Instinct",
  kind: "passive",
  triggers: [],
  effects: [],
  description: "No special effect.",
});

defineSkill({
  id: "hideaway",
  name: "Hideaway",
  kind: "passive",
  triggers: [],
  effects: [],
  description: "Can only be directly targeted when it's the last living ally. AoE and chain attacks still hit.",
  meta: { targetableOnlyWhenLast: true },
});

defineSkill({
  id: "performer",
  name: "Performer",
  kind: "passive",
  triggers: ["onAttacked"],
  effects: [],
  description: "Counters melee or ranged attacks with Sonatina. Counter actions cannot be countered again.",
  handlers: {
    onAttacked: ({ attackSkill, wasCounter = false }) => {
      if (wasCounter) return {};
      return canCounter(attackSkill?.range, "ranged") ? { counterSkillId: "sonatina" } : {};
    },
  },
});

defineSkill({
  id: "bad-attitude",
  name: "Bad Attitude",
  kind: "passive",
  triggers: ["onAttacked"],
  effects: [],
  description: "1.3× more likely to be targeted. Counters melee attacks with Gore.",
  meta: { targetWeight: 1.3, targetInfluencing: true },
  handlers: {
    onAttacked: ({ attackSkill, wasCounter = false }) => {
      if (wasCounter) return {};
      return canCounter(attackSkill?.range, "melee") ? { counterSkillId: "gore" } : {};
    },
  },
});

defineSkill({
  id: "busy-guy",
  name: "Busy Guy",
  kind: "passive",
  triggers: ["beforeAttack"],
  effects: [],
  description: "20% chance to dodge melee or ranged attacks, avoiding all damage and effects.",
  handlers: {
    beforeAttack: ({ rng = Math.random }) => ({ dodged: rng() < 0.2 }),
  },
});

defineSkill({
  id: "flutter",
  name: "Flutter",
  kind: "passive",
  triggers: ["onAttacked"],
  effects: [],
  description: "When attacked, inflicts Fluttered on the attacker, halving their next attack's damage.",
  handlers: {
    onAttacked: ({ wasCounter = false }) => {
      if (wasCounter) return {};
      return { statusToAttacker: { id: "fluttered", stacks: 1 } };
    },
  },
});

// Scrappy — Cardinal's passive: after attacking, gain a 10-damage shield
// (scrappy-shield, stacks up to 3 = 30 HP total). The shield absorbs incoming
// damage before HP is reduced.
defineSkill({
  id: "scrappy",
  name: "Scrappy",
  kind: "passive",
  triggers: ["afterAttack"],
  effects: [],
  description: "After attacking, gains a 10-damage shield (stacks up to 30). The shield absorbs incoming hits before HP.",
  handlers: {
    afterAttack: () => ({ applyToSelf: { id: "scrappy-shield", stacks: 1 } }),
  },
});

// Lucky Paws — the Bunny's passive: after it attacks, a 50% chance to
// immediately attack the same target again (handled by the controller's
// afterAttack trigger; a single repeat, no chaining).
defineSkill({
  id: "lucky-paws",
  name: "Lucky Paws",
  kind: "passive",
  triggers: ["afterAttack"],
  effects: [],
  description: "50% chance to immediately attack the same target again after each attack.",
  handlers: {
    afterAttack: ({ rng = Math.random }) => ({ repeatAttack: rng() < 0.5 }),
  },
});

// Swindle — Fox's active: steals a debuff off Fox and plants it on the target;
// then steals a buff off the target and takes it for itself. Each transfer
// (debuff push + buff steal) adds 15 bonus damage. Transfers happen before
// damage, using only 1 stack of stackable effects.
defineSkill({
  id: "swindle",
  name: "Swindle",
  kind: "active",
  range: "melee",
  baseDamage: 35,
  animationKey: "impact-slash",
  projectileKey: null,
  effects: [],
  meta: { swindle: { bonusPerTransfer: 15 } },
  description: "Deals 35 damage (+15 per transfer). Removes a random debuff from Fox and applies it to the target; steals a random buff from the target. Each transfer happens before damage.",
});

// Sweet and Spicy — Fox's passive: at the start of every turn (both sides),
// heals a random ally for 20% max HP and deals 20% max HP as pure (unblockable,
// unmodifiable) damage to a random enemy.
defineSkill({
  id: "sweet-and-spicy",
  name: "Sweet and Spicy",
  kind: "passive",
  triggers: ["onTurnStart"],
  effects: [],
  description: "At the start of every turn, heals a random ally for 20% max HP and deals 20% max HP as pure (unblockable) damage to a random enemy.",
  handlers: {
    onTurnStart: () => ({
      healRandomAlly: { percent: 0.20 },
      damageRandomEnemy: { percent: 0.20, damageType: "pure" },
    }),
  },
});

// Big Poke — Hedgehog's active: heavy melee poke with 2 bleed stacks. If the
// target already has any bleed, applies 1 extra stack and deals +50% damage.
defineSkill({
  id: "big-poke",
  name: "Big Poke",
  kind: "active",
  range: "melee",
  baseDamage: 40,
  animationKey: "impact-jab",
  projectileKey: null,
  effects: [{ id: "bleed", stacks: 2, target: "target" }],
  meta: { bigPoke: true },
  description: "Deals 40 damage and applies 2 stacks of Bleed. If the target already has Bleed, applies 1 extra stack and deals +50% damage.",
});

// Spiky Counter — internal counter skill fired by the Spiky Boi passive.
// Pure damage so it bypasses all modifiers and shields.
defineSkill({
  id: "spiky-counter",
  name: "Spikes",
  kind: "active",
  range: "ranged",
  baseDamage: 5,
  damageType: "pure",
  animationKey: "impact-jab",
  projectileKey: null,
  effects: [{ id: "bleed", stacks: 1, target: "target" }],
  description: "Counter: 5 pure damage and 1 stack of Bleed (triggered by Spiky Boi).",
});

// Spiky Boi — Hedgehog's passive: ranged attacks deal -50% damage to Hedgehog;
// melee attacks trigger an immediate counter of 5 pure damage + 1 Bleed stack.
defineSkill({
  id: "spiky-boi",
  name: "Spiky Boi",
  kind: "passive",
  triggers: ["beforeAttack", "onAttacked"],
  effects: [],
  description: "Ranged attacks deal -50% damage. Counters melee attacks with 5 pure damage and 1 stack of Bleed on the attacker.",
  handlers: {
    beforeAttack: ({ attackSkill }) => {
      if (attackSkill?.range === "ranged") return { damageMultiplier: 0.5 };
      return {};
    },
    onAttacked: ({ attackSkill, wasCounter }) => {
      if (wasCounter || attackSkill?.range !== "melee") return {};
      return { counterSkillId: "spiky-counter" };
    },
  },
});

// Fast Feather — Owl's active: pure-damage ranged shot. If Owl is at full HP,
// chains once to a random enemy within bounce radius with no damage decay.
defineSkill({
  id: "fast-feather",
  name: "Fast Feather",
  kind: "active",
  range: "ranged",
  baseDamage: 40,
  damageType: "pure",
  animationKey: "impact-jab",
  projectileKey: null,
  effects: [],
  meta: {
    chain: { maxChains: 1, radius: BOUNCING_ACORN_BOUNCE_RADIUS, damageDecay: 1, requireFullHp: true },
  },
  description: "Deals 40 pure damage. If Owl is at full HP, chains once to a random enemy within range with no damage decay.",
});

// Bad Friend — Owl's passive: at the start of Owl's team's turn, if Owl is not
// at full HP, swaps HP percentages with a random full-HP ally (Owl takes their
// 100% and the ally drops to Owl's previous %).
defineSkill({
  id: "bad-friend",
  name: "Bad Friend",
  kind: "passive",
  triggers: ["onTurnStart"],
  effects: [],
  description: "At the start of your team's turn, if Owl is below full HP, swaps HP percentages with a random full-HP ally.",
  handlers: {
    onTurnStart: () => ({ badFriendSwap: true }),
  },
});

// Fairy Dust — Fairy's active: 10-damage ranged shot that chains twice (3 total
// hits). Each hit applies one random debuff from {bleed, paralyze, stun, silly}.
// The same debuff can be picked on multiple hits. Chaining uses bounce radius.
defineSkill({
  id: "fairy-dust",
  name: "Fairy Dust",
  kind: "active",
  range: "ranged",
  baseDamage: 10,
  animationKey: "impact-magic",
  projectileKey: null,
  effects: [],
  meta: {
    chain: { maxChains: 2, radius: BOUNCING_ACORN_BOUNCE_RADIUS, damageDecay: 1, requireFullHp: false },
    randomDebuff: { pool: ["bleed", "paralyze", "stun", "silly"] },
  },
  description: "Deals 10 damage and chains twice (3 hits total). Each hit randomly applies Bleed, Paralyze, Stun, or Silly (1 stack) to the target.",
});

// Cleanse — Fairy's passive: at the start of your team's turn, removes one
// random debuff stack from a random ally who has debuffs. That ally is then
// healed for 20% of their max HP.
defineSkill({
  id: "cleanse",
  name: "Cleanse",
  kind: "passive",
  triggers: ["onTurnStart"],
  effects: [],
  description: "At the start of your turn, removes a random debuff stack from a random ally with debuffs and heals them for 20% max HP.",
  handlers: {
    onTurnStart: () => ({ cleanseTeam: true }),
  },
});

// Blep — Frog's active: melee poke that applies 2 Paralyze stacks. Paralyzed
// units cannot perform melee attacks or melee counter-attacks; a stack is
// consumed each time a blocked action is attempted.
defineSkill({
  id: "blep",
  name: "Blep",
  kind: "active",
  range: "melee",
  baseDamage: 30,
  animationKey: "impact-splat",
  projectileKey: null,
  effects: [{ id: "paralyze", stacks: 2, target: "target" }],
  description: "Deals 30 damage and applies 2 stacks of Paralyze. Paralyzed units cannot perform or counter with melee attacks (1 stack consumed per blocked action).",
});

// Positive Mentality — Frog's passive: any debuff that would be applied to Frog
// is intercepted in the controller. Instead, Frog gains 1 Empowered stack
// (+50% damage on next attack) and a Joy Guard (50% damage reduction on next
// hit). The interception is handled per effect application event (not per stack).
defineSkill({
  id: "positive-mentality",
  name: "Positive Mentality",
  kind: "passive",
  triggers: [],
  effects: [],
  description: "Converts any incoming debuff into Empowered (+50% damage next attack) and a 50% damage shield for the next hit received.",
});

// Unsettling Aura — Eldritch Horror's active: swift+pure ranged AOE that hits
// every living enemy for 10 damage, then applies Silly to one random opponent.
// Swift: cannot be dodged or countered. Pure: bypasses all modifiers and shields.
defineSkill({
  id: "unsettling-aura",
  name: "Unsettling Aura",
  kind: "active",
  range: "ranged",
  modifier: "swift",
  damageType: "pure",
  baseDamage: 10,
  animationKey: "impact-magic",
  projectileKey: null,
  effects: [],
  description: "Deals 10 pure+swift damage to all opponents. Cannot be dodged or countered; bypasses all modifiers. Applies Silly to one random opponent.",
  meta: {
    aoe: { targetAll: "enemies" },
    postHitDebuff: { debuffId: "silly", stacks: 1, count: 1 },
  },
});

// Creepy — Eldritch Horror's passive: 50% less likely to be directly targeted.
// Counters any melee or ranged attack with Unsettling Aura (swift, so the
// counter itself cannot be countered or dodged).
defineSkill({
  id: "creepy",
  name: "Creepy",
  kind: "passive",
  triggers: ["onAttacked"],
  effects: [],
  description: "50% less likely to be targeted. Counters any melee or ranged attack with Unsettling Aura.",
  meta: { targetWeight: 0.5 },
  handlers: {
    onAttacked: ({ wasCounter = false }) => {
      if (wasCounter) return {};
      return { counterSkillId: "unsettling-aura" };
    },
  },
});

export const DEFAULT_MELEE_ACTIVE = "strike";
export const DEFAULT_RANGED_ACTIVE = "shoot";
export const DEFAULT_PASSIVE = "instinct";

// ---- Per-creature ability assignment ---------------------------------------
// type -> { actives: [skillId, ...], passives: [skillId, ...] }. One of each for
// now; the array shape means adding more is just a longer list. Any creature
// not listed falls back to Strike + the placeholder passive.

const RANGED_TYPES = [];
// Generic melee animals get the placeholder Strike.
const MELEE_TYPES = [];

export const CREATURE_ABILITIES = {
  squirrel: { actives: ["bouncing-acorn"], passives: ["hideaway"] },
  songbird: { actives: ["sonatina"], passives: ["performer"] },
  deer: { actives: ["gore"], passives: ["bad-attitude"] },
  bumblebee: { actives: ["silly-sting"], passives: ["busy-guy"] },
  // Fox: Swindle (debuff-push + buff-steal melee) + Sweet and Spicy (turn-start heal/dmg).
  fox: { actives: ["swindle"], passives: ["sweet-and-spicy"] },
  // Hedgehog: Big Poke (bleed amplifier) + Spiky Boi (ranged reduction + melee counter).
  hedgehog: { actives: ["big-poke"], passives: ["spiky-boi"] },
  // Owl: Fast Feather (pure ranged, chains at full HP) + Bad Friend (HP-swap on turn start).
  owl: { actives: ["fast-feather"], passives: ["bad-friend"] },
  // Fairy: Fairy Dust (ranged, chains 2×, random debuff per hit) + Cleanse (team debuff removal on turn start).
  fairy: { actives: ["fairy-dust"], passives: ["cleanse"] },
  // Frog: Blep (melee, 2 Paralyze) + Positive Mentality (debuff→Empowered+JoyGuard).
  frog: { actives: ["blep"], passives: ["positive-mentality"] },
  butterfly: { actives: ["spread-joy"], passives: ["flutter"] },
  // Cardinal: Swift Wing (50 dmg, swift modifier) + Scrappy (shield on attack).
  cardinal: { actives: ["swift-wing"], passives: ["scrappy"] },
  // Eldritch Horror: Unsettling Aura (swift+pure AOE, post-hit Silly) + Creepy (low target weight, counters any attack).
  "eldritch-horror": { actives: ["unsettling-aura"], passives: ["creepy"] },
  ...Object.fromEntries(RANGED_TYPES.map((type) => [type, { actives: ["shoot"], passives: ["instinct"] }])),
  ...Object.fromEntries(MELEE_TYPES.map((type) => [type, { actives: ["strike"], passives: ["instinct"] }])),
  // Bunny: Kick (30 Base Damage, stun) + Lucky Paws (chance to attack twice).
  bunny: { actives: ["kick"], passives: ["lucky-paws"] },
};

export function abilitiesForType(type) {
  return CREATURE_ABILITIES[type] ?? { actives: [DEFAULT_MELEE_ACTIVE], passives: [DEFAULT_PASSIVE] };
}

export function activeSkillsForType(type) {
  return abilitiesForType(type).actives.map(getSkill).filter(Boolean);
}

export function passiveSkillsForType(type) {
  return abilitiesForType(type).passives.map(getSkill).filter(Boolean);
}

// The one active a unit attacks with this turn (the first, while units have a
// single active). When units carry multiple actives + a chooser, this becomes
// "the selected active".
export function primaryActiveForType(type) {
  return activeSkillsForType(type)[0] ?? getSkill(DEFAULT_MELEE_ACTIVE);
}

// Resolve the active skill a *unit* attacks with. Units carry `actives` (ids);
// fall back to their type, then to Kick, so this never returns null.
export function activeSkillForUnit(unit) {
  const id = unit?.actives?.[0];
  return getSkill(id) ?? primaryActiveForType(unit?.type) ?? getSkill(DEFAULT_MELEE_ACTIVE);
}

// ---- Combat math (pure) ----------------------------------------------------

// An ability's damage = its Base Damage (the raw number on the ability). There
// is no Attack stat. Explicit modifiers (attacker buffs, target defenses) are
// applied later in resolveSkillAttack, not here.
export function skillDamage(skill) {
  return Math.max(0, Math.round(skill?.baseDamage ?? 0));
}

// Damage dealt on a given chain hop (0 = primary hit, 1 = first chain, etc.).
export function chainDamageForHit(skill, hitIndex) {
  const config = chainConfigForSkill(skill);
  const decay = config ? config.damageDecay : 1;
  return Math.max(0, Math.round(skillDamage(skill) * (decay ** Math.max(0, hitIndex))));
}

// Deprecated alias — no skills use meta.bounce anymore; all chains use meta.chain.
export function bounceConfigForSkill(_skill) { return null; }
export function bounceDamageForHit(skill, hitIndex) { return chainDamageForHit(skill, hitIndex); }

export function multiTargetConfigForSkill(skill) {
  const multi = skill?.meta?.multiTarget;
  if (!multi) return null;
  return {
    damageHits: Math.max(0, multi.damageHits ?? 0),
    healHits: Math.max(0, multi.healHits ?? 0),
    healAmount: Math.max(0, multi.healAmount ?? 0),
    withReplacement: multi.withReplacement ?? true,
  };
}

export function supportConfigForSkill(skill) {
  const support = skill?.meta?.support;
  if (!support) return null;
  return {
    healPercent: Math.max(0, support.healPercent ?? 0),
    healProjectileCount: Math.max(0, support.healProjectileCount ?? 0),
    buffStatus: support.buffStatus ?? null,
    buffProjectileKey: support.buffProjectileKey ?? skill?.projectileKey ?? null,
  };
}

export function resolveSkillHeal(skill, healer, recipient, opts = {}) {
  const amount = Math.max(0, Math.round(
    opts.amount
      ?? multiTargetConfigForSkill(skill)?.healAmount
      ?? ((supportConfigForSkill(skill)?.healPercent ?? 0) * (recipient?.maxHp ?? 0)),
  ));
  const hp = Math.max(0, recipient?.hp ?? 0);
  const maxHp = Math.max(hp, recipient?.maxHp ?? hp);
  return { amount, targetHp: Math.min(maxHp, hp + amount) };
}

// Pick the active a unit attacks with this turn: a random choice from its
// `actives` pool (one today, scales to many). Falls back to the unit's type,
// then Strike, so it never returns null. rng is injectable for tests.
export function pickActiveSkill(unit, rng = Math.random) {
  const pool = (unit?.actives ?? []).map(getSkill).filter(Boolean);
  if (pool.length === 0) return activeSkillForUnit(unit);
  return pool[Math.floor(rng() * pool.length)];
}

// The status effects a skill applies on hit, normalized to { id, stacks, target }.
export function skillEffectApplications(skill) {
  return skill?.effects ?? [];
}

export function targetWeightForUnit(unit) {
  let weight = 1;
  for (const id of unit?.passives ?? []) {
    const skill = getSkill(id);
    const targetWeight = skill?.meta?.targetWeight;
    if (typeof targetWeight === "number" && Number.isFinite(targetWeight) && targetWeight > 0) {
      weight *= targetWeight;
    }
  }
  return weight;
}

// Resolve one attack (the act of executing a damaging ability) without
// mutating: returns the damage dealt and the target's resulting HP. `attacker`
// and `target` are the seam where future explicit modifiers (attacker buffs,
// target defenses via the modifyDamage hook) will adjust the Base Damage; today
// the damage is simply the ability's Base Damage.
export function resolveSkillAttack(skill, attacker, target, opts = {}) {
  const base = Math.max(0, Math.round(opts.damage ?? skillDamage(skill)));
  // Swift and pure both bypass all damage modifiers; swift also affects dodge/counter.
  if (isSwiftSkill(skill) || isPureDamageSkill(skill)) {
    return { damage: base, targetHp: Math.max(0, (target?.hp ?? 0) - base) };
  }
  const bleedStacks = stacksOf(attacker?.effects, "bleed");
  const flutterStacks = stacksOf(attacker?.effects, "fluttered");
  const joyGuardStacks = stacksOf(target?.effects, "joy-guard");
  let damage = base;
  damage = Math.max(0, Math.round(damage * Math.max(0, 1 - bleedStacks * 0.2)));
  if (flutterStacks > 0) damage = Math.max(0, Math.round(damage * 0.5));
  if (joyGuardStacks > 0) damage = Math.max(0, Math.round(damage * 0.5));
  return { damage, targetHp: Math.max(0, (target?.hp ?? 0) - damage) };
}

// ---- Melee vs ranged counter framework -------------------------------------
// Can an attack of `attackRange` be countered by a counter of `counterRange`?
//  - melee attacks can be countered by melee OR ranged
//  - ranged attacks can only be countered by ranged
//  - a specific skill/passive/buff/debuff can override via { anyRange: true }
// (The counter system itself isn't wired up yet — this is the rule it will use.)
export function canCounter(attackRange, counterRange, { anyRange = false } = {}) {
  if (anyRange) return true;
  if (attackRange === "melee") return counterRange === "melee" || counterRange === "ranged";
  if (attackRange === "ranged") return counterRange === "ranged";
  return false;
}

// ---- Passive hook runner (foundation) --------------------------------------
// Walk a unit's passive skills and run any handler for `trigger`, threading a
// context object through. Placeholder passives have no handlers, so this is a
// no-op today — but it's the seam the battle loop will call (onBattleStart,
// onAttacked, modifyDamage, …). Pure: handlers return a (possibly new) context.
//
// The returned context also carries `fired: [{ id, name }]` — the passives
// whose handler produced a meaningful result this run (an object with at least
// one truthy value, so e.g. `{ dodged: false }` does NOT count as firing).
// The presentation uses this to announce activating passives by name without
// re-implementing the walk.
export function runPassiveTrigger(unit, trigger, context = {}) {
  let ctx = { ...context };
  const fired = [];
  for (const id of unit?.passives ?? []) {
    const skill = getSkill(id);
    const handler = skill?.handlers?.[trigger];
    if (typeof handler === "function") {
      const result = handler({ ...ctx, unit, skill });
      if (result) {
        ctx = { ...ctx, ...result };
        if (Object.values(result).some(Boolean)) fired.push({ id: skill.id, name: skill.name });
      }
    }
  }
  ctx.fired = fired;
  return ctx;
}

// Convenience for tests / tooling: resolve a skill's effect ids to their
// statusEffects defs. (Proves the cross-module skills <-> statusEffects
// integration is reachable + testable.)
export function skillEffectDefs(skill) {
  return (skill?.effects ?? []).map((e) => getStatusEffect(e.id)).filter(Boolean);
}
