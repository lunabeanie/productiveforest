import { test } from "node:test";
import assert from "node:assert/strict";

import {
  EFFECT_HOOKS,
  STATUS_KINDS,
  applyStatus,
  clearRoundEnd,
  clearSideTurnEnd,
  consumeStack,
  createStatusInstance,
  getStatusEffect,
  removeStatus,
  stacksOf,
  tickStatuses,
} from "../src/battle/statusEffects.js";

test("taxonomy: kinds and hook vocabulary are present", () => {
  assert.deepEqual([...STATUS_KINDS].sort(), ["buff", "debuff", "status"]);
  for (const hook of ["onBattleStart", "onAttacked", "modifyDamage", "onDeath"]) {
    assert.ok(EFFECT_HOOKS.includes(hook), `missing hook ${hook}`);
  }
});

test("example effects are registered with the right kind", () => {
  assert.equal(getStatusEffect("poison").kind, "debuff");
  assert.equal(getStatusEffect("bleed").kind, "debuff");
  assert.equal(getStatusEffect("silly").kind, "debuff");
  assert.equal(getStatusEffect("joy-guard").kind, "buff");
  assert.equal(getStatusEffect("fluttered").kind, "debuff");
  assert.equal(getStatusEffect("guard").kind, "buff");
  assert.equal(getStatusEffect("regen").kind, "buff");
  assert.equal(getStatusEffect("nope"), null);
  assert.equal(createStatusInstance("nope"), null);
});

test("applyStatus adds an instance and is non-mutating", () => {
  const before = [];
  const after = applyStatus(before, "guard");
  assert.equal(before.length, 0);
  assert.equal(after.length, 1);
  assert.equal(after[0].id, "guard");
  assert.equal(after[0].remaining, 2); // guard duration
  assert.equal(after[0].stacks, 1);
});

test("stacking: 'stack' effects accumulate up to maxStacks, 'refresh' do not", () => {
  let effects = applyStatus([], "poison"); // stack, maxStacks 3
  effects = applyStatus(effects, "poison");
  effects = applyStatus(effects, "poison");
  effects = applyStatus(effects, "poison"); // 4th, capped
  const poison = effects.find((e) => e.id === "poison");
  assert.equal(effects.length, 1);
  assert.equal(poison.stacks, 3);

  let g = applyStatus([], "guard"); // refresh
  g = applyStatus(g, "guard");
  assert.equal(g.length, 1);
  assert.equal(g.find((e) => e.id === "guard").stacks, 1);
});

test("tickStatuses counts down and expires, reporting expired ids", () => {
  let effects = applyStatus([], "guard"); // remaining 2
  let res = tickStatuses(effects);
  assert.equal(res.effects[0].remaining, 1);
  assert.deepEqual(res.expired, []);
  res = tickStatuses(res.effects);
  assert.equal(res.effects.length, 0);
  assert.deepEqual(res.expired, ["guard"]);
});

test("permanent effects (null duration) never expire", () => {
  const effects = [createStatusInstance("guard", { duration: null })];
  const res = tickStatuses(effects);
  assert.equal(res.effects.length, 1);
  assert.equal(res.effects[0].remaining, null);
});

test("removeStatus drops a single effect, non-mutating", () => {
  const effects = applyStatus(applyStatus([], "guard"), "poison");
  const after = removeStatus(effects, "guard");
  assert.equal(effects.length, 2);
  assert.equal(after.length, 1);
  assert.equal(after[0].id, "poison");
});

test("Stun is a stacking debuff that persists through the round", () => {
  const def = getStatusEffect("stun");
  assert.equal(def.kind, "debuff");
  assert.equal(def.persistsThroughRound, true);
  assert.equal(def.stacking, "stack");
});

test("Bleed is a persistent stacking debuff with damage and damage-down hooks", () => {
  const def = getStatusEffect("bleed");
  assert.equal(def.kind, "debuff");
  assert.equal(def.persistsThroughRound, true);
  assert.equal(def.stacking, "stack");
  assert.equal(def.hooks.onTurnStart({ stacks: 3 }).damage, 30);
  assert.equal(def.hooks.onTurnStart({ stacks: 3 }).consumeStacks, 1);
  assert.equal(def.hooks.modifyDamage(20, { stacks: 2 }), 12);
});

test("Silly is unique, persists through round cleanup, and clears at side-turn end", () => {
  const def = getStatusEffect("silly");
  assert.equal(def.stacking, "unique");
  assert.equal(def.persistsThroughRound, true);
  assert.equal(def.meta.clearOnSideTurnEnd, true);
  let effects = applyStatus([], "silly");
  effects = applyStatus(effects, "silly");
  assert.equal(stacksOf(effects, "silly"), 1);
  assert.equal(clearRoundEnd(effects).length, 1);
  assert.equal(clearSideTurnEnd(effects).length, 0);
});

test("Joy Guard and Fluttered are unique one-shot damage modifiers", () => {
  const joy = getStatusEffect("joy-guard");
  const fluttered = getStatusEffect("fluttered");
  assert.equal(joy.stacking, "unique");
  assert.equal(joy.meta.consumeOnAttacked, true);
  assert.equal(joy.hooks.modifyIncomingDamage(20), 10);
  assert.equal(fluttered.stacking, "unique");
  assert.equal(fluttered.meta.consumeAfterAttack, true);
  assert.equal(fluttered.hooks.modifyDamage(20), 10);
});

test("stacksOf / consumeStack drain one stack per call and drop at zero", () => {
  let effects = applyStatus(applyStatus([], "stun"), "stun"); // 2 stacks
  assert.equal(stacksOf(effects, "stun"), 2);
  effects = consumeStack(effects, "stun");
  assert.equal(stacksOf(effects, "stun"), 1);
  effects = consumeStack(effects, "stun");
  assert.equal(stacksOf(effects, "stun"), 0);
  assert.equal(effects.length, 0); // dropped entirely
  // Consuming a missing effect is a no-op.
  assert.deepEqual(consumeStack(effects, "stun"), []);
});

test("clearRoundEnd wipes non-persistent effects but keeps Stun", () => {
  let effects = [];
  effects = applyStatus(effects, "guard"); // non-persistent buff
  effects = applyStatus(effects, "poison"); // non-persistent debuff
  effects = applyStatus(effects, "stun"); // persists
  const after = clearRoundEnd(effects);
  assert.equal(after.length, 1);
  assert.equal(after[0].id, "stun");
});
