import { test } from "node:test";
import assert from "node:assert/strict";

import {
  createForest,
  planNextStep,
  applyStep,
  occupancy,
  maturity,
  MAX_STAGE,
  maxStageForEntity,
  isTreeType,
  ENTITY,
  WORLD_WIDTH,
  WORLD_HEIGHT,
  FOREST_LAYOUT_VERSION,
  PLOT_COUNT,
  generateTheme,
  unlockablePlantTypes,
  PLANT_CATEGORIES,
  migrateForestLayout,
} from "../src/core/forest.js";

test("createForest starts as a bare field", () => {
  const f = createForest("seed-a");
  assert.equal(f.entities.length, 0);
  assert.ok(f.plots.length > 0);
  assert.equal(occupancy(f), 0);
  assert.equal(maturity(f), 0);
});

test("createForest is deterministic for a given seed", () => {
  assert.deepEqual(createForest(7), createForest(7));
  assert.notDeepEqual(createForest(7).plots, createForest(8).plots);
});

test("createForest uses the wraparound ring plot grid", () => {
  const f = createForest("widescreen");
  assert.equal(f.version, FOREST_LAYOUT_VERSION);
  assert.equal(f.plots.length, PLOT_COUNT);
  assert.equal(f.plots.length, 104 * 7);
  assert.ok(WORLD_WIDTH / WORLD_HEIGHT >= 2.5, "field is wider than tall");
});

test("plots fill evenly around the ring, not from one point", () => {
  const f = createForest(123);
  // The fill order is a seeded golden-ratio sweep around the ring, so the
  // earliest plots are spread across most of the world width — pioneers appear
  // all the way around — rather than clustered near a single centre.
  const xs = f.plots.slice(0, 30).map((p) => p.x);
  const spread = Math.max(...xs) - Math.min(...xs);
  assert.ok(spread > WORLD_WIDTH * 0.6, "early growth spans most of the ring");
});

test("the first growth step plants a sapling in the first plot", () => {
  const f = createForest("seed-a");
  const step = planNextStep(f);
  assert.equal(step.kind, "plant");
  assert.equal(step.type, ENTITY.TREE);
  assert.equal(step.plot, 0);
  assert.ok(step.cost > 0);
});

test("migrateForestLayout widens older forests and preserves rough occupancy", () => {
  let old = createForest("legacy");
  old = {
    ...old,
    version: 1,
    plots: old.plots.slice(0, 84),
  };
  for (let i = 0; i < 42; i++) {
    old = applyStep(old, planNextStep(old));
  }

  const beforeOcc = occupancy(old);
  const migrated = migrateForestLayout(old);
  assert.equal(migrated.version, FOREST_LAYOUT_VERSION);
  assert.equal(migrated.plots.length, PLOT_COUNT);
  assert.ok(Math.abs(occupancy(migrated) - beforeOcc) <= 0.02);
  assert.ok(migrated.entities.every((e) => e.plot >= 0 && e.plot < migrated.plots.length));
});

test("applyStep adds an entity and never mutates the input", () => {
  const f = createForest("seed-a");
  const step = planNextStep(f);
  const f2 = applyStep(f, step);

  assert.equal(f.entities.length, 0, "original is untouched");
  assert.equal(f2.entities.length, 1);
  assert.equal(f2.stepCount, 1);
  assert.equal(f2.entities[0].stage, 0);
  assert.ok(occupancy(f2) > occupancy(f));
});

test("planNextStep is deterministic given identical state", () => {
  const f = createForest(55);
  assert.deepEqual(planNextStep(f), planNextStep(f));
});

test("occupancy and maturity never decrease as the forest grows", () => {
  let f = createForest("growth");
  let prevOcc = occupancy(f);
  let prevMat = maturity(f);
  for (let i = 0; i < 300; i++) {
    const step = planNextStep(f);
    if (step.kind === "none") break;
    f = applyStep(f, step);
    assert.ok(occupancy(f) >= prevOcc - 1e-9);
    assert.ok(maturity(f) >= prevMat - 1e-9);
    prevOcc = occupancy(f);
    prevMat = maturity(f);
  }
});

test("early growth includes some full-field pioneer plantings", () => {
  let f = createForest("early-spread");
  for (let i = 0; i < 45; i++) {
    const step = planNextStep(f);
    if (step.kind === "none") break;
    f = applyStep(f, step);
  }

  const maxAbsX = Math.max(...f.entities.map((e) => Math.abs(f.plots[e.plot].x)));
  assert.ok(maxAbsX > WORLD_WIDTH * 0.38, `early spread max x was ${maxAbsX}`);
});

test("a forest grown to completion fills every plot and reaches every effective cap", () => {
  let f = createForest("complete");
  let guard = 0;
  while (planNextStep(f).kind !== "none") {
    f = applyStep(f, planNextStep(f));
    assert.ok(++guard < 5000, "growth should terminate");
  }
  // Every plot is occupied...
  assert.equal(f.entities.length, f.plots.length);
  assert.equal(occupancy(f), 1);
  // ...and every entity is at its effective max stage. Most trees stop at
  // stage 2; only old-growth-eligible trees can use the larger bonus stages.
  for (const e of f.entities) {
    assert.equal(e.stage, maxStageForEntity(f, e));
  }
});

test("entity types stay within the known set and valid stages", () => {
  const known = new Set(Object.values(ENTITY));
  let f = createForest("types");
  for (let i = 0; i < 200; i++) {
    const step = planNextStep(f);
    if (step.kind === "none") break;
    f = applyStep(f, step);
  }
  for (const e of f.entities) {
    assert.ok(known.has(e.type));
    assert.ok(e.stage >= 0 && e.stage <= MAX_STAGE[e.type]);
    assert.ok(e.plot >= 0 && e.plot < f.plots.length);
  }
});

test("only about 20% of trees grow beyond stage 2", () => {
  let trees = 0;
  let oldGrowth = 0;

  for (let seed = 0; seed < 60; seed++) {
    let f = createForest(seed, ["birch", "maple", "blossom", "pine"]);
    let guard = 0;
    while (planNextStep(f).kind !== "none") {
      f = applyStep(f, planNextStep(f));
      assert.ok(++guard < 5000, "growth should terminate");
    }

    for (const e of f.entities) {
      if (!isTreeType(e.type)) continue;
      trees += 1;
      if (e.stage > 2) oldGrowth += 1;
    }
  }

  const share = oldGrowth / trees;
  assert.ok(share > 0.16 && share < 0.24, `old growth share was ${share}`);
});

test("generateTheme is deterministic for a given seed + unlocks", () => {
  assert.deepEqual(generateTheme(42, []), generateTheme(42, []));
  assert.deepEqual(generateTheme(42, ["pine"]), generateTheme(42, ["pine"]));
});

test("theme weights include unlocked specials and exclude locked ones", () => {
  const locked = generateTheme(1, []).weights;
  assert.ok(!("pine" in locked) && !("blossom" in locked));

  const withPine = generateTheme(1, ["pine"]).weights;
  assert.ok("pine" in withPine);
  assert.ok(!("blossom" in withPine));

  const both = generateTheme(1, ["pine", "blossom"]).weights;
  assert.ok("pine" in both && "blossom" in both);
});

test("theme weights are a positive, normalized distribution", () => {
  const { weights } = generateTheme(7, ["pine", "blossom"]);
  const sum = Object.values(weights).reduce((s, w) => s + w, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9, "weights sum to 1");
  for (const w of Object.values(weights)) assert.ok(w > 0);
});

test("every available category keeps at least the floor share", () => {
  const MIN = 0.04;
  for (let s = 0; s < 50; s++) {
    const { weights } = generateTheme(s, ["pine", "blossom"]);
    for (const cat of Object.values(PLANT_CATEGORIES)) {
      const share = cat.members
        .filter((m) => m.type in weights)
        .reduce((acc, m) => acc + weights[m.type], 0);
      if (share > 0) assert.ok(share >= MIN - 1e-9, `category floor at seed ${s}`);
    }
  }
});

test("themes vary across seeds (dominant category is not constant)", () => {
  const doms = new Set();
  for (let s = 0; s < 80; s++) doms.add(generateTheme(s, ["pine", "blossom"]).category);
  assert.ok(doms.size >= 2, "more than one dominant category occurs across seeds");
});

test("a featured type outweighs its category siblings", () => {
  for (let s = 0; s < 200; s++) {
    const t = generateTheme(s, ["pine", "blossom"]);
    if (!t.featured) continue;
    const cat = Object.values(PLANT_CATEGORIES).find((c) =>
      c.members.some((m) => m.type === t.featured),
    );
    const siblings = cat.members.filter((m) => m.type in t.weights && m.type !== t.featured);
    if (siblings.length === 0) continue; // featured is the only member — no comparison
    for (const sib of siblings) {
      assert.ok(t.weights[t.featured] > t.weights[sib.type], `featured > ${sib.type}`);
    }
    return; // one representative case is enough
  }
  assert.fail("no featured multi-member theme found across 200 seeds");
});

test("unlockablePlantTypes reflects the taxonomy's unlock-gated members", () => {
  assert.deepEqual(
    unlockablePlantTypes().slice().sort(),
    ["apple", "berry", "birch", "blossom", "cleome", "dandelion", "delphinium", "fern", "lavender", "lilac", "maple", "mushroom", "oak", "peony", "pine", "rose", "sunflower", "willow"],
  );
});

test("state survives a JSON round-trip and keeps growing identically", () => {
  let f = createForest("persist");
  for (let i = 0; i < 20; i++) f = applyStep(f, planNextStep(f));

  const revived = JSON.parse(JSON.stringify(f));
  assert.deepEqual(revived, f);

  // Continued growth from the revived copy matches the original.
  const a = applyStep(f, planNextStep(f));
  const b = applyStep(revived, planNextStep(revived));
  assert.deepEqual(a, b);
});
