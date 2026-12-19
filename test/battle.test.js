import { test } from "node:test";
import assert from "node:assert/strict";

import {
  BATTLE_PARTY_TYPES,
  BATTLE_PARTY_MAX,
  BATTLE_DEFAULTS,
  BATTLE_TYPE_STATS,
  attackTargetPoolFor,
  idsEqual,
  battleUnitName,
  normalizeBattlePartyIds,
  withStarterBattleCreatures,
  buildBattleEnemyTypes,
  createBattle,
  hasHideaway,
  livingUnits,
  targetableUnits,
  pickRandomLiving,
  pickRandomTargetable,
  pickRandomTargetableWithReplacement,
  pickRandomUnitsWithReplacement,
  pickWeightedUnit,
  pickBounceTarget,
  actionCountFor,
  battleOutcome,
} from "../src/battle/battle.js";
import { applyStatus } from "../src/battle/statusEffects.js";

// A deterministic rng: replays the given values, then repeats the last one.
function seqRng(values) {
  let i = 0;
  return () => values[Math.min(i++, values.length - 1)];
}

test("idsEqual compares order and length", () => {
  assert.equal(idsEqual([1, 2, 3], [1, 2, 3]), true);
  assert.equal(idsEqual([1, 2], [1, 2, 3]), false);
  assert.equal(idsEqual([1, 2, 3], [1, 3, 2]), false);
  assert.equal(idsEqual([], []), true);
});

test("battleUnitName capitalizes, falls back for empty", () => {
  assert.equal(battleUnitName("squirrel"), "Squirrel");
  assert.equal(battleUnitName("eldritch-horror"), "Eldritch Horror");
  assert.equal(battleUnitName(""), "Ally");
  assert.equal(battleUnitName(undefined), "Ally");
});

test("normalizeBattlePartyIds drops unknown and duplicate ids", () => {
  const creatures = [{ id: 1, type: "squirrel" }, { id: 2, type: "bunny" }, { id: 3, type: "fox" }];
  assert.deepEqual(normalizeBattlePartyIds([3, 99, 3, 1], creatures), [3, 1]);
});

test("normalizeBattlePartyIds caps at BATTLE_PARTY_MAX", () => {
  const creatures = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, type: "fox" }));
  const result = normalizeBattlePartyIds([1, 2, 3, 4, 5, 6, 7], creatures);
  assert.equal(result.length, BATTLE_PARTY_MAX);
  assert.deepEqual(result, [1, 2, 3, 4, 5]);
});

test("normalizeBattlePartyIds falls back to starter types when nothing valid", () => {
  const creatures = [{ id: 7, type: "bunny" }, { id: 8, type: "squirrel" }, { id: 9, type: "fox" }];
  // Empty selection -> starter party (squirrel then bunny order).
  assert.deepEqual(normalizeBattlePartyIds([], creatures), [8, 7]);
  // All-invalid selection -> same fallback.
  assert.deepEqual(normalizeBattlePartyIds([404], creatures), [8, 7]);
});

test("normalizeBattlePartyIds tolerates junk inputs", () => {
  assert.deepEqual(normalizeBattlePartyIds(null, null), []);
  assert.deepEqual(normalizeBattlePartyIds(undefined, []), []);
});

test("withStarterBattleCreatures injects missing starters with preferred ids", () => {
  const result = withStarterBattleCreatures({ creatures: [] });
  const byType = new Map(result.creatures.map((c) => [c.type, c]));
  assert.equal(byType.get("squirrel").id, 1);
  assert.equal(byType.get("bunny").id, 2);
  for (const type of BATTLE_PARTY_TYPES) {
    assert.equal(byType.get(type).unlockedAt, null);
    assert.equal(byType.get(type).history, null);
  }
});

test("withStarterBattleCreatures only adds what's missing and avoids id clashes", () => {
  const saved = { creatures: [{ id: 1, type: "squirrel", unlockedAt: 123 }] };
  const result = withStarterBattleCreatures(saved);
  assert.equal(result.creatures.length, 2);
  // Existing squirrel untouched.
  assert.deepEqual(result.creatures[0], { id: 1, type: "squirrel", unlockedAt: 123 });
  // Bunny added; preferred id 2 is free here.
  assert.equal(result.creatures[1].type, "bunny");
  assert.equal(result.creatures[1].id, 2);
});

test("withStarterBattleCreatures returns input untouched when complete", () => {
  const saved = { creatures: [{ id: 5, type: "squirrel" }, { id: 6, type: "bunny" }] };
  assert.equal(withStarterBattleCreatures(saved), saved);
});

test("buildBattleEnemyTypes clamps count and uses provided pool", () => {
  const rng = seqRng([0, 0.5, 0.99]);
  const types = ["a", "b", "c"];
  assert.deepEqual(buildBattleEnemyTypes(0, () => 0, types), ["a"]);
  assert.equal(buildBattleEnemyTypes(99, () => 0, types).length, BATTLE_PARTY_MAX);
  assert.deepEqual(buildBattleEnemyTypes(3, rng, types), ["a", "b", "c"]);
});

test("createBattle builds ally/enemy units with default stats", () => {
  const battle = createBattle({
    id: 7,
    partyCreatures: [{ id: 1, type: "squirrel" }],
    enemies: [{ id: -1, type: "fox" }, { id: -2, type: "owl" }],
    displayName: (t) => t.toUpperCase(),
    rng: () => 0,
  });

  assert.equal(battle.id, 7);
  assert.equal(battle.phase, "ready");
  assert.equal(battle.keyTonic, 52); // rng() === 0
  assert.deepEqual(battle.allies, [{
    id: 1, type: "squirrel", name: "Squirrel", side: "ally",
    hp: BATTLE_DEFAULTS.maxHp, maxHp: BATTLE_DEFAULTS.maxHp,
    actives: ["bouncing-acorn"], passives: ["hideaway"], effects: [],
  }]);
  assert.equal(battle.enemies[0].name, "FOX 1");
  assert.equal(battle.enemies[1].name, "OWL 2");
  assert.equal(battle.enemies[0].hp, BATTLE_DEFAULTS.maxHp);
});

test("createBattle assigns abilities by type to both sides", () => {
  const battle = createBattle({
    id: 1,
    partyCreatures: [{ id: 1, type: "squirrel" }, { id: 2, type: "bunny" }],
    enemies: [{ id: -1, type: "fox" }],
    rng: () => 0,
  });
  // Squirrel has its signature ranged ability, bunny has Kick; enemy fox is a
  // generic melee animal (placeholder Strike).
  assert.deepEqual(battle.allies[0].actives, ["bouncing-acorn"]);
  assert.deepEqual(battle.allies[0].passives, ["hideaway"]);
  assert.deepEqual(battle.allies[1].actives, ["kick"]);
  assert.deepEqual(battle.allies[1].passives, ["lucky-paws"]);
  assert.deepEqual(battle.enemies[0].actives, ["swindle"]);
  assert.equal(battle.enemies[0].type, "fox");
  // Every unit starts with an empty effects list and a passive slot.
  for (const unit of [...battle.allies, ...battle.enemies]) {
    assert.deepEqual(unit.effects, []);
    assert.ok(unit.passives.length >= 1);
  }
});

test("deer battle units have 120 HP and their signature loadout", () => {
  assert.deepEqual(BATTLE_TYPE_STATS.deer, { maxHp: 120 });
  const battle = createBattle({
    id: 2,
    partyCreatures: [{ id: 3, type: "deer" }],
    enemies: [{ id: -1, type: "deer" }],
    rng: () => 0,
  });
  assert.equal(battle.allies[0].hp, 120);
  assert.equal(battle.allies[0].maxHp, 120);
  assert.deepEqual(battle.allies[0].actives, ["gore"]);
  assert.deepEqual(battle.allies[0].passives, ["bad-attitude"]);
  assert.equal(battle.enemies[0].hp, 120);
});

test("livingUnits filters out the downed", () => {
  const units = [{ hp: 10 }, { hp: 0 }, { hp: 1 }];
  assert.deepEqual(livingUnits(units), [{ hp: 10 }, { hp: 1 }]);
});

test("pickRandomLiving picks among the living via rng, null when none", () => {
  const units = [{ id: "a", hp: 0 }, { id: "b", hp: 5 }, { id: "c", hp: 5 }];
  // rng 0.99 -> last living (c)
  assert.equal(pickRandomLiving(units, () => 0.99).id, "c");
  // rng 0 -> first living (b)
  assert.equal(pickRandomLiving(units, () => 0).id, "b");
  assert.equal(pickRandomLiving([{ hp: 0 }], () => 0), null);
});

test("random replacement pickers can select the same unit twice", () => {
  const units = [{ id: "a", hp: 5 }, { id: "b", hp: 5 }, { id: "s", hp: 5, passives: ["hideaway"] }];
  assert.deepEqual(pickRandomUnitsWithReplacement(units, 2, () => 0.01).map((u) => u.id), ["a", "a"]);
  assert.deepEqual(pickRandomTargetableWithReplacement(units, 2, () => 0.99).map((u) => u.id), ["b", "b"]);
});

test("Bad Attitude increases target weight without overriding Hideaway", () => {
  const units = [
    { id: "plain", hp: 5, passives: ["instinct"] },
    { id: "deer", hp: 5, passives: ["bad-attitude"] },
    { id: "hidden", hp: 5, passives: ["hideaway"] },
  ];
  assert.equal(pickWeightedUnit(targetableUnits(units), () => 0.5).id, "deer");
  assert.deepEqual(targetableUnits(units).map((u) => u.id), ["plain", "deer"]);
  assert.equal(pickRandomTargetable(units, () => 0.99).id, "deer");
});

test("Silly adds living allies, not self, to the attack target pool", () => {
  const actor = { id: "bee", hp: 5, effects: applyStatus([], "silly") };
  const actors = [actor, { id: "ally", hp: 5 }, { id: "down", hp: 0 }];
  const targets = [{ id: "enemy", hp: 5 }];
  assert.deepEqual(attackTargetPoolFor(actor, actors, targets).map((u) => u.id), ["enemy", "ally"]);
  assert.equal(attackTargetPoolFor({ id: "plain", hp: 5, effects: [] }, actors, targets), targets);
});

test("Hideaway excludes a squirrel from direct targeting until it is last alive", () => {
  const units = [
    { id: "s", hp: 5, passives: ["hideaway"] },
    { id: "b", hp: 5, passives: ["lucky-paws"] },
    { id: "x", hp: 0, passives: ["instinct"] },
  ];
  assert.equal(hasHideaway(units[0]), true);
  assert.deepEqual(targetableUnits(units).map((u) => u.id), ["b"]);
  assert.equal(pickRandomTargetable(units, () => 0).id, "b");

  units[1].hp = 0;
  assert.deepEqual(targetableUnits(units).map((u) => u.id), ["s"]);
  assert.equal(pickRandomTargetable(units, () => 0).id, "s");
});

test("pickBounceTarget chooses the nearest living unhit unit within radius", () => {
  const units = [
    { id: "primary", hp: 1, passives: ["instinct"] },
    { id: "near-hideaway", hp: 1, passives: ["hideaway"] },
    { id: "far", hp: 1, passives: ["instinct"] },
    { id: "dead-near", hp: 0, passives: ["instinct"] },
  ];
  const positions = new Map([
    ["primary", { wx: 0, wy: 0 }],
    ["near-hideaway", { wx: 18, wy: 0 }],
    ["far", { wx: 24, wy: 0 }],
    ["dead-near", { wx: 5, wy: 0 }],
  ]);
  const positionFor = (unit) => positions.get(unit.id);

  assert.equal(pickBounceTarget(units, units[0], new Set(["primary"]), positionFor, 20).id, "near-hideaway");
  assert.equal(pickBounceTarget(units, units[1], new Set(["primary", "near-hideaway"]), positionFor, 20).id, "far");
  assert.equal(pickBounceTarget(units, units[0], new Set(["primary", "near-hideaway", "far"]), positionFor, 20), null);
});

test("actionCountFor rewards correct answers per side", () => {
  assert.equal(actionCountFor(true, true), 2);
  assert.equal(actionCountFor(true, false), 1);
  assert.equal(actionCountFor(false, true), 1);
  assert.equal(actionCountFor(false, false), 2);
});

test("battleOutcome reports win/lose/ongoing", () => {
  assert.equal(battleOutcome([{ hp: 5 }], [{ hp: 0 }]), "win");
  assert.equal(battleOutcome([{ hp: 0 }], [{ hp: 5 }]), "lose");
  assert.equal(battleOutcome([{ hp: 5 }], [{ hp: 5 }]), null);
  // Simultaneous wipe reads as a win (enemies checked first).
  assert.equal(battleOutcome([{ hp: 0 }], [{ hp: 0 }]), "win");
});
