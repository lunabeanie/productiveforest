// Forest model — the pure, serializable state of what has grown.
//
// PURE: no DOM, no chrome.*, no Canvas. Everything here is plain data and
// deterministic functions over it, so it can be unit-tested in plain Node
// and (later) reused unchanged on other platforms (§7 of the brief).
//
// Shape of a forest:
//   {
//     version, seed, stepCount, nextId,
//     plots:    [{ x, y }, ...]            // fixed anchors, ordered as a golden-ratio sweep around the ring
//     entities: [{ id, type, stage, plot }, ...]
//   }

import { mulberry32, mixSeed, hashString } from './rng.js';

export const ENTITY = {
  TREE: 'tree', SHRUB: 'shrub', GRASS: 'grass',
  FLOWER: 'flower', TULIP: 'tulip', SUNFLOWER: 'sunflower',
  // Special trees — only enter the random forest pool once unlocked via prestige.
  BLOSSOM: 'blossom', PINE: 'pine',
  // Extra always-available varieties.
  BIRCH: 'birch', MAPLE: 'maple', OAK: 'oak', APPLE: 'apple', WILLOW: 'willow',          // trees
  ROSE: 'rose', LAVENDER: 'lavender', CLEOME: 'cleome', // flowers
  BERRY: 'berry', FERN: 'fern', PEONY: 'peony', LILAC: 'lilac', DELPHINIUM: 'delphinium', // bushes
  MUSHROOM: 'mushroom',                    // forest-floor fungi — prestige bush
  DANDELION: 'dandelion',                  // prestige flower — 5 stages, poof detaches at stage 4
};

// Highest stage index each entity type can reach.
export const MAX_STAGE = {
  tree: 4, shrub: 1, grass: 0, flower: 1, tulip: 1, sunflower: 1,
  blossom: 4, pine: 4,
  birch: 4, maple: 4, oak: 4, apple: 4, willow: 4, rose: 1, lavender: 1, cleome: 3, berry: 1, fern: 1, peony: 1, lilac: 3, delphinium: 3, mushroom: 1,
  dandelion: 4,
};

const TREE_BASE_MAX_STAGE = 2;
export const TREE_OLD_GROWTH_CHANCE = 0.2;
const OLD_GROWTH_SALT = 0x01d60a9e;

// How much each entity at each stage contributes to overall "maturity".
const STAGE_MATURITY = {
  tree:      [1, 2, 3, 5, 7],
  shrub:     [1, 2],
  grass:     [1],
  flower:    [1, 2],
  tulip:     [1, 2],
  sunflower: [1, 2],
  blossom:   [1, 2, 3, 5, 7],
  pine:      [1, 2, 3, 5, 7],
  birch:     [1, 2, 3, 5, 7],
  maple:     [1, 2, 3, 5, 7],
  oak:       [1, 2, 3, 5, 7],
  apple:     [1, 2, 3, 5, 7],
  willow:    [1, 2, 3, 5, 7],
  rose:      [1, 2],
  lavender:  [1, 2],
  cleome:    [1, 1, 2, 3],
  berry:     [1, 2],
  fern:      [1, 2],
  peony:     [1, 2],
  lilac:     [1, 1, 2, 3],
  delphinium:[1, 1, 2, 3],
  mushroom:  [1, 2],
  dandelion: [1, 1, 2, 2, 3],
};

// PP cost to plant a new entity of a given type (stage 0).
const PLANT_COST = {
  tree: 10, shrub: 6, grass: 3, flower: 2, tulip: 3, sunflower: 4,
  blossom: 12, pine: 11,
  birch: 10, maple: 11, oak: 11, apple: 12, willow: 10, rose: 3, lavender: 3, cleome: 4, berry: 6, fern: 5, peony: 5, lilac: 6, delphinium: 6, mushroom: 4,
  dandelion: 2,
};

// PP cost to advance an existing entity *to* a given stage index.
const ADVANCE_COST = {
  tree:      [0, 8, 9, 9, 10],
  shrub:     [0, 9],
  grass:     [0],
  flower:    [0, 4],
  tulip:     [0, 5],
  sunflower: [0, 6],
  blossom:   [0, 9, 10, 10, 11],
  pine:      [0, 9, 10, 10, 10],
  birch:     [0, 8, 9, 9, 10],
  maple:     [0, 9, 10, 9, 10],
  oak:       [0, 9, 10, 10, 11],
  apple:     [0, 10, 11, 11, 12],
  willow:    [0, 8, 9, 10, 11],
  rose:      [0, 4],
  lavender:  [0, 5],
  cleome:    [0, 4, 6, 7],
  berry:     [0, 9],
  fern:      [0, 8],
  peony:     [0, 8],
  lilac:     [0, 4, 6, 7],
  delphinium:[0, 4, 6, 7],
  mushroom:  [0, 7],
  dandelion: [0, 3, 4, 5, 5],
};

// World grid. The world is a looping ring ~4 screens wide. Plots are generated on
// a grid then jittered, and the array is ordered with a seeded low-discrepancy
// (golden-ratio) sweep around the ring so new growth appears evenly all the way
// around — pioneers pop up everywhere, then densify — instead of marching out
// from a single centre. There are no trimmed corners: a ring has no edges, and
// uniform columns make the wrap seam natural by construction.
export const FOREST_LAYOUT_VERSION = 6;
export const GRID_COLS = 104; // ~4 screens of 26 columns each
export const GRID_ROWS = 7;
const PLOT_SPACING = 28; // world units between grid anchors
const PLOT_JITTER = 9; // max +/- jitter so rows don't look like graph paper
const LEGACY_PLOT_COUNT = 84;
export const PLOT_COUNT = GRID_COLS * GRID_ROWS;
export const GROWTH_COST_SCALE = LEGACY_PLOT_COUNT / PLOT_COUNT;
const SCATTER_PLANT_CHANCE_MIN = 0.65;
const SCATTER_PLANT_CHANCE_MAX = 0.85;
const lerp = (a, b, t) => a + (b - a) * t;

// World bounds in world units (used by the renderer to frame the camera).
export const WORLD_WIDTH = GRID_COLS * PLOT_SPACING;
export const WORLD_HEIGHT = GRID_ROWS * PLOT_SPACING;

// Golden ratio conjugate — drives the low-discrepancy fill sweep around the ring.
const GOLDEN = 0.6180339887498949;

function buildPlots(rng) {
  const cx = (GRID_COLS - 1) / 2;
  const cy = (GRID_ROWS - 1) / 2;
  const plots = [];
  // Rotate the fill start point around the ring per forest so two seeds don't
  // sprout their first pioneers in the same place.
  const rot = rng();
  const skipEachSide = Math.max(0, (GRID_COLS * GRID_ROWS - PLOT_COUNT) / 4);
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      if ((r === 0 || r === GRID_ROWS - 1) && (c < skipEachSide || c >= GRID_COLS - skipEachSide)) continue;
      const baseX = (c - cx) * PLOT_SPACING;
      const baseY = (r - cy) * PLOT_SPACING;
      plots.push({
        x: baseX + (rng() * 2 - 1) * PLOT_JITTER,
        y: baseY + (rng() * 2 - 1) * PLOT_JITTER,
        // Primary order: a golden-ratio sweep over the *column* spreads new
        // growth evenly around the whole ring. Secondary: rows fill centre-out
        // (middle depth first) within each column. Ignores jitter so ordering
        // is stable.
        colKey: ((c * GOLDEN + rot) % 1 + 1) % 1,
        rowDist: Math.abs(r - cy),
      });
    }
  }
  plots.sort((a, b) => a.colKey - b.colKey || a.rowDist - b.rowDist);
  // Drop the ordering keys from the persisted shape; position is all we need.
  return plots.map((p) => ({ x: p.x, y: p.y }));
}

function scaleGrowthCost(cost) {
  return Math.max(1, Math.round(cost * GROWTH_COST_SCALE));
}

// Create a fresh, bare field. `seedInput` may be a number or a string; omit
// it for a time-based random forest. `unlockedPlants` is the list of special
// plant types (e.g. 'blossom', 'pine') unlocked via prestige — it is snapshot
// into the forest so generation stays deterministic for this forest's lifetime.
export function createForest(seedInput, unlockedPlants = []) {
  const seed =
    typeof seedInput === 'number'
      ? seedInput >>> 0
      : hashString(String(seedInput ?? Date.now()));
  const rng = mulberry32(seed);
  return {
    version: FOREST_LAYOUT_VERSION,
    seed,
    stepCount: 0,
    nextId: 1,
    unlockedPlants: [...unlockedPlants],
    theme: generateTheme(seed, unlockedPlants),
    plots: buildPlots(rng),
    entities: [],
  };
}

function nearestAvailablePlot(point, plots, used) {
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < plots.length; i++) {
    if (used.has(i)) continue;
    const dx = plots[i].x - point.x;
    const dy = plots[i].y - point.y;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

// Upgrade older persisted forests to the current wider layout while preserving
// the player's approximate progress. Existing plants are mapped to the nearest
// new plot; if the new layout has extra room, deterministic stage-0 seedlings
// are added until occupancy roughly matches the old forest.
export function migrateForestLayout(forest) {
  if (!forest || !Array.isArray(forest.plots) || !Array.isArray(forest.entities)) {
    return forest;
  }
  if (forest.version === FOREST_LAYOUT_VERSION && forest.plots.length === PLOT_COUNT) {
    return forest;
  }

  const unlockedPlants = forest.unlockedPlants ?? [];
  const fresh = createForest(forest.seed, unlockedPlants);
  const used = new Set();
  const migratedEntities = [];
  const sortedEntities = [...forest.entities].sort((a, b) => a.id - b.id);

  for (const entity of sortedEntities) {
    const oldPlot = forest.plots[entity.plot] ?? { x: 0, y: 0 };
    const plot = nearestAvailablePlot(oldPlot, fresh.plots, used);
    if (plot < 0) continue;
    used.add(plot);
    migratedEntities.push({ ...entity, plot });
  }

  const oldOccupancy = forest.plots.length
    ? forest.entities.length / forest.plots.length
    : 0;
  const targetEntities = Math.min(
    fresh.plots.length,
    Math.round(oldOccupancy * fresh.plots.length),
  );
  const rng = mulberry32(mixSeed(forest.seed, (forest.stepCount ?? 0) + 0x51de));
  let nextId = Math.max(forest.nextId ?? 1, ...migratedEntities.map((e) => e.id + 1), 1);

  while (migratedEntities.length < targetEntities) {
    const plot = fresh.plots.findIndex((_, i) => !used.has(i));
    if (plot < 0) break;
    used.add(plot);
    migratedEntities.push({
      id: nextId++,
      type: pickPlantType(rng, { ...fresh, theme: forest.theme ?? fresh.theme }),
      stage: 0,
      plot,
    });
  }

  migratedEntities.sort((a, b) => a.id - b.id);
  return {
    ...forest,
    version: FOREST_LAYOUT_VERSION,
    unlockedPlants: [...unlockedPlants],
    theme: forest.theme ?? fresh.theme,
    plots: fresh.plots,
    entities: migratedEntities,
    nextId: Math.max(nextId, forest.nextId ?? nextId),
  };
}

// Fraction of plots that hold something (0..1). Drives the camera zoom.
export function occupancy(forest) {
  return forest.plots.length ? forest.entities.length / forest.plots.length : 0;
}

// Overall maturity (0..1) where 1 == every plot reaches at least the normal
// mature-tree baseline. Old-growth bonus stages can exceed that baseline, so
// the public value is capped.
export function maturity(forest) {
  let total = 0;
  for (const e of forest.entities) total += STAGE_MATURITY[e.type][e.stage];
  const max = forest.plots.length * STAGE_MATURITY.tree[TREE_BASE_MAX_STAGE];
  return max ? Math.min(1, total / max) : 0;
}

// ---- Plant taxonomy + per-forest theming -----------------------------------
//
// Every plant belongs to a category. Each forest gets a deterministic "theme"
// that biases its category mix (and may spotlight one type), so different seeds
// feel distinct — a pine woodland, a tulip meadow, a balanced blend. The theme
// is generated once at createForest() time and snapshot onto the forest.

// Single source of truth: categories → member types. `base` is the neutral
// category share (sums to ~1). Members flagged `unlock: true` only participate
// once their type is in the forest's unlockedPlants list. Add a type by adding
// one member line (+ sprite + costs); add a category by adding one entry and
// re-balancing the `base` shares.
export const PLANT_CATEGORIES = {
  tree:   { base: 0.45, members: [
    { type: ENTITY.TREE },                   // generic tree — base
    { type: ENTITY.BIRCH,   unlock: true },
    { type: ENTITY.MAPLE,   unlock: true },
    { type: ENTITY.OAK,     unlock: true },
    { type: ENTITY.APPLE,   unlock: true },
    { type: ENTITY.WILLOW,  unlock: true },
    { type: ENTITY.BLOSSOM, unlock: true },
    { type: ENTITY.PINE,    unlock: true },
  ] },
  flower: { base: 0.30, members: [
    { type: ENTITY.FLOWER },                  // daisy — base
    { type: ENTITY.TULIP },                   // base
    { type: ENTITY.SUNFLOWER,  unlock: true },
    { type: ENTITY.ROSE,       unlock: true },
    { type: ENTITY.LAVENDER,   unlock: true },
    { type: ENTITY.CLEOME,     unlock: true },
    { type: ENTITY.DANDELION,  unlock: true },
  ] },
  bush:   { base: 0.15, members: [
    { type: ENTITY.SHRUB },                   // base
    { type: ENTITY.BERRY,     unlock: true },
    { type: ENTITY.FERN,      unlock: true },
    { type: ENTITY.PEONY,     unlock: true },
    { type: ENTITY.LILAC,     unlock: true },
    { type: ENTITY.DELPHINIUM, unlock: true },
    { type: ENTITY.MUSHROOM,  unlock: true },
  ] },
  ground: { base: 0.10, members: [
    { type: ENTITY.GRASS },                   // base
  ] },
};

// Types that are unlock-gated, derived from the taxonomy so new unlockables
// wire themselves into the prestige reward pool (see economy.js) automatically.
export function unlockablePlantTypes() {
  const out = [];
  for (const cat of Object.values(PLANT_CATEGORIES)) {
    for (const m of cat.members) if (m.unlock) out.push(m.type);
  }
  return out;
}

export function treeTypes() {
  return PLANT_CATEGORIES.tree.members.map((m) => m.type);
}

export function isTreeType(type) {
  return treeTypes().includes(type);
}

export function canReachOldGrowth(forest, entity) {
  if (!isTreeType(entity.type)) return false;
  const rng = mulberry32(mixSeed(forest.seed, mixSeed(entity.id, OLD_GROWTH_SALT)));
  return rng() < TREE_OLD_GROWTH_CHANCE;
}

export function maxStageForEntity(forest, entity) {
  const max = MAX_STAGE[entity.type];
  if (isTreeType(entity.type) && !canReachOldGrowth(forest, entity)) {
    return Math.min(max, TREE_BASE_MAX_STAGE);
  }
  return max;
}

// A member is available if it's always-on, or its type has been unlocked.
function availableMembers(category, unlocked) {
  return category.members.filter((m) => !m.unlock || unlocked.includes(m.type));
}

// Theme tuning knobs.
const THEME_SALT = 0x7e3a;        // dedicated RNG sub-stream (never the step stream)
const MIN_CATEGORY_SHARE = 0.04;  // floor so no available category fully vanishes
const FEATURE_CHANCE = 0.6;       // chance a forest spotlights one type
const FEATURE_BOOST = 3;          // featured member's within-category multiplier

// Generate a deterministic theme from (seed, unlockedPlants). Returns a small
// serializable object: a flat per-type weight map (unlocks already baked in),
// plus the dominant category and featured type for future naming/UI.
export function generateTheme(seed, unlockedPlants = []) {
  const rng = mulberry32(mixSeed(seed, THEME_SALT));

  // Categories that have at least one available member this forest.
  const cats = Object.entries(PLANT_CATEGORIES)
    .map(([name, cat]) => ({ name, members: availableMembers(cat, unlockedPlants) }))
    .filter((c) => c.members.length > 0);

  // 1. Per-forest concentration: low k → even blend, high k → one dominates.
  const k = 0.4 + rng() * 4;

  // 2. Raw category skew, normalized.
  const raws = cats.map(() => Math.pow(rng(), k));
  const rawTotal = raws.reduce((s, v) => s + v, 0) || 1;

  // 3. Apply the floor so each available category keeps a baseline share.
  const n = cats.length;
  const catShare = {};
  cats.forEach((c, i) => {
    catShare[c.name] = MIN_CATEGORY_SHARE + (1 - n * MIN_CATEGORY_SHARE) * (raws[i] / rawTotal);
  });

  // 4. Optional featured type — one available member spotlighted.
  let featured = null;
  if (rng() < FEATURE_CHANCE) {
    const all = cats.flatMap((c) => c.members.map((m) => m.type));
    featured = all[Math.floor(rng() * all.length)];
  }

  // 5. Flatten to per-type weights: categoryShare × within-category share
  //    (equal split, with the featured member boosted).
  const weights = {};
  for (const c of cats) {
    const boosts = c.members.map((m) => (m.type === featured ? FEATURE_BOOST : 1));
    const boostTotal = boosts.reduce((s, v) => s + v, 0);
    c.members.forEach((m, i) => {
      weights[m.type] = catShare[c.name] * (boosts[i] / boostTotal);
    });
  }

  // Dominant category = highest share (for naming later).
  const dominant = cats.reduce(
    (best, c) => (catShare[c.name] > catShare[best] ? c.name : best),
    cats[0].name,
  );

  return { weights, category: dominant, featured };
}

// Pick a plant type for a new planting, drawn from the forest's theme weights
// with a single rng() draw so the growth-step stream stays in lockstep.
function pickPlantType(rng, forest) {
  // Fallback for older/themeless forests: regenerate deterministically.
  const weights = (forest.theme && forest.theme.weights)
    || generateTheme(forest.seed, forest.unlockedPlants ?? []).weights;
  const entries = Object.entries(weights);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  let r = rng() * total;
  for (const [type, w] of entries) {
    if (r < w) return type;
    r -= w;
  }
  return ENTITY.TREE;
}

// Decide the next growth step deterministically from the forest's state.
// Returns one of:
//   { kind: 'plant',   plot, type, cost }
//   { kind: 'advance', id, type, toStage, cost }
//   { kind: 'none' }                              // forest is full + mature
//
// Deterministic because it is seeded by (seed, stepCount); applyStep bumps
// stepCount so the *following* plan draws from a fresh sub-stream.
//
// options.focus = { x, halfWidth } (world units, x on the same axis as plot.x /
// the renderer's worldHeading) biases this step toward the slice of the ring the
// player is looking at — typing uses it so each word visibly grows something on
// screen. It only narrows the candidate set; if nothing in view qualifies the
// step falls back to the whole ring, so a focused forest still completes.
export function planNextStep(forest, options = {}) {
  const inFocus = focusFilter(forest, options.focus);
  const occupied = new Set(forest.entities.map((e) => e.plot));
  const empties = [];
  for (let i = 0; i < forest.plots.length; i++) {
    if (!occupied.has(i)) empties.push(i);
  }
  const growable = forest.entities.filter((e) => e.stage < maxStageForEntity(forest, e));

  if (empties.length === 0 && growable.length === 0) {
    return { kind: 'none' };
  }

  // A forest begins with a single sapling at the heart of the field — a calm,
  // deterministic founding moment before growth turns procedural.
  if (forest.entities.length === 0) {
    return { kind: 'plant', plot: 0, type: ENTITY.TREE, cost: scaleGrowthCost(PLANT_COST.tree) };
  }

  const rng = mulberry32(mixSeed(forest.seed, forest.stepCount + 1));
  const occ = occupancy(forest);
  const costScale = 1 + occ; // gentle escalation: up to ~2x in a full field

  // Favour planting while the field is sparse; favour advancing as it fills.
  const wantPlant =
    growable.length === 0
      ? true
      : empties.length === 0
        ? false
        : rng() < 1 - occ;

  if (wantPlant) {
    // Choose among the first handful of empty plots in fill order. Because the
    // plot array is a golden-ratio sweep around the ring, that handful is spread
    // all the way around, so growth densifies the whole ring evenly. A larger
    // "scatter" chance uses the full field so the ring never looks patchy.
    const scatterChance = lerp(SCATTER_PLANT_CHANCE_MIN, SCATTER_PLANT_CHANCE_MAX, occ);
    const scatter = rng() < scatterChance;
    const focused = inFocus ? empties.filter(inFocus) : [];
    const pool = focused.length > 0 ? focused : empties;
    const candidateCount = scatter || focused.length > 0 ? pool.length : Math.min(20, pool.length);
    const plot = pool[Math.floor(rng() * candidateCount)];
    const type = pickPlantType(rng, forest);
    return {
      kind: 'plant',
      plot,
      type,
      cost: scaleGrowthCost(PLANT_COST[type] * costScale),
    };
  }

  const focusedGrowable = inFocus ? growable.filter((g) => inFocus(g.plot)) : [];
  const growPool = focusedGrowable.length > 0 ? focusedGrowable : growable;
  const e = growPool[Math.floor(rng() * growPool.length)];
  const toStage = e.stage + 1;
  return {
    kind: 'advance',
    id: e.id,
    type: e.type,
    toStage,
    cost: scaleGrowthCost(ADVANCE_COST[e.type][toStage] * costScale),
  };
}

// Shortest signed distance between two x positions around the ring.
export function wrappedDeltaX(a, b) {
  const half = WORLD_WIDTH / 2;
  return ((a - b + half) % WORLD_WIDTH + WORLD_WIDTH) % WORLD_WIDTH - half;
}

// Returns a plot-index predicate for a { x, halfWidth } focus window, or null
// when there is no usable focus.
function focusFilter(forest, focus) {
  if (!focus || !Number.isFinite(focus.x) || !(focus.halfWidth > 0)) return null;
  return (plotIndex) => {
    const p = forest.plots[plotIndex];
    return p != null && Math.abs(wrappedDeltaX(p.x, focus.x)) <= focus.halfWidth;
  };
}

// Apply a planned step, returning a new forest (never mutates the input).
export function applyStep(forest, step) {
  if (!step || step.kind === 'none') return forest;

  const next = {
    ...forest,
    stepCount: forest.stepCount + 1,
  };

  if (step.kind === 'plant') {
    next.entities = forest.entities.concat({
      id: forest.nextId,
      type: step.type,
      stage: 0,
      plot: step.plot,
    });
    next.nextId = forest.nextId + 1;
  } else if (step.kind === 'advance') {
    next.entities = forest.entities.map((e) =>
      e.id === step.id ? { ...e, stage: step.toStage } : e,
    );
  }

  return next;
}

