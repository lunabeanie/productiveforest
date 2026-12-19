import { test } from "node:test";
import assert from "node:assert/strict";

import {
  PP_PER_MINUTE,
  ppFromActiveMs,
  spend,
  createGameState,
  earn,
  isForestComplete,
  prestige,
  grantReward,
  pickOnboardingChoices,
  pickFirstPlant,
  randomReward,
  UNLOCKABLE_PLANTS,
  PRESTIGE_CREATURES,
  GROWTH_STEPS_PER_DRIP,
} from "../src/core/economy.js";
import { createForest, planNextStep, applyStep, occupancy, PLOT_COUNT } from "../src/core/forest.js";

test("ppFromActiveMs converts active time at the published rate", () => {
  assert.equal(ppFromActiveMs(60000), PP_PER_MINUTE);
  assert.equal(ppFromActiveMs(30000), PP_PER_MINUTE / 2);
  assert.equal(ppFromActiveMs(0), 0);
  assert.equal(ppFromActiveMs(-1000), 0, "negative time earns nothing");
});

test("spend grows the forest and banks the unaffordable remainder", () => {
  const f = createForest("spend");
  const result = spend(f, 100);

  assert.ok(result.steps.length > 0, "some growth happened");
  assert.ok(result.forest.entities.length > 0);
  // Whatever is left can't afford the next step.
  const next = planNextStep(result.forest);
  if (next.kind !== "none") {
    assert.ok(result.pp < next.cost);
  }
});

test("spend with no budget does nothing", () => {
  const f = createForest("spend");
  const result = spend(f, 0);
  assert.equal(result.steps.length, 0);
  assert.deepEqual(result.forest, f);
  assert.equal(result.pp, 0);
});

test("spend is deterministic for a given (forest, pp)", () => {
  const f = createForest("determinism");
  assert.deepEqual(spend(f, 250), spend(f, 250));
});

test("spend never overspends the budget", () => {
  const f = createForest("budget");
  const budget = 137;
  const result = spend(f, budget);
  const used = result.steps.reduce((sum, s) => sum + s.cost, 0);
  assert.equal(used + result.pp, budget);
  assert.ok(result.pp >= 0);
});

test("createGameState is a fresh, empty run", () => {
  const s = createGameState("game");
  assert.equal(s.pp, 0);
  assert.equal(s.totalPPEarned, 0);
  assert.equal(s.forest.entities.length, 0);
});

test("earn tracks lifetime PP and invests it in growth", () => {
  let s = createGameState("earn");
  s = earn(s, 60);
  assert.equal(s.totalPPEarned, 60);
  assert.ok(s.forest.entities.length > 0);
  assert.ok(occupancy(s.forest) > 0);
});

test("earn can cap growth steps and bank the leftover PP", () => {
  const s = createGameState("earn-cap");
  const capped = earn(s, 1000, { maxSteps: 2 });
  const uncapped = earn(s, 1000);

  assert.equal(capped.totalPPEarned, 1000);
  assert.equal(capped.forest.stepCount, 2);
  assert.ok(capped.pp > 0, "unspent PP is banked for later ticks");
  assert.ok(uncapped.forest.stepCount > capped.forest.stepCount);
});

test("capped earns still eventually complete the forest", () => {
  let s = createGameState("capped-complete");
  // The ring forest has ~4.5x as many plots as the old field, so completion
  // takes proportionally more capped ticks (~740). Loop with generous headroom.
  for (let i = 0; i < 1500 && !isForestComplete(s); i++) {
    s = earn(s, PP_PER_MINUTE / 2, { maxSteps: 2 });
  }

  assert.ok(isForestComplete(s));
});

test("growth steps per drip scale up with the larger ring field", () => {
  // The drip releases more steps per tick on the bigger ring so fill *time*
  // stays roughly constant. It must scale with the plot count and never drop
  // below one step per tick.
  assert.ok(GROWTH_STEPS_PER_DRIP >= 1);
  assert.ok(PLOT_COUNT > 600, "ring field is the large wraparound layout");
  assert.ok(GROWTH_STEPS_PER_DRIP >= 4, "more plots → more steps per drip");
});

test("earn rolls banked PP forward across calls", () => {
  // Many tiny earns should grow the forest just like one big earn, because
  // the remainder banks between calls.
  let drip = createGameState("roll");
  for (let i = 0; i < 40; i++) drip = earn(drip, 10);

  let lump = createGameState("roll");
  lump = earn(lump, 400);

  assert.equal(drip.totalPPEarned, lump.totalPPEarned);
  assert.deepEqual(drip.forest, lump.forest);
});

test("earn ignores negative input", () => {
  let s = createGameState("neg");
  s = earn(s, -100);
  assert.equal(s.totalPPEarned, 0);
  assert.equal(s.forest.entities.length, 0);
});

test("prestige resets the forest, banks lifetime stats, and bumps the count", () => {
  let s = createGameState("prestige");
  s = earn(s, 500); // grow a bit
  const lifetime = s.totalPPEarned;
  const before = s.prestigeCount;

  const p = prestige(s);
  assert.equal(p.pp, 0, "unspent PP is cleared");
  assert.equal(p.totalPPEarned, lifetime, "lifetime stat carries over");
  assert.equal(p.prestigeCount, before + 1);
  assert.equal(p.forest.entities.length, 0, "forest is a fresh bare field");
});

test("prestige awards exactly one creature AND one plant per prestige", () => {
  let s = createGameState("reward");
  s.forest = createForest(12345); // fixed seed → deterministic reward roll

  const before = {
    creatures: s.creatures.length,
    plants: s.unlockedPlants.length,
  };
  const p = prestige(s);
  const dCreatures = p.creatures.length - before.creatures;
  const dPlants = p.unlockedPlants.length - before.plants;

  assert.equal(dCreatures, 1, "exactly one creature awarded");
  assert.equal(dPlants, 1, "exactly one plant awarded");
});

test("prestige eventually unlocks every special plant and snapshots them into the forest", () => {
  let s = createGameState("unlock-all");
  // Many prestiges — the combined pool guarantees all locked plants are
  // eventually drawn (each carries non-zero probability until unlocked).
  for (let i = 0; i < 200; i++) s = prestige(s);

  for (const plant of UNLOCKABLE_PLANTS) {
    assert.ok(s.unlockedPlants.includes(plant), `${plant} was unlocked`);
  }
  // The freshly created forest carries the unlocked list so generation is gated.
  assert.deepEqual(s.forest.unlockedPlants, s.unlockedPlants);
});

test("prestige eventually awards every creature type and stops adding creatures once all are owned", () => {
  let s = createGameState("cycle");
  // Enough prestiges to exhaust all creature types.
  for (let i = 0; i < 30; i++) s = prestige(s);

  const ownedTypes = new Set(s.creatures.map((c) => c.type));
  for (const type of PRESTIGE_CREATURES) {
    assert.ok(ownedTypes.has(type), `${type} was awarded at some point`);
  }
  // Once all types are owned, further prestiges add no creature (collection complete).
  const countBefore = s.creatures.length;
  s = prestige(s);
  assert.equal(s.creatures.length, countBefore, "no duplicate creature awarded when collection complete");
});

test("a special plant only appears in the forest once unlocked", () => {
  const grow = (forest) => {
    let f = forest;
    for (let i = 0; i < 200; i++) {
      const step = planNextStep(f);
      if (step.kind === "none") break;
      f = applyStep(f, step);
    }
    return new Set(f.entities.map((e) => e.type));
  };

  // Without unlocks, no special plant ever appears (checked across many seeds).
  for (let s = 0; s < 30; s++) {
    const types = grow(createForest(s));
    assert.ok(!UNLOCKABLE_PLANTS.some((p) => types.has(p)));
  }

  // With pine unlocked it can appear (themes vary, so check across seeds), and
  // blossom — still locked — never does.
  let sawPine = false;
  for (let s = 0; s < 30; s++) {
    const types = grow(createForest(s, ["pine"]));
    if (types.has("pine")) sawPine = true;
    assert.ok(!types.has("blossom"));
  }
  assert.ok(sawPine, "pine appears in at least one forest once unlocked");
});

// ── Onboarding helpers ────────────────────────────────────────────────────────

test("grantReward appends exactly one creature and one plant unlock", () => {
  const s = createGameState("grant");
  const before = { creatures: s.creatures.length, plants: s.unlockedPlants.length };
  const after = grantReward(s, { plantType: "birch", creatureType: "fox" });
  assert.equal(after.creatures.length, before.creatures + 1);
  assert.equal(after.unlockedPlants.length, before.plants + 1);
  assert.ok(after.unlockedPlants.includes("birch"));
  assert.ok(after.creatures.some((c) => c.type === "fox"));
});

test("grantReward keeps forest.unlockedPlants in sync", () => {
  const s = createGameState("grant-sync");
  const after = grantReward(s, { plantType: "maple", creatureType: "deer" });
  assert.deepEqual(after.forest.unlockedPlants, after.unlockedPlants);
});

test("grantReward does not mutate the input state", () => {
  const s = createGameState("grant-immutable");
  const plantsBefore = [...s.unlockedPlants];
  grantReward(s, { plantType: "pine", creatureType: "owl" });
  assert.deepEqual(s.unlockedPlants, plantsBefore);
});

test("grantReward assigns a unique id higher than all existing ids", () => {
  const s = createGameState("grant-id");
  const maxBefore = Math.max(...s.creatures.map((c) => c.id));
  const after = grantReward(s, { creatureType: "fox" });
  const added = after.creatures.find((c) => c.type === "fox");
  assert.ok(added.id > maxBefore);
});

test("pickOnboardingChoices returns distinct unowned types", () => {
  const s = createGameState("choices");
  const choices = pickOnboardingChoices(s, { count: 3 });
  assert.equal(choices.length, 3);
  const unique = new Set(choices);
  assert.equal(unique.size, 3, "all distinct");
  const ownedTypes = new Set(s.creatures.map((c) => c.type));
  for (const t of choices) assert.ok(!ownedTypes.has(t), `${t} should not be already owned`);
});

test("pickOnboardingChoices falls back to full pool when fewer unowned exist", () => {
  let s = createGameState("choices-fallback");
  for (let i = 0; i < 30; i++) s = prestige(s);
  // All types now owned; should still return 3 entries (duplicates allowed)
  const choices = pickOnboardingChoices(s, { count: 3 });
  assert.equal(choices.length, 3);
});

test("pickFirstPlant returns an unlocked plant", () => {
  const s = createGameState("first-plant");
  const plant = pickFirstPlant(s);
  assert.ok(UNLOCKABLE_PLANTS.includes(plant));
  assert.ok(!(s.unlockedPlants ?? []).includes(plant));
});

test("randomReward returns a plant and creature type", () => {
  const s = createGameState("random-reward");
  const reward = randomReward(s);
  assert.ok(typeof reward.plantType === "string");
  assert.ok(typeof reward.creatureType === "string");
  assert.ok(UNLOCKABLE_PLANTS.includes(reward.plantType));
  assert.ok(PRESTIGE_CREATURES.includes(reward.creatureType));
});
