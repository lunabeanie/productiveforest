import { test } from "node:test";
import assert from "node:assert/strict";

import { PRESTIGE_CREATURES } from "../src/core/economy.js";
import {
  ATTACK_RANGES,
  BOUNCING_ACORN_BOUNCE_RADIUS,
  CREATURE_ABILITIES,
  DEFAULT_MELEE_ACTIVE,
  DEFAULT_PASSIVE,
  DEFAULT_RANGED_ACTIVE,
  abilitiesForType,
  activeSkillForUnit,
  chainConfigForSkill,
  chainDamageForHit,
  canCounter,
  defineSkill,
  getSkill,
  isRangedSkill,
  multiTargetConfigForSkill,
  pickActiveSkill,
  primaryActiveForType,
  resolveSkillHeal,
  resolveSkillAttack,
  runPassiveTrigger,
  skillDamage,
  skillEffectDefs,
  supportConfigForSkill,
  targetWeightForUnit,
} from "../src/battle/skills.js";
import { applyStatus } from "../src/battle/statusEffects.js";

test("Strike is the default melee active, Shoot the default ranged active", () => {
  const kick = getSkill("kick");
  const shoot = getSkill("shoot");
  assert.equal(kick.kind, "active");
  assert.equal(kick.range, "melee");
  assert.equal(isRangedSkill(kick), false);
  assert.equal(shoot.range, "ranged");
  assert.equal(isRangedSkill(shoot), true);
  assert.equal(shoot.baseDamage, 10);
  assert.equal(shoot.projectileKey, "acorn");
  assert.equal(DEFAULT_RANGED_ACTIVE, "shoot");
  assert.equal(getSkill("acorn"), null);
});

test("ATTACK_RANGES are exactly melee + ranged", () => {
  assert.deepEqual([...ATTACK_RANGES].sort(), ["melee", "ranged"]);
});

test("every prestige creature has an ability assignment", () => {
  for (const type of PRESTIGE_CREATURES) {
    const abilities = CREATURE_ABILITIES[type];
    assert.ok(abilities, `missing abilities for ${type}`);
    assert.ok(abilities.actives.length >= 1, `${type} needs an active`);
    assert.ok(abilities.passives.length >= 1, `${type} needs a passive`);
  }
});

test("signature animals get signature loadouts, other ranged animals get Shoot", () => {
  const genericRanged = [];
  const genericMelee = [];
  assert.deepEqual(CREATURE_ABILITIES.squirrel, { actives: ["bouncing-acorn"], passives: ["hideaway"] });
  assert.deepEqual(CREATURE_ABILITIES.songbird, { actives: ["sonatina"], passives: ["performer"] });
  assert.deepEqual(CREATURE_ABILITIES.deer, { actives: ["gore"], passives: ["bad-attitude"] });
  assert.deepEqual(CREATURE_ABILITIES.bumblebee, { actives: ["silly-sting"], passives: ["busy-guy"] });
  assert.deepEqual(CREATURE_ABILITIES.butterfly, { actives: ["spread-joy"], passives: ["flutter"] });
  assert.deepEqual(CREATURE_ABILITIES.cardinal, { actives: ["swift-wing"], passives: ["scrappy"] });
  assert.deepEqual(CREATURE_ABILITIES.fox, { actives: ["swindle"], passives: ["sweet-and-spicy"] });
  assert.deepEqual(CREATURE_ABILITIES.hedgehog, { actives: ["big-poke"], passives: ["spiky-boi"] });
  assert.deepEqual(CREATURE_ABILITIES.owl, { actives: ["fast-feather"], passives: ["bad-friend"] });
  assert.deepEqual(CREATURE_ABILITIES.fairy, { actives: ["fairy-dust"], passives: ["cleanse"] });
  assert.deepEqual(CREATURE_ABILITIES.frog, { actives: ["blep"], passives: ["positive-mentality"] });
  assert.deepEqual(CREATURE_ABILITIES["eldritch-horror"], { actives: ["unsettling-aura"], passives: ["creepy"] });
  for (const type of genericRanged) assert.deepEqual(CREATURE_ABILITIES[type].actives, ["shoot"], type);
  for (const type of genericMelee) assert.deepEqual(CREATURE_ABILITIES[type].actives, ["strike"], type);
  assert.deepEqual(CREATURE_ABILITIES.bunny, { actives: ["kick"], passives: ["lucky-paws"] });
});

test("unknown creature types fall back to placeholder Strike + Instinct", () => {
  const fallback = abilitiesForType("not-a-real-animal");
  assert.deepEqual(fallback.actives, [DEFAULT_MELEE_ACTIVE]);
  assert.deepEqual(fallback.passives, [DEFAULT_PASSIVE]);
  assert.equal(DEFAULT_MELEE_ACTIVE, "strike");
  assert.equal(primaryActiveForType("not-a-real-animal").id, "strike");
});

test("Squirrel's Bouncing Acorn carries chain tuning and 40/20/10 damage per hop", () => {
  const acorn = getSkill("bouncing-acorn");
  assert.equal(acorn.baseDamage, 40);
  assert.equal(acorn.range, "ranged");
  assert.equal(acorn.projectileKey, "acorn");
  assert.deepEqual(chainConfigForSkill(acorn), {
    radius: BOUNCING_ACORN_BOUNCE_RADIUS,
    maxChains: 2,
    damageDecay: 0.5,
    requireFullHp: false,
  });
  assert.equal(chainDamageForHit(acorn, 0), 40);
  assert.equal(chainDamageForHit(acorn, 1), 20);
  assert.equal(chainDamageForHit(acorn, 2), 10);
});

test("Hideaway is a passive marker for target priority", () => {
  const hideaway = getSkill("hideaway");
  assert.equal(hideaway.kind, "passive");
  assert.equal(hideaway.meta.targetableOnlyWhenLast, true);
});

test("Songbird's Sonatina hits two enemies and heals two allies", () => {
  const sonatina = getSkill("sonatina");
  assert.equal(sonatina.baseDamage, 20);
  assert.equal(sonatina.range, "ranged");
  assert.equal(sonatina.projectileKey, "music-note");
  assert.deepEqual(multiTargetConfigForSkill(sonatina), {
    damageHits: 2,
    healHits: 2,
    healAmount: 20,
    withReplacement: true,
  });
  const heal = resolveSkillHeal(sonatina, { id: 1 }, { hp: 85, maxHp: 100 });
  assert.deepEqual(heal, { amount: 20, targetHp: 100 });
});

test("Performer counters ordinary attacks with Sonatina but not counter-attacks", () => {
  const performer = { passives: ["performer"] };
  const strike = getSkill("strike");
  const counter = runPassiveTrigger(performer, "onAttacked", { attackSkill: strike });
  assert.equal(counter.counterSkillId, "sonatina");
  const noLoop = runPassiveTrigger(performer, "onAttacked", { attackSkill: strike, wasCounter: true });
  assert.equal(noLoop.counterSkillId, undefined);
});

test("Deer's Gore applies Bleed and Bad Attitude counters melee only", () => {
  const gore = getSkill("gore");
  assert.equal(gore.baseDamage, 20);
  assert.equal(gore.range, "melee");
  assert.deepEqual(gore.effects, [{ id: "bleed", stacks: 2, target: "target" }]);
  const deer = { passives: ["bad-attitude"] };
  assert.equal(targetWeightForUnit(deer), 1.3);
  assert.equal(runPassiveTrigger(deer, "onAttacked", { attackSkill: getSkill("strike") }).counterSkillId, "gore");
  assert.equal(runPassiveTrigger(deer, "onAttacked", { attackSkill: getSkill("shoot") }).counterSkillId, undefined);
  assert.equal(runPassiveTrigger(deer, "onAttacked", { attackSkill: getSkill("strike"), wasCounter: true }).counterSkillId, undefined);
});

test("Bumblebee's Silly Sting applies Silly and Busy Guy dodges 20%", () => {
  const sting = getSkill("silly-sting");
  assert.equal(sting.baseDamage, 20);
  assert.equal(sting.range, "melee");
  assert.deepEqual(sting.effects, [{ id: "silly", stacks: 1, target: "target" }]);
  const bee = { passives: ["busy-guy"] };
  assert.equal(runPassiveTrigger(bee, "beforeAttack", { rng: () => 0.19 }).dodged, true);
  assert.equal(runPassiveTrigger(bee, "beforeAttack", { rng: () => 0.2 }).dodged, false);
});

test("Butterfly's Spread Joy is team support and Flutter debuffs attackers", () => {
  const spreadJoy = getSkill("spread-joy");
  assert.equal(spreadJoy.baseDamage, 0);
  assert.equal(spreadJoy.range, "ranged");
  assert.equal(spreadJoy.projectileKey, "joy");
  assert.deepEqual(supportConfigForSkill(spreadJoy), {
    healPercent: 0.1,
    healProjectileCount: 3,
    buffStatus: "joy-guard",
    buffProjectileKey: "joy-guard",
  });
  const heal = resolveSkillHeal(spreadJoy, { id: 1 }, { hp: 80, maxHp: 100 });
  assert.deepEqual(heal, { amount: 10, targetHp: 90 });
  const flutter = { passives: ["flutter"] };
  const res = runPassiveTrigger(flutter, "onAttacked", { attackSkill: getSkill("strike") });
  assert.deepEqual(res.statusToAttacker, { id: "fluttered", stacks: 1 });
});

test("damage is the ability's Base Damage (no Attack stat), floored at zero HP", () => {
  const strike = getSkill("strike");
  assert.equal(strike.baseDamage, 10);
  assert.equal(skillDamage(strike), 10); // no attacker involved
  const heavy = getSkill(defineSkill({ id: "test-heavy", kind: "active", range: "melee", baseDamage: 45 }));
  assert.equal(skillDamage(heavy), 45);
  // A damaging ability with no baseDamage set deals 0 (must be set explicitly).
  const blank = getSkill(defineSkill({ id: "test-blank", kind: "active", range: "melee" }));
  assert.equal(skillDamage(blank), 0);
  const r = resolveSkillAttack(strike, { id: 1 }, { hp: 4 });
  assert.equal(r.damage, 10);
  assert.equal(r.targetHp, 0);
  const bleeding = { id: 2, effects: applyStatus(applyStatus([], "bleed"), "bleed") };
  const reduced = resolveSkillAttack(getSkill("gore"), bleeding, { hp: 100 });
  assert.equal(reduced.damage, 12);
  assert.equal(reduced.targetHp, 88);
  const fluttered = { id: 3, effects: applyStatus([], "fluttered") };
  const guarded = { hp: 100, effects: applyStatus([], "joy-guard") };
  const protectedHit = resolveSkillAttack(getSkill("kick"), fluttered, guarded);
  assert.equal(protectedHit.damage, 8);
  assert.equal(protectedHit.targetHp, 92);
});

test("Bunny's Kick is a flat 30 Base Damage and applies a stun on hit", () => {
  const kick = getSkill("kick");
  assert.equal(kick.baseDamage, 30);
  assert.equal(skillDamage(kick), 30);
  assert.equal(kick.power, undefined); // power/bonus removed
  assert.equal(kick.bonus, undefined);
  const apps = kick.effects;
  assert.equal(apps.length, 1);
  assert.deepEqual(apps[0], { id: "stun", stacks: 1, target: "target" });
});

test("activeSkillForUnit reads the unit, falls back to type, never returns null", () => {
  assert.equal(activeSkillForUnit({ actives: ["shoot"] }).id, "shoot");
  assert.equal(activeSkillForUnit({ type: "squirrel" }).id, "bouncing-acorn");
  assert.equal(activeSkillForUnit({ type: "songbird" }).id, "sonatina");
  assert.equal(activeSkillForUnit({ type: "deer" }).id, "gore");
  assert.equal(activeSkillForUnit({ type: "bumblebee" }).id, "silly-sting");
  assert.equal(activeSkillForUnit({ type: "butterfly" }).id, "spread-joy");
  assert.equal(activeSkillForUnit({ type: "bunny" }).id, "kick");
  assert.equal(activeSkillForUnit({}).id, "strike");
  assert.equal(activeSkillForUnit(null).id, "strike");
});

test("pickActiveSkill chooses from the unit's active pool via rng", () => {
  const unit = { actives: ["kick", "shoot"] };
  assert.equal(pickActiveSkill(unit, () => 0).id, "kick");   // index 0
  assert.equal(pickActiveSkill(unit, () => 0.99).id, "shoot"); // last index
  assert.equal(pickActiveSkill({ type: "bunny" }, () => 0).id, "kick"); // empty pool -> type
});

test("Lucky Paws afterAttack rolls a 50% repeat via rng", () => {
  const bunny = { passives: ["lucky-paws"] };
  assert.equal(runPassiveTrigger(bunny, "afterAttack", { rng: () => 0.2 }).repeatAttack, true);
  assert.equal(runPassiveTrigger(bunny, "afterAttack", { rng: () => 0.8 }).repeatAttack, false);
  // A unit without the passive never repeats.
  assert.equal(runPassiveTrigger({ passives: ["instinct"] }, "afterAttack", { rng: () => 0 }).repeatAttack, undefined);
});

test("runPassiveTrigger reports which passives fired (for announcements)", () => {
  // A meaningful result (any truthy value) attributes the passive by id + name.
  const bunny = { passives: ["lucky-paws"] };
  assert.deepEqual(
    runPassiveTrigger(bunny, "afterAttack", { rng: () => 0.2 }).fired,
    [{ id: "lucky-paws", name: "Lucky Paws" }],
  );
  // An all-falsy result (the roll failed) does NOT count as firing.
  assert.deepEqual(runPassiveTrigger(bunny, "afterAttack", { rng: () => 0.8 }).fired, []);
  // No handler for the trigger → nothing fired.
  assert.deepEqual(runPassiveTrigger({ passives: ["instinct"] }, "afterAttack", { rng: () => 0 }).fired, []);
  // Counter passives attribute themselves on the triggering attack.
  const deer = { passives: ["bad-attitude"] };
  assert.deepEqual(
    runPassiveTrigger(deer, "onAttacked", { attackSkill: getSkill("strike") }).fired,
    [{ id: "bad-attitude", name: "Bad Attitude" }],
  );
  assert.deepEqual(
    runPassiveTrigger(deer, "onAttacked", { attackSkill: getSkill("shoot") }).fired,
    [],
  );
});

test("counter rules: melee is counterable by melee or ranged, ranged only by ranged", () => {
  assert.equal(canCounter("melee", "melee"), true);
  assert.equal(canCounter("melee", "ranged"), true);
  assert.equal(canCounter("ranged", "melee"), false);
  assert.equal(canCounter("ranged", "ranged"), true);
  // An explicit override lets a skill/effect counter across the normal rule.
  assert.equal(canCounter("ranged", "melee", { anyRange: true }), true);
});

test("a skill's effect ids resolve against the statusEffects registry (cross-module)", () => {
  const id = defineSkill({ id: "test-venom", kind: "active", range: "melee", effects: ["poison"] });
  const defs = skillEffectDefs(getSkill(id));
  assert.equal(defs.length, 1);
  assert.equal(defs[0].id, "poison");
  assert.equal(defs[0].kind, "debuff");
});
