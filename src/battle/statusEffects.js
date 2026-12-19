// Buffs, debuffs, and status effects for the battle minigame.
//
// PURE: no DOM, no audio, no renderer, no game-state writes — deterministic
// data + functions, unit-tested in test/statusEffects.test.js (the same
// Layer-1 discipline as src/core/* and src/battle/battle.js). The presentation
// (icons, tick animations) lives in the viewer/renderer and calls in here.
//
// This is the foundation: the registry, the per-unit effect instances, and the
// apply/tick/stacking rules, plus a few example effects to exercise the shape.
// `src/battle/skills.js` references effects by id (one-directional: skills ->
// statusEffects, never the reverse, so there is no import cycle).

// Three broad categories. `buff` helps the holder, `debuff` hurts them, and
// `status` is a neutral condition (stun/root/mark/etc.).
export const STATUS_KINDS = ["buff", "debuff", "status"];

// The points in a battle where an effect (or a passive skill) can act. Effect
// definitions implement any subset of these as `hooks`; the battle loop calls
// the matching hook at the right moment. Passive skills reuse the same names
// (see skills.js) so the two systems share one vocabulary.
export const EFFECT_HOOKS = [
  "onBattleStart",
  "onTurnStart",
  "onTurnEnd",
  "beforeAttack",
  "afterAttack",
  "onAttacked",
  "modifyDamage",
  "modifyCounter",
  "onDeath",
];

// How a re-applied effect combines with an existing one of the same id.
//  - "refresh": reset the duration, keep one instance (most buffs/debuffs)
//  - "stack":   add a stack (up to maxStacks) and refresh duration
//  - "unique":  ignore the new application if one is already present
export const STACKING_POLICIES = ["refresh", "stack", "unique"];

const REGISTRY = new Map();

function normalizeDef(def) {
  return {
    id: def.id,
    name: def.name ?? def.id,
    kind: STATUS_KINDS.includes(def.kind) ? def.kind : "status",
    description: def.description ?? null,
    // null duration = lasts until explicitly removed (e.g. a permanent mark).
    duration: def.duration ?? null,
    stacking: STACKING_POLICIES.includes(def.stacking) ? def.stacking : "refresh",
    maxStacks: def.maxStacks ?? 1,
    // Default rule: every effect is wiped at the end of the round. Effects that
    // outlive the round (e.g. Stun, which is consumed by a lost action instead)
    // set persistsThroughRound: true. See clearRoundEnd().
    persistsThroughRound: def.persistsThroughRound ?? false,
    hooks: def.hooks ?? {},
    meta: def.meta ?? {},
  };
}

// Register an effect definition. Returns its id so callers can collect ids.
export function defineStatusEffect(def) {
  if (!def || !def.id) throw new Error("status effect needs an id");
  REGISTRY.set(def.id, normalizeDef(def));
  return def.id;
}

export function getStatusEffect(id) {
  return REGISTRY.get(id) ?? null;
}

export function hasStatusEffectDef(id) {
  return REGISTRY.has(id);
}

export function listStatusEffects() {
  return [...REGISTRY.values()];
}

// A live effect on a unit. Kept as plain data so a unit's `effects` array is
// JSON-serializable. `remaining` counts down each turn (null = permanent).
export function createStatusInstance(id, opts = {}) {
  const def = getStatusEffect(id);
  if (!def) return null;
  // An explicit `duration: null` means permanent; omitting it uses the def's
  // default. (`??` can't tell the two apart, so check presence.)
  const remaining = "duration" in opts ? opts.duration : def.duration;
  return {
    id,
    name: def.name,
    kind: def.kind,
    remaining,
    stacks: Math.min(opts.stacks ?? 1, def.maxStacks),
    source: opts.source ?? null,
  };
}

// Apply an effect to a unit's effect list, honouring the stacking policy.
// Non-mutating: returns a NEW array (the caller assigns it back).
export function applyStatus(effects, id, opts = {}) {
  const def = getStatusEffect(id);
  if (!def) return Array.isArray(effects) ? effects : [];
  const list = Array.isArray(effects) ? effects : [];
  const idx = list.findIndex((e) => e.id === id);

  if (idx === -1) {
    const inst = createStatusInstance(id, opts);
    return inst ? [...list, inst] : list;
  }

  if (def.stacking === "unique") return list;

  const existing = list[idx];
  const refreshed = {
    ...existing,
    remaining: opts.duration ?? def.duration,
    stacks: def.stacking === "stack"
      ? Math.min(existing.stacks + (opts.stacks ?? 1), def.maxStacks)
      : existing.stacks,
    source: opts.source ?? existing.source,
  };
  const next = list.slice();
  next[idx] = refreshed;
  return next;
}

// Remove an effect by id. Non-mutating.
export function removeStatus(effects, id) {
  const list = Array.isArray(effects) ? effects : [];
  return list.filter((e) => e.id !== id);
}

// How many stacks of an effect a unit has (0 if absent).
export function stacksOf(effects, id) {
  const e = (Array.isArray(effects) ? effects : []).find((x) => x.id === id);
  return e ? e.stacks : 0;
}

// Consume `n` stacks of an effect; drop it entirely when it hits zero.
// Non-mutating. Used by Stun (one stack burned per lost action).
export function consumeStack(effects, id, n = 1) {
  const list = Array.isArray(effects) ? effects : [];
  const idx = list.findIndex((e) => e.id === id);
  if (idx === -1) return list;
  const stacks = list[idx].stacks - n;
  const next = list.slice();
  if (stacks <= 0) next.splice(idx, 1);
  else next[idx] = { ...list[idx], stacks };
  return next;
}

// End-of-round cleanup: every effect is wiped unless its definition opts out
// with persistsThroughRound (e.g. Stun). Non-mutating.
export function clearRoundEnd(effects) {
  return (Array.isArray(effects) ? effects : []).filter(
    (e) => getStatusEffect(e.id)?.persistsThroughRound,
  );
}

export function clearSideTurnEnd(effects) {
  return (Array.isArray(effects) ? effects : []).filter(
    (e) => !getStatusEffect(e.id)?.meta?.clearOnSideTurnEnd,
  );
}

// Advance one turn: decrement finite durations and drop the expired. Permanent
// effects (remaining == null) are kept. Non-mutating; returns the surviving
// list plus the ids that expired this turn (so the caller can fire onExpire/
// log/animation later).
export function tickStatuses(effects) {
  const list = Array.isArray(effects) ? effects : [];
  const kept = [];
  const expired = [];
  for (const e of list) {
    if (e.remaining == null) { kept.push(e); continue; }
    const remaining = e.remaining - 1;
    if (remaining <= 0) expired.push(e.id);
    else kept.push({ ...e, remaining });
  }
  return { effects: kept, expired };
}

// ---- Example effects (scaffolding) -----------------------------------------
// A small representative set so the framework has something concrete to test
// and so skills can reference real ids. These are placeholders — balance and
// the actual hook wiring into the battle loop are future work.

defineStatusEffect({
  id: "poison",
  name: "Poison",
  kind: "debuff",
  description: "Deals 2 damage per stack at the end of each turn. Stacks up to 3.",
  duration: 3,
  stacking: "stack",
  maxStacks: 3,
  hooks: { onTurnEnd: ({ stacks = 1 }) => ({ damage: 2 * stacks }) },
});

defineStatusEffect({
  id: "guard",
  name: "Guard",
  kind: "buff",
  description: "Halves all incoming damage for 2 turns.",
  duration: 2,
  stacking: "refresh",
  hooks: { modifyDamage: (dmg) => Math.ceil(dmg * 0.5) },
});

defineStatusEffect({
  id: "regen",
  name: "Regen",
  kind: "buff",
  description: "Heals 4 HP at the start of each turn for 3 turns.",
  duration: 3,
  stacking: "refresh",
  hooks: { onTurnStart: () => ({ heal: 4 }) },
});

// Stun — a control status that outlives the round. While a unit has >=1 stack,
// the next time it is selected to act that action is lost and one stack is
// consumed (see the battle controller). It does NOT clear at round end; it
// drains one stack per lost action, so 2 stacks = 2 lost actions.
defineStatusEffect({
  id: "stun",
  name: "Stun",
  kind: "debuff",
  description: "Causes the holder to lose its next action. Each stack = one lost action.",
  duration: null,
  stacking: "stack",
  maxStacks: 9,
  persistsThroughRound: true,
});

// Bleed - a persistent debuff that hurts at the start of the holder's side turn,
// then loses one stack. Each remaining stack also reduces outgoing damage.
defineStatusEffect({
  id: "bleed",
  name: "Bleed",
  kind: "debuff",
  description: "Deals 10 damage per stack at the start of the holder's turn (then loses 1 stack). Each remaining stack also reduces outgoing damage by 20%.",
  duration: null,
  stacking: "stack",
  maxStacks: 9,
  persistsThroughRound: true,
  hooks: {
    onTurnStart: ({ stacks = 1 }) => ({ damage: 10 * stacks, consumeStacks: 1 }),
    modifyDamage: (damage, { stacks = 1 } = {}) => Math.max(0, Math.round(damage * Math.max(0, 1 - stacks * 0.2))),
  },
});

// Silly - a non-stacking confusion debuff. The next time the holder attacks,
// its own living allies are added to its target pool. It clears when the
// holder's side turn ends.
defineStatusEffect({
  id: "silly",
  name: "Silly",
  kind: "debuff",
  description: "The holder's next attack also targets its own living allies. Clears at the end of the holder's side turn.",
  duration: null,
  stacking: "unique",
  maxStacks: 1,
  persistsThroughRound: true,
  meta: { clearOnSideTurnEnd: true, mixesAllyTargets: true },
});

defineStatusEffect({
  id: "joy-guard",
  name: "Joy Guard",
  kind: "buff",
  description: "Reduces the next incoming hit by 50%. Consumed on use.",
  duration: null,
  stacking: "unique",
  maxStacks: 1,
  persistsThroughRound: true,
  meta: { consumeOnAttacked: true },
  hooks: {
    modifyIncomingDamage: (damage) => Math.max(0, Math.round(damage * 0.5)),
  },
});

// Scrappy Shield — Cardinal's defensive buff, gained after each attack.
// Each stack absorbs 10 HP of incoming damage before HP is reduced. Up to 3
// stacks (30 HP total). Persists through rounds; consumed on absorption.
defineStatusEffect({
  id: "scrappy-shield",
  name: "Shield",
  kind: "buff",
  description: "Absorbs 10 incoming damage per stack before HP is reduced. Stacks up to 3 (30 HP total).",
  duration: null,
  stacking: "stack",
  maxStacks: 3,
  persistsThroughRound: true,
});

defineStatusEffect({
  id: "fluttered",
  name: "Fluttered",
  kind: "debuff",
  description: "The holder's next attack deals 50% less damage. Consumed after that attack.",
  duration: null,
  stacking: "unique",
  maxStacks: 1,
  persistsThroughRound: true,
  meta: { consumeAfterAttack: true },
  hooks: {
    modifyDamage: (damage) => Math.max(0, Math.round(damage * 0.5)),
  },
});

// Paralyze — Frog's Blep debuff. Blocks melee attacks and melee counters.
// Each blocked action consumes one stack; stacks persist until spent.
defineStatusEffect({
  id: "paralyze",
  name: "Paralyze",
  kind: "debuff",
  description: "Cannot perform or counter melee attacks. One stack is consumed each time a blocked melee action is attempted.",
  duration: null,
  stacking: "stack",
  maxStacks: 9,
  persistsThroughRound: true,
});

// Empowered — Frog's Positive Mentality buff. Each stack adds +50% damage to
// the holder's next attack (1 stack consumed per attack). Stacks accumulate
// when multiple debuffs are blocked in one battle; icon shows the bonus %.
defineStatusEffect({
  id: "empowered",
  name: "Empowered",
  kind: "buff",
  description: "Next attack deals +50% damage per stack. One stack is consumed per attack.",
  duration: null,
  stacking: "stack",
  maxStacks: 20,
  persistsThroughRound: true,
  meta: { showPercent: true, damageMultiplierPerStack: 0.5 },
});
