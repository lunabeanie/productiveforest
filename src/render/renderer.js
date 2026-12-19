// Render core — draws a forest model onto a Canvas.
//
// Adapter layer: touches the DOM/Canvas but knows nothing about chrome.* or
// how PP is earned. Consumes the pure forest model and paints a calm,
// ambient pixel-art scene. The camera zooms out as the field fills.

import { PALETTE, spriteFor, spriteFrameCount } from './sprites.js';
import { resolveFramePixels, normalizeOverrides } from './spriteModel.js';
import { WORLD_WIDTH, WORLD_HEIGHT, occupancy, isTreeType, canReachOldGrowth } from '../core/forest.js';
import { hashInt } from '../core/rng.js';
import { clamp, lerp, smoothstep, mixColor } from './gfx.js';
import { createSkyRenderer } from './sky.js';
import { projectileFramesFor, impactFramesFor } from './abilityFrames.js';
export {
  DAY_NIGHT_CYCLE_MS,
  SKY_RESUME_MS,
  atmosphereAt,
  cloudCoverAt,
  skyPhaseAt,
  lerpCircularPhase,
} from '../sky/atmosphere.js';

// World units per sprite pixel. Tuned so a mature tree (~13 px wide) is about
// one plot-spacing across, giving a believably dense canopy when full.
const CELL = 2.2;
// Vertical foreshortening — squashes depth so the field reads as ground
// receding to a horizon rather than a flat top-down grid.
const DEPTH = 0.72;
const HORIZON = 0.66; // normal-camera world y=0 position (fraction of canvas height)

// The world is a looping ring RING_SCREENS screens wide. The camera frames one
// screen-wide slice (VIEW_WIDTH); the player drags the land to turn around the
// ring, and entities/creatures are drawn wrapped (modulo WORLD_WIDTH) so the
// seam is invisible. VIEW_WIDTH matches the old single-screen world width, so the
// zoom/feel of one slice is unchanged from before the ring.
const RING_SCREENS = 4;
const VIEW_WIDTH = WORLD_WIDTH / RING_SCREENS;

export const SONGBIRD_ROOT_HZ = 261.6255653005986; // C4
export const SONGBIRD_INTERVALS = [2, 4, 5, 7, 9, 11, 12];
const ALWAYS_FLYING_CREATURES = new Set(['butterfly', 'bumblebee', 'songbird', 'fairy']);
// Creatures that use the slingshot attack animation: slow pull-back then fast
// snap-forward, rather than the standard hop-and-kick lunge.
const SLINGSHOT_CREATURES = new Set(['bumblebee', 'deer']);
const FIELD_TOP_Y = -WORLD_HEIGHT / 2 - 16;
const FIELD_BOTTOM_Y = WORLD_HEIGHT / 2 + 6;

export function forestCameraForViewport(W, H, occupancyValue = 0, skyPan = 0) {
  const ease = smoothstep(occupancyValue);
  const fitW = W / (VIEW_WIDTH + 24);
  const fitH = (H * 0.92) / (WORLD_HEIGHT * DEPTH + 28);
  const scaleFar = Math.min(fitW, fitH);
  const scaleClose = scaleFar * 1.28;
  const baseScale = lerp(scaleClose, scaleFar, ease);
  const baseCenterY = H * HORIZON;
  const baseGroundTopY = baseCenterY + FIELD_TOP_Y * baseScale * DEPTH;

  // Stargaze keeps the sky/ground boundary low, then shrinks the world just
  // enough that the whole playable field still fits below it.
  const targetGroundTopY = clamp(baseGroundTopY + H * 0.30, H * 0.44, H * 0.58);
  const bottomPad = Math.max(10, H * 0.018);
  const verticalFit = (H - bottomPad - targetGroundTopY) / ((FIELD_BOTTOM_Y - FIELD_TOP_Y) * DEPTH);
  const horizontalFit = W / (VIEW_WIDTH + 36);
  const targetScale = Math.max(0.1, Math.min(baseScale, horizontalFit, verticalFit));
  const targetCenterY = targetGroundTopY - FIELD_TOP_Y * targetScale * DEPTH;

  const t = smoothstep(skyPan);
  const scale = lerp(baseScale, targetScale, t);
  const worldCenterY = lerp(baseCenterY, targetCenterY, t);
  const groundTopY = worldCenterY + FIELD_TOP_Y * scale * DEPTH;
  const worldBottomY = worldCenterY + FIELD_BOTTOM_Y * scale * DEPTH;
  return {
    scale,
    camX: W / 2,
    worldCenterY,
    groundTopY,
    worldBottomY,
  };
}

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const sky = createSkyRenderer(ctx);

  // Cache of rasterised sprites keyed by type:stage:pixelSize.
  const spriteCache = new Map();

  // Player-drawn pixel-art overrides from the in-game editor, keyed
  // `${type}:${frame}` -> { pixels, enabled }. Renderer-only and viewer-owned
  // (newtab loads/subscribes them from storage and pushes them in here); never
  // touches game state. Setting them clears the raster cache so the new art
  // shows immediately.
  let customSprites = {};
  function setCustomSprites(map) {
    customSprites = normalizeOverrides(map);
    spriteCache.clear();
  }

  // ---- Creature runtime state -------------------------------------------
  // Keyed by creature id. Created lazily when a creature first appears in state.
  const creatureRuntimes = new Map();
  let lastNow = 0;

  // ---- World ring pan ----------------------------------------------------
  // Player's pan position around the looping ring, in world units [0, WORLD_WIDTH).
  // Dragging the land turns this; entities are drawn wrapped relative to it. The
  // sky rotates in lockstep (one full loop = one full 360° turn). Reset on new
  // forest. `lastForestScale` caches the per-frame scale so px→world drag
  // conversion works from the event handler. `lastGroundTopY` lets the page tell
  // whether a pointer press is over the sky or the land.
  let worldHeading = 0;
  let lastForestScale = 1;
  let lastGroundTopY = 0;
  const HALF_WORLD = WORLD_WIDTH / 2;
  const wrapWorldX = (x) => ((x + HALF_WORLD) % WORLD_WIDTH + WORLD_WIDTH) % WORLD_WIDTH - HALF_WORLD;
  function applyHeadingToSky() {
    sky.setWorldAzimuth((worldHeading / WORLD_WIDTH) * 360);
  }
  function panWorld(dxPx) {
    if (battleRuntime) return; // pan is locked while a battle is staged
    const worldDx = dxPx / Math.max(0.0001, lastForestScale);
    worldHeading = ((worldHeading - worldDx) % WORLD_WIDTH + WORLD_WIDTH) % WORLD_WIDTH;
    applyHeadingToSky();
  }
  function getHeading() { return worldHeading; }
  function setHeading(h) {
    worldHeading = ((h % WORLD_WIDTH) + WORLD_WIDTH) % WORLD_WIDTH;
    applyHeadingToSky();
  }
  function getHorizonY() { return lastGroundTopY; }
  function isBattleActive() { return battleRuntime != null; }
  function prefersHighFrameRate() {
    if (battleProjectiles.length || battleImpactEffects.size || battleTextEffects.size) return true;
    for (const rt of creatureRuntimes.values()) {
      if (rt.lunge) return true;
    }
    if (battleRuntime) {
      for (const rt of battleRuntime.enemies.values()) {
        if (rt.lunge) return true;
      }
    }
    return false;
  }

  // Berry bush IDs stripped by a cardinal this growth cycle. Cleared on new forest.
  const strippedBerryIds = new Set();
  // Dandelion poof particles — one per stage-4 dandelion, keyed by entity id.
  const poofParticles = new Map();
  const noteParticles = new Map();
  const battleTextEffects = new Map();
  // Short-lived on-target impact glyphs (melee hit sparks). Pinned to the world
  // position of the hit; scale up + fade then expire. Reset on seed/battle end.
  const battleImpactEffects = new Map();
  // In-flight ranged-ability projectiles (world space). Each resolves its
  // promise + fires onImpact when it reaches the target. Reset on seed change /
  // battle end so awaits never hang.
  let battleProjectiles = [];
  const creatureHitboxes = new Map();
  let statusIconHitboxes = []; // [{ x, y, w, h, effect }] — rebuilt each frame
  let nextNoteId = 1;
  let nextBattleTextId = 1;
  let nextBattleImpactId = 1;
  let audioContext = null;
  let lastForestSeed = null;

  // ---- Flower entity types — visited by butterfly / bumblebee. ---------------
  const FLOWER_ENTITY_TYPES = new Set([
    'flower', 'tulip', 'rose', 'lavender', 'cleome', 'peony', 'sunflower', 'dandelion',
  ]);

  // ---- Particle / effect maps for ambient animal behaviors. ------------------
  // Squirrel: buried acorn decorations left in the ground.
  const acornParticles = new Map();
  // Butterfly / bumblebee: pollen motes that float up from visited flowers.
  const pollenParticles = new Map();
  // Bumblebee: shimmer ring that expands from a pollinated flower.
  const shimmerEffects = new Map();
  let nextAcornId = 1;
  let nextPollenId = 1;
  let nextShimmerId = 1;

  // ---- Battle mode runtime (renderer-only, never touches game state) ---------
  // null when no battle is active.
  let battleRuntime = null;
  // { allyIds:Set, enemies:Map(id->rt), units:Map(id->{hp,maxHp,side,alive}), nextEnemyId }

  function initCreatureRuntime(creature) {
    const r1 = hashInt(creature.id * 3 + 1);
    const r2 = hashInt(creature.id * 3 + 2);
    const r3 = hashInt(creature.id * 3 + 3);
    const isCardinal = creature.type === 'cardinal';
    const isSongbird = creature.type === 'songbird';
    const isAlwaysFlying = ALWAYS_FLYING_CREATURES.has(creature.type);
    return {
      id: creature.id,
      type: creature.type,
      wx: (r1 * 2 - 1) * (WORLD_WIDTH * 0.44),
      wy: (r2 * 2 - 1) * (WORLD_HEIGHT * 0.40),
      behavior: 'idle',           // 'idle' | 'walk' | 'bounce'
      behaviorTimer: r3 * 1500 + 400,
      dir: r3 * Math.PI * 2,
      facing: r3 > 0.5 ? 1 : -1, // 1 = right, -1 = left
      walkFrame: 0,
      walkFrameTimer: 300,
      bouncePhase: r1 * Math.PI * 2,
      // Cardinal toggles between ground-hopping and low flight; always-flying
      // creatures stay airborne.
      flightMode: isCardinal || isAlwaysFlying ? true : false,
      flightModeTimer: isCardinal ? 3000 + r1 * 5000 : 0,
      noteTimer: isSongbird ? 800 + r1 * 1800 : 0,
      // Owl-specific perch state.
      // owlMode: 'ground'     — wanders normally, waits for an old-growth tree to appear
      //          'ascending'  — flies toward it (wx/wy glide, owlElevation rises)
      //          'perched'    — locked to tree canopy top until the forest resets
      //          'descending' — owlElevation drops back to 0 after forest reset
      owlMode: creature.type === 'owl' ? 'ground' : null,
      owlTargetWx: 0,
      owlTargetWy: 0,
      owlElevation: 0,          // sprite-row units above ground (0 = landed, -14 = at canopy top)
      owlModeTimer: creature.type === 'owl' ? 5000 + r1 * 8000 : 0,
      // Battle mode fields (null/default when no battle)
      zoneMinX: null,           // null = use default world bounds
      zoneMaxX: null,
      exitMode: null,           // null | 'exiting' | 'offstage' | 'returning'
      exitDir: -1,              // -1=left, 1=right for 'exiting' mode
      returnTargetWx: 0,
      returnTargetWy: null,
      returnSpeed: null,        // null = default 22 wu/s; set higher for fast battle entry
      lunge: null,              // active lunge animation state

      // ---- Ambient behavior fields (per-type, ignored for other types). -----
      // General: when true, tickCreature skips its normal movement so a
      // special behavior can drive position/state directly.
      customMovement: false,
      // When non-null, overrides the frame index selected in the draw loop.
      displayFrame: null,

      // Squirrel: occasionally stops and buries an acorn.
      squirrelDigCooldown: creature.type === 'squirrel' ? 8000 + r2 * 12000 : 0,
      squirrelDigging: false,
      squirrelDigTimer: 0,

      // Bunny: binkies (big joy-jump) when the forest is well-filled.
      bunnyBinkyCooldown: creature.type === 'bunny' ? 14000 + r1 * 20000 : 0,
      bunnyBinkyTimer: 0,
      bunnyBinkyLife: 900,
      bunkyFlipped: false,      // facing flip happens once at binky apex

      // Fox: slowly stalks nearby squirrels / bunnies; prey flees.
      foxStalkCooldown: creature.type === 'fox' ? 12000 + r2 * 15000 : 0,
      foxStalkTargetId: null,
      foxStalkTimer: 0,

      // Butterfly: drifts to a nearby flower and rests briefly.
      butterflyLandCooldown: creature.type === 'butterfly' ? 5000 + r1 * 10000 : 0,
      butterflyLandTimer: 0,
      butterflyLandWx: 0,
      butterflyLandWy: 0,
      butterflyLandSeeking: false,
      butterflyLandTargetWx: 0,
      butterflyLandTargetWy: 0,

      // Bumblebee: flies purposefully to flowers and pollinates a chain of them.
      bumblebeePollinateCooldown: creature.type === 'bumblebee' ? 3000 + r2 * 6000 : 0,
      bumblebeePollinateTarget: null,   // { wx, wy } of current flower
      bumblebeePollinateHoverTimer: 0,
      bumblebeePollinateChain: 0,

      // Hedgehog: curls into a ball when another creature passes nearby.
      hedgehogCurlCooldown: creature.type === 'hedgehog' ? 5000 + r1 * 9000 : 0,
      hedgehogCurled: false,
      hedgehogCurlTimer: 0,

      // Deer: walks to a nearby ground tile and grazes.
      deerGrazeCooldown: creature.type === 'deer' ? 6000 + r2 * 14000 : 0,
      deerGrazeTargetWx: 0,
      deerGrazeTargetWy: 0,
      deerGrazeWalking: false,
      deerGrazeTimer: 0,
      deerGrazeHeadDown: false,
      deerHeadRaiseTimer: 0,

      // Frog: flicks its tongue toward a nearby point.
      frogTongueCooldown: creature.type === 'frog' ? 3000 + r1 * 7000 : 0,
      frogTongueTimer: 0,
      frogTongueLife: 280,
      frogTongueToWx: 0,
      frogTongueToWy: 0,
    };
  }

  function syncCreatureRuntimes(creatures) {
    const ids = new Set(creatures.map((c) => c.id));
    for (const id of creatureRuntimes.keys()) {
      if (!ids.has(id)) creatureRuntimes.delete(id);
    }
    for (const c of creatures) {
      if (!creatureRuntimes.has(c.id)) {
        creatureRuntimes.set(c.id, initCreatureRuntime(c));
      }
    }
  }

  function tickCreature(rt, dtMs, forest) {
    // ---- Battle exit / return modes --------------------------------------
    if (rt.exitMode === 'offstage') return;

    if (rt.exitMode === 'exiting') {
      rt.wx += rt.exitDir * 28 * dtMs / 1000;
      rt.facing = rt.exitDir;
      rt.behavior = 'walk';
      const past = rt.exitDir < 0
        ? rt.wx < -(VIEW_WIDTH / 2 + 10)
        : rt.wx >  (VIEW_WIDTH / 2 + 10);
      if (past) rt.exitMode = 'offstage';
      return;
    }

    if (rt.exitMode === 'returning') {
      const dx = rt.returnTargetWx - rt.wx;
      const targetWy = rt.returnTargetWy ?? rt.wy;
      const dy = targetWy - rt.wy;
      const dist = Math.hypot(dx, dy);
      if (Math.abs(dx) > 0.1) rt.facing = dx > 0 ? 1 : -1;
      rt.behavior = 'walk';
      // Animate walk/flight frames while moving into position.
      rt.walkFrameTimer -= dtMs;
      if (rt.walkFrameTimer <= 0) {
        rt.walkFrame = 1 - rt.walkFrame;
        rt.walkFrameTimer = rt.type === 'bumblebee' ? 100
          : rt.type === 'butterfly' ? 180
          : rt.type === 'cardinal' ? 160
          : rt.type === 'songbird' ? 150
          : rt.type === 'fairy' ? 140
          : rt.type === 'owl' ? 700
          : rt.type === 'frog' ? 380
          : 240;
      }
      const step = (rt.returnSpeed ?? 22) * dtMs / 1000;
      if (dist <= step) {
        rt.wx = rt.returnTargetWx;
        rt.wy = targetWy;
        rt.exitMode = null;
        rt.returnTargetWy = null;
        rt.returnSpeed = null;
        rt.behavior = 'idle';
        rt.behaviorTimer = 600 + Math.random() * 1000;
      } else {
        rt.wx += (dx / dist) * step;
        rt.wy += (dy / dist) * step;
      }
      return;
    }

    // ---- Lunge animation (battle attack) --------------------------------
    if (rt.lunge) {
      const L = rt.lunge;
      L.elapsed = (L.elapsed ?? 0) + dtMs;
      const W = 220, F = 550; // shared: wait, forward-move ms

      if (L.isSlingshot) {
        // Slingshot: after moving to the enemy the creature eases slowly backward
        // (pull-back frame), then snaps forward very fast (snap-to frame).
        // The appeal is the contrast: slow tension build → instant release.
        const PB = 400, SF = 100, D = 150, H = 400, B = 500; // pull-back, snap-forward, land, hold, back ms
        if (L.elapsed < W) {
          rt.behavior = 'idle';
        } else if (L.elapsed < W + F) {
          const t = (L.elapsed - W) / F;
          rt.wx = L.origWx + (L.targetWx - L.origWx) * t;
          rt.wy = L.origWy + (L.targetWy - L.origWy) * t;
          rt.behavior = 'walk';
          rt.walkFrameTimer -= dtMs;
          if (rt.walkFrameTimer <= 0) { rt.walkFrame = 1 - rt.walkFrame; rt.walkFrameTimer = 240; }
        } else if (L.elapsed < W + F + PB) {
          // Slow pull-back: ease-in curve so the creature starts moving slowly
          // and accelerates into the pulled position. Show pull-back sprite frame.
          const t = (L.elapsed - W - F) / PB;
          const eased = t * t; // ease-in: starts slow, builds tension
          rt.wx = L.targetWx + (L.snapPullWx - L.targetWx) * eased;
          rt.wy = L.targetWy;
          rt.behavior = 'idle';
          if (L.hasKick) rt.lungeKick = 0; // pull-back sprite (frame 2)
        } else if (L.elapsed < W + F + PB + SF) {
          // Fast snap-forward: ease-out curve so the creature decelerates into
          // impact. Show snap-to sprite frame.
          const t = (L.elapsed - W - F - PB) / SF;
          const eased = 1 - (1 - t) * (1 - t); // ease-out: fast start, lands soft
          rt.wx = L.snapPullWx + (L.targetWx - L.snapPullWx) * eased;
          rt.wy = L.targetWy;
          if (L.hasKick) rt.lungeKick = 1; // snap-to sprite (frame 3)
        } else if (L.elapsed < W + F + PB + SF + D) {
          rt.wx = L.targetWx;
          rt.wy = L.targetWy;
          if (L.hasKick) rt.lungeKick = 1;
          if (!L.contacted) { L.contacted = true; L.onContact?.(); }
        } else if (L.elapsed < W + F + PB + SF + D + H) {
          rt.wx = L.targetWx;
          rt.wy = L.targetWy;
          rt.behavior = 'idle';
        } else if (L.elapsed < W + F + PB + SF + D + H + B) {
          const t = (L.elapsed - W - F - PB - SF - D - H) / B;
          rt.lungeKick = null;
          rt.wx = L.targetWx + (L.origWx - L.targetWx) * t;
          rt.wy = L.targetWy + (L.origWy - L.targetWy) * t;
          rt.behavior = 'walk';
          rt.walkFrameTimer -= dtMs;
          if (rt.walkFrameTimer <= 0) { rt.walkFrame = 1 - rt.walkFrame; rt.walkFrameTimer = 240; }
        } else {
          rt.wx = L.origWx; rt.wy = L.origWy;
          rt.lungeKick = null;
          rt.behavior = 'idle'; rt.behaviorTimer = 400;
          const res = L.resolve;
          rt.lunge = null;
          res?.();
        }

      } else {
        // Standard hop-and-kick lunge (bunny, fox, hedgehog, cardinal, etc.)
        const J = 340, D = 150, H = 400, B = 500; // jump, land, hold, back ms
        if (L.elapsed < W) {
          // Briefly face the target and hold — name hasn't appeared yet for melee.
          rt.behavior = 'idle';
        } else if (L.elapsed < W + F) {
          const t = (L.elapsed - W) / F;
          rt.wx = L.origWx + (L.targetWx - L.origWx) * t;
          rt.wy = L.origWy + (L.targetWy - L.origWy) * t;
          rt.behavior = 'walk';
          rt.walkFrameTimer -= dtMs;
          if (rt.walkFrameTimer <= 0) { rt.walkFrame = 1 - rt.walkFrame; rt.walkFrameTimer = 240; }
        } else if (L.elapsed < W + F + J) {
          // The hop. For creatures with a kick pose (extra sprite frames) this is
          // a small hop that doubles as the kick: wind-up frame rising, strike
          // frame falling, so the strike lands at the bottom = the contact below.
          const t = (L.elapsed - W - F) / J;
          rt.wx = L.targetWx;
          rt.wy = L.targetWy - Math.sin(t * Math.PI) * L.hopHeight;
          // Hold the wind-up (rising) pose a touch past the apex so the jump-up
          // frame stays readable, then switch to the strike frame on the way down.
          if (L.hasKick) rt.lungeKick = t < 0.6 ? 0 : 1; // 0 = wind-up, 1 = strike
        } else if (L.elapsed < W + F + J + D) {
          rt.wx = L.targetWx;
          rt.wy = L.targetWy;
          if (L.hasKick) rt.lungeKick = 1; // hold the strike pose through impact
          if (!L.contacted) { L.contacted = true; L.onContact?.(); }
        } else if (L.elapsed < W + F + J + D + H) {
          // Hold at target — aura, ability name, and the impact glyph read here.
          // Kick creatures keep the strike pose (lungeKick stays 1) so the foot
          // stays planted while the hit lands; the picker prioritises it over idle.
          rt.wx = L.targetWx;
          rt.wy = L.targetWy;
          rt.behavior = 'idle';
        } else if (L.elapsed < W + F + J + D + H + B) {
          const t = (L.elapsed - W - F - J - D - H) / B;
          rt.lungeKick = null; // back to normal frames for the walk home
          rt.wx = L.targetWx + (L.origWx - L.targetWx) * t;
          rt.wy = L.targetWy + (L.origWy - L.targetWy) * t;
          rt.behavior = 'walk';
          rt.walkFrameTimer -= dtMs;
          if (rt.walkFrameTimer <= 0) { rt.walkFrame = 1 - rt.walkFrame; rt.walkFrameTimer = 240; }
        } else {
          rt.wx = L.origWx; rt.wy = L.origWy;
          rt.lungeKick = null;
          rt.behavior = 'idle'; rt.behaviorTimer = 400;
          const res = L.resolve;
          rt.lunge = null;
          res?.();
        }
      }
      return;
    }

    // ---- Owl perch state machine ------------------------------------------
    // An owl wanders on the ground until an old-growth tree (stage ≥ 3) grows.
    // It then flies up to the canopy, perches there, and descends on forest reset.
    if (rt.type === 'owl') {
      const ELEV_SPEED = 5.5; // sprite-row units per second

      if (rt.owlMode === 'ascending') {
        // Glide horizontally toward the tree's ground position.
        const dx = rt.owlTargetWx - rt.wx;
        const dy = rt.owlTargetWy - rt.wy;
        const dist = Math.hypot(dx, dy);
        const dt = dtMs / 1000;
        if (dist > 1.5) {
          const spd = 20;
          rt.wx += (dx / dist) * spd * dt;
          rt.wy += (dy / dist) * spd * dt;
          rt.facing = dx >= 0 ? 1 : -1;
        } else {
          rt.wx = rt.owlTargetWx;
          rt.wy = rt.owlTargetWy;
        }
        // Rise toward canopy top.
        rt.owlElevation = Math.max(-14, rt.owlElevation - ELEV_SPEED * dt);
        // Transition to perched once both position and elevation are settled.
        if (rt.owlElevation <= -14 && dist <= 1.5) {
          rt.owlMode = 'perched';
          rt.owlElevation = -14;
          rt.behavior = 'idle';
          rt.walkFrame = 0;
          rt.walkFrameTimer = 4000 + Math.random() * 7000; // first blink delay
        }
        return;

      } else if (rt.owlMode === 'perched') {
        // Stay locked to the tree plot; blink occasionally (frame 1 = eyelids down).
        rt.wx = rt.owlTargetWx;
        rt.wy = rt.owlTargetWy;
        rt.owlElevation = -14;
        rt.behavior = 'idle';
        rt.walkFrameTimer -= dtMs;
        if (rt.walkFrameTimer <= 0) {
          rt.walkFrame = 1 - rt.walkFrame;
          rt.walkFrameTimer = rt.walkFrame === 1
            ? 160                              // blink held for 160 ms
            : 4000 + Math.random() * 7000;    // eyes open for 4–11 s
        }
        return;

      } else if (rt.owlMode === 'descending') {
        // Lower elevation back to ground; once landed, resume wandering.
        rt.behavior = 'idle';
        rt.owlElevation = Math.min(0, rt.owlElevation + ELEV_SPEED * (dtMs / 1000));
        rt.walkFrame = 0;
        if (rt.owlElevation >= 0) {
          rt.owlMode = 'ground';
          rt.owlElevation = 0;
          rt.owlModeTimer = 3000 + Math.random() * 5000; // short rest before seeking again
          rt.behavior = 'idle';
          rt.behaviorTimer = 1000 + Math.random() * 2000;
        }
        return;

      } else {
        // 'ground': count down, then look for an eligible old-growth tree.
        rt.owlModeTimer -= dtMs;
        if (rt.owlModeTimer <= 0 && forest) {
          // Find tree-type entities at stage ≥ 3 that are actually old-growth eligible.
          let best = null;
          let bestDist = Infinity;
          for (const e of forest.entities) {
            if (!isTreeType(e.type) || e.stage < 3) continue;
            if (!canReachOldGrowth(forest, e)) continue;
            const plot = forest.plots[e.plot];
            const d = Math.hypot(plot.x - rt.wx, plot.y - rt.wy);
            if (d < bestDist) { bestDist = d; best = { e, plot }; }
          }
          if (best) {
            rt.owlTargetWx = best.plot.x;
            rt.owlTargetWy = best.plot.y;
            rt.owlMode = 'ascending';
          } else {
            // No old-growth tree yet — check again later.
            rt.owlModeTimer = 8000 + Math.random() * 10000;
          }
        }
        // Fall through to the normal owl ground-behavior tick below.
      }
    }
    // ---- End owl perch state machine ----------------------------------------

    // A special ambient behavior (squirrel dig, fox stalk, deer graze, etc.) has
    // taken over this creature's position / state; skip normal wandering entirely.
    if (rt.customMovement) return;

    // Cardinal toggles between ground-hopping and brief low-flight bursts.
    if (rt.type === 'cardinal') {
      rt.flightModeTimer -= dtMs;
      if (rt.flightModeTimer <= 0) {
        rt.flightMode = !rt.flightMode;
        rt.flightModeTimer = rt.flightMode
          ? 2000 + Math.random() * 3000   // fly for 2–5 s
          : 5000 + Math.random() * 7000;  // ground for 5–12 s
        rt.behavior = 'idle';
        rt.behaviorTimer = 300;
      }
    }

    const FLYING = ALWAYS_FLYING_CREATURES.has(rt.type) || (rt.type === 'cardinal' && rt.flightMode);
    const SPEED = FLYING
      ? (rt.type === 'bumblebee' ? 10 : rt.type === 'cardinal' ? 18 : rt.type === 'songbird' ? 13 : rt.type === 'fairy' ? 11 : 7)
      : (rt.type === 'cardinal' ? 12 : rt.type === 'owl' ? 4 : rt.type === 'frog' ? 8 : 14);

    rt.behaviorTimer -= dtMs;
    if (rt.behaviorTimer <= 0) {
      const r = Math.random();
      if (FLYING) {
        // Flying creatures only idle or glide — no bounce.
        if (r < 0.45) {
          rt.behavior = 'idle';
          rt.behaviorTimer = 1000 + Math.random() * 2000;
        } else {
          rt.behavior = 'walk'; // gentle glide / dart
          rt.dir = Math.random() * Math.PI * 2;
          rt.facing = Math.cos(rt.dir) >= 0 ? 1 : -1;
          rt.behaviorTimer = 1500 + Math.random() * 2500;
        }
      } else if (rt.type === 'owl') {
        // Owl: long perching pauses, rare short shuffles, never bounces.
        if (r < 0.70) {
          rt.behavior = 'idle';
          rt.behaviorTimer = 4000 + Math.random() * 8000;
        } else {
          rt.behavior = 'walk';
          rt.dir = Math.random() * Math.PI * 2;
          rt.facing = Math.cos(rt.dir) >= 0 ? 1 : -1;
          rt.behaviorTimer = 500 + Math.random() * 800;
        }
      } else if (rt.behavior === 'bounce') {
        rt.behavior = 'idle';
        rt.behaviorTimer = rt.type === 'frog' ? 200 + Math.random() * 600 : 800 + Math.random() * 2000;
      } else if (rt.type === 'frog') {
        // Frogs spend most of their time hopping — prefer bounce, then walk, rarely idle.
        if (r < 0.25) {
          rt.behavior = 'idle';
          rt.behaviorTimer = 800 + Math.random() * 1500;
        } else if (r < 0.60) {
          rt.behavior = 'walk';
          rt.dir = Math.random() * Math.PI * 2;
          rt.facing = Math.cos(rt.dir) >= 0 ? 1 : -1;
          rt.behaviorTimer = 800 + Math.random() * 1400;
        } else {
          rt.behavior = 'bounce';
          rt.behaviorTimer = 300 + Math.random() * 500;
        }
      } else if (r < 0.40) {
        rt.behavior = 'idle';
        rt.behaviorTimer = 1200 + Math.random() * 3000;
      } else if (r < 0.82) {
        rt.behavior = 'walk';
        rt.dir = Math.random() * Math.PI * 2;
        rt.facing = Math.cos(rt.dir) >= 0 ? 1 : -1;
        rt.behaviorTimer = 1200 + Math.random() * 2800;
      } else {
        rt.behavior = 'bounce';
        rt.behaviorTimer = 500 + Math.random() * 700;
      }
    }

    if (rt.behavior === 'walk') {
      const dt = dtMs / 1000;
      const nx = rt.wx + Math.cos(rt.dir) * SPEED * dt;
      const ny = rt.wy + Math.sin(rt.dir) * SPEED * dt;
      const by = WORLD_HEIGHT / 2 - 6;
      // Battle confines a unit to its side's zone (bounce off the wall). Free
      // roam has no horizontal walls — the unit wraps around the ring instead.
      const hasZone = rt.zoneMinX != null || rt.zoneMaxX != null;
      if (hasZone) {
        const bx = WORLD_WIDTH / 2 - 6;
        const zMinX = rt.zoneMinX ?? -bx;
        const zMaxX = rt.zoneMaxX ?? bx;
        if (nx < zMinX || nx > zMaxX) {
          rt.dir = Math.PI - rt.dir;
          rt.facing = Math.cos(rt.dir) >= 0 ? 1 : -1;
        } else {
          rt.wx = nx;
        }
      } else {
        rt.wx = wrapWorldX(nx);
      }
      if (Math.abs(ny) > by) {
        rt.dir = -rt.dir;
      } else {
        rt.wy = ny;
      }

      rt.walkFrameTimer -= dtMs;
        if (rt.walkFrameTimer <= 0) {
          rt.walkFrame = 1 - rt.walkFrame;
          rt.walkFrameTimer = rt.type === 'bumblebee' ? 100
        : rt.type === 'butterfly' ? 180
        : rt.type === 'cardinal' ? 160
        : rt.type === 'songbird' ? 150
        : rt.type === 'fairy' ? 140
        : rt.type === 'owl' ? 700
        : rt.type === 'frog' ? 380
        : 240;
      }
    } else {
      rt.walkFrame = 0;
    }
  }

  // ============================================================
  // AMBIENT ANIMAL BEHAVIORS
  // ============================================================

  // --- Helpers -------------------------------------------------------

  function findNearbyFlower(forest, fromWx, fromWy, excludeWx, excludeWy) {
    let best = null;
    let bestDist = Infinity;
    for (const e of forest.entities) {
      if (!FLOWER_ENTITY_TYPES.has(e.type) || e.stage < 1) continue;
      const p = forest.plots[e.plot];
      // Exclude the current flower (for bee chaining) by position proximity.
      if (excludeWx != null && Math.hypot(p.x - excludeWx, p.y - excludeWy) < 4) continue;
      const d = Math.hypot(p.x - fromWx, p.y - fromWy);
      if (d > 3 && d < 75 && d < bestDist) { bestDist = d; best = { wx: p.x, wy: p.y - 5 }; }
    }
    return best;
  }

  function spawnPollenParticle(wx, wy) {
    const id = nextPollenId++;
    pollenParticles.set(id, {
      wx: wx + (Math.random() - 0.5) * 6,
      wy,
      vx: (Math.random() - 0.5) * 2.2,
      vy: -1.8 - Math.random() * 1.6,
      age: 0,
      life: 1100 + Math.random() * 900,
    });
  }

  function spawnShimmerEffect(wx, wy) {
    shimmerEffects.set(nextShimmerId++, { wx, wy, age: 0, life: 700 });
  }

  // --- Per-type behavior ticks ----------------------------------------

  function tickSquirrelBehavior(rt, dtMs, forest) {
    if (rt.squirrelDigging) {
      rt.squirrelDigTimer -= dtMs;
      rt.customMovement = true;
      rt.behavior = 'bounce';
      if (rt.squirrelDigTimer <= 0) {
        // Plant a buried acorn; sparkle the nearest not-fully-grown tree.
        let sparkleWx = null;
        let sparkleWy = null;
        for (const e of forest.entities) {
          if (!isTreeType(e.type)) continue;
          const p = forest.plots[e.plot];
          if (Math.hypot(p.x - rt.wx, p.y - rt.wy) < 50) {
            sparkleWx = p.x;
            sparkleWy = p.y;
            break;
          }
        }
        acornParticles.set(nextAcornId++, {
          wx: rt.wx + (Math.random() * 2 - 1) * 3,
          wy: rt.wy,
          age: 0,
          life: 9000 + Math.random() * 12000,
          sparkleWx,
          sparkleWy,
          sparkled: false,
          sparkleAge: 0,
        });
        rt.squirrelDigging = false;
        rt.customMovement = false;
        rt.squirrelDigCooldown = 16000 + Math.random() * 20000;
        rt.behavior = 'idle';
        rt.behaviorTimer = 1200 + Math.random() * 1500;
      }
      return;
    }
    rt.squirrelDigCooldown -= dtMs;
    if (rt.squirrelDigCooldown <= 0 && (rt.behavior === 'idle' || rt.behavior === 'walk')) {
      rt.squirrelDigging = true;
      rt.squirrelDigTimer = 1000 + Math.random() * 700;
      rt.customMovement = true;
      rt.behavior = 'bounce';
      rt.behaviorTimer = 2000;
    }
  }

  function tickBunnyBehavior(rt, dtMs, forest) {
    if (rt.bunnyBinkyTimer > 0) {
      rt.bunnyBinkyTimer -= dtMs;
      rt.customMovement = true;
      rt.behavior = 'bounce';
      // Flip facing once at the apex for the "twist" effect.
      if (!rt.bunkyFlipped && rt.bunnyBinkyTimer < rt.bunnyBinkyLife * 0.5) {
        rt.facing = -rt.facing;
        rt.bunkyFlipped = true;
      }
      if (rt.bunnyBinkyTimer <= 0) {
        rt.bunnyBinkyTimer = 0;
        rt.customMovement = false;
        rt.bunkyFlipped = false;
        rt.bunnyBinkyCooldown = 22000 + Math.random() * 30000;
        rt.behavior = 'idle';
        rt.behaviorTimer = 600 + Math.random() * 800;
      }
      return;
    }
    rt.bunnyBinkyCooldown -= dtMs;
    if (rt.bunnyBinkyCooldown <= 0 && (rt.behavior === 'idle' || rt.behavior === 'walk')) {
      // Only binky when the forest has enough mature plants.
      const matureCount = (forest?.entities ?? []).filter((e) => e.stage >= 1).length;
      if (matureCount >= 8) {
        rt.bunnyBinkyLife = 900;
        rt.bunnyBinkyTimer = rt.bunnyBinkyLife;
        rt.bunkyFlipped = false;
        rt.customMovement = true;
        rt.behavior = 'bounce';
        rt.behaviorTimer = 1200;
      } else {
        rt.bunnyBinkyCooldown = 6000 + Math.random() * 8000;
      }
    }
  }

  function tickFoxBehavior(rt, dtMs, creatures) {
    if (rt.foxStalkTargetId != null) {
      rt.foxStalkTimer -= dtMs;
      const targetRt = creatureRuntimes.get(rt.foxStalkTargetId);
      if (rt.foxStalkTimer <= 0 || !targetRt || targetRt.exitMode) {
        // Give up and trot away.
        rt.foxStalkTargetId = null;
        rt.customMovement = false;
        rt.foxStalkCooldown = 20000 + Math.random() * 20000;
        rt.behavior = 'walk';
        rt.dir = Math.PI + rt.dir; // turn around
        rt.facing = Math.cos(rt.dir) >= 0 ? 1 : -1;
        rt.behaviorTimer = 1500 + Math.random() * 2000;
        return;
      }
      // Creep toward prey (slow, deliberate).
      const dx = targetRt.wx - rt.wx;
      const dy = targetRt.wy - rt.wy;
      const dist = Math.hypot(dx, dy);
      rt.customMovement = true;
      rt.behavior = 'walk';
      rt.facing = dx >= 0 ? 1 : -1;
      if (dist > 2) {
        const spd = 4.5;
        rt.wx += (dx / dist) * spd * (dtMs / 1000);
        rt.wy += (dy / dist) * spd * (dtMs / 1000);
        rt.walkFrameTimer -= dtMs;
        if (rt.walkFrameTimer <= 0) {
          rt.walkFrame = 1 - rt.walkFrame;
          rt.walkFrameTimer = 550; // slow creep animation
        }
      }
      // Close enough — prey notices and flees.
      if (dist < 18) {
        if (!targetRt.exitMode && !targetRt.lunge && !targetRt.customMovement) {
          const awayAngle = Math.atan2(targetRt.wy - rt.wy, targetRt.wx - rt.wx);
          targetRt.dir = awayAngle;
          targetRt.facing = Math.cos(awayAngle) >= 0 ? 1 : -1;
          targetRt.behavior = 'bounce';
          targetRt.behaviorTimer = 1200 + Math.random() * 800;
          targetRt.customMovement = false;
        }
        // Fox gives up, trots away.
        rt.foxStalkTargetId = null;
        rt.customMovement = false;
        rt.foxStalkCooldown = 25000 + Math.random() * 20000;
        rt.dir = Math.atan2(rt.wy - targetRt.wy, rt.wx - targetRt.wx);
        rt.facing = Math.cos(rt.dir) >= 0 ? 1 : -1;
        rt.behavior = 'walk';
        rt.behaviorTimer = 2000 + Math.random() * 1500;
      }
      return;
    }
    rt.foxStalkCooldown -= dtMs;
    if (rt.foxStalkCooldown <= 0 && (rt.behavior === 'idle' || rt.behavior === 'walk')) {
      let bestId = null;
      let bestDist = Infinity;
      for (const c2 of creatures) {
        if (c2.type !== 'squirrel' && c2.type !== 'bunny') continue;
        const tRt = creatureRuntimes.get(c2.id);
        if (!tRt || tRt.exitMode || tRt.lunge) continue;
        const d = Math.hypot(tRt.wx - rt.wx, tRt.wy - rt.wy);
        if (d < 85 && d < bestDist) { bestDist = d; bestId = c2.id; }
      }
      if (bestId != null) {
        rt.foxStalkTargetId = bestId;
        rt.foxStalkTimer = 3500 + Math.random() * 2000;
        rt.customMovement = true;
      } else {
        rt.foxStalkCooldown = 7000 + Math.random() * 7000;
      }
    }
  }

  function tickButterflyBehavior(rt, dtMs, forest) {
    if (rt.butterflyLandTimer > 0) {
      // Resting on flower.
      rt.butterflyLandTimer -= dtMs;
      rt.customMovement = true;
      rt.behavior = 'idle';
      rt.wx = rt.butterflyLandWx;
      rt.wy = rt.butterflyLandWy;
      if (Math.random() < dtMs * 0.002) spawnPollenParticle(rt.wx, rt.wy - 5);
      if (rt.butterflyLandTimer <= 0) {
        rt.butterflyLandTimer = 0;
        rt.butterflyLandSeeking = false;
        rt.customMovement = false;
        rt.butterflyLandCooldown = 9000 + Math.random() * 12000;
        rt.behavior = 'walk';
        rt.dir = Math.random() * Math.PI * 2;
        rt.facing = Math.cos(rt.dir) >= 0 ? 1 : -1;
        rt.behaviorTimer = 1500 + Math.random() * 2000;
      }
      return;
    }
    if (rt.butterflyLandSeeking) {
      // Drifting toward a flower.
      rt.customMovement = true;
      rt.behavior = 'walk';
      const dx = rt.butterflyLandTargetWx - rt.wx;
      const dy = rt.butterflyLandTargetWy - rt.wy;
      const dist = Math.hypot(dx, dy);
      if (dist < 3) {
        rt.wx = rt.butterflyLandTargetWx;
        rt.wy = rt.butterflyLandTargetWy;
        rt.butterflyLandWx = rt.wx;
        rt.butterflyLandWy = rt.wy;
        rt.butterflyLandTimer = 2000 + Math.random() * 3000;
        rt.behavior = 'idle';
      } else {
        const spd = 6;
        rt.wx += (dx / dist) * spd * (dtMs / 1000);
        rt.wy += (dy / dist) * spd * (dtMs / 1000);
        rt.facing = dx >= 0 ? 1 : -1;
        rt.walkFrameTimer -= dtMs;
        if (rt.walkFrameTimer <= 0) { rt.walkFrame = 1 - rt.walkFrame; rt.walkFrameTimer = 260; }
      }
      return;
    }
    rt.butterflyLandCooldown -= dtMs;
    if (rt.butterflyLandCooldown <= 0 && (rt.behavior === 'idle' || rt.behavior === 'walk')) {
      const target = findNearbyFlower(forest, rt.wx, rt.wy, null, null);
      if (target) {
        rt.butterflyLandTargetWx = target.wx + (Math.random() - 0.5) * 4;
        rt.butterflyLandTargetWy = target.wy;
        rt.butterflyLandSeeking = true;
        rt.customMovement = true;
      } else {
        rt.butterflyLandCooldown = 4000 + Math.random() * 6000;
      }
    }
  }

  function tickBumblebeeBehavior(rt, dtMs, forest) {
    if (rt.bumblebeePollinateTarget) {
      const target = rt.bumblebeePollinateTarget;
      if (rt.bumblebeePollinateHoverTimer > 0) {
        // Hovering over flower — buzz and emit pollen.
        rt.bumblebeePollinateHoverTimer -= dtMs;
        rt.customMovement = true;
        rt.behavior = 'idle';
        rt.wx = target.wx;
        rt.wy = target.wy;
        if (Math.random() < dtMs * 0.004) spawnPollenParticle(rt.wx, rt.wy - 4);
        if (rt.bumblebeePollinateHoverTimer <= 0) {
          spawnShimmerEffect(target.wx, target.wy + 5);
          if (rt.bumblebeePollinateChain > 0) {
            rt.bumblebeePollinateChain--;
            const next = findNearbyFlower(forest, rt.wx, rt.wy, target.wx, target.wy + 5);
            if (next) {
              rt.bumblebeePollinateTarget = next;
              rt.bumblebeePollinateHoverTimer = 0;
            } else {
              rt.bumblebeePollinateTarget = null;
              rt.customMovement = false;
              rt.bumblebeePollinateCooldown = 7000 + Math.random() * 10000;
            }
          } else {
            rt.bumblebeePollinateTarget = null;
            rt.customMovement = false;
            rt.bumblebeePollinateCooldown = 7000 + Math.random() * 10000;
            rt.behavior = 'walk';
            rt.dir = Math.random() * Math.PI * 2;
            rt.facing = Math.cos(rt.dir) >= 0 ? 1 : -1;
            rt.behaviorTimer = 2000 + Math.random() * 2000;
          }
        }
        return;
      }
      // Flying directly toward target flower.
      rt.customMovement = true;
      rt.behavior = 'walk';
      const dx = target.wx - rt.wx;
      const dy = target.wy - rt.wy;
      const dist = Math.hypot(dx, dy);
      rt.facing = dx >= 0 ? 1 : -1;
      if (dist < 3) {
        rt.wx = target.wx;
        rt.wy = target.wy;
        rt.bumblebeePollinateHoverTimer = 700 + Math.random() * 600;
        rt.behavior = 'idle';
      } else {
        const spd = 18;
        rt.wx += (dx / dist) * spd * (dtMs / 1000);
        rt.wy += (dy / dist) * spd * (dtMs / 1000);
        rt.walkFrameTimer -= dtMs;
        if (rt.walkFrameTimer <= 0) { rt.walkFrame = 1 - rt.walkFrame; rt.walkFrameTimer = 100; }
      }
      return;
    }
    rt.bumblebeePollinateCooldown -= dtMs;
    if (rt.bumblebeePollinateCooldown <= 0 && (rt.behavior === 'idle' || rt.behavior === 'walk')) {
      const target = findNearbyFlower(forest, rt.wx, rt.wy, null, null);
      if (target) {
        rt.bumblebeePollinateTarget = target;
        rt.bumblebeePollinateHoverTimer = 0;
        rt.bumblebeePollinateChain = 1 + Math.floor(Math.random() * 3);
        rt.customMovement = true;
      } else {
        rt.bumblebeePollinateCooldown = 3000 + Math.random() * 4000;
      }
    }
  }

  function tickHedgehogBehavior(rt, dtMs, creatures) {
    if (rt.hedgehogCurled) {
      rt.hedgehogCurlTimer -= dtMs;
      rt.customMovement = true;
      rt.behavior = 'idle';
      rt.displayFrame = 2; // curled-up battle frame repurposed as curl pose
      if (rt.hedgehogCurlTimer <= 0) {
        rt.hedgehogCurled = false;
        rt.displayFrame = null;
        rt.customMovement = false;
        rt.hedgehogCurlCooldown = 8000 + Math.random() * 12000;
        rt.behavior = 'idle';
        rt.behaviorTimer = 600 + Math.random() * 800;
      }
      return;
    }
    rt.hedgehogCurlCooldown -= dtMs;
    if (rt.hedgehogCurlCooldown <= 0 && (rt.behavior === 'idle' || rt.behavior === 'walk')) {
      // Curl if any other creature is passing within ~22 world units.
      let triggered = false;
      for (const c2 of creatures) {
        if (c2.id === rt.id) continue;
        const rt2 = creatureRuntimes.get(c2.id);
        if (!rt2 || rt2.exitMode) continue;
        if (Math.hypot(rt2.wx - rt.wx, rt2.wy - rt.wy) < 22) { triggered = true; break; }
      }
      if (triggered) {
        rt.hedgehogCurled = true;
        rt.hedgehogCurlTimer = 1400 + Math.random() * 900;
        rt.displayFrame = 2;
        rt.customMovement = true;
        rt.behavior = 'idle';
        rt.behaviorTimer = 2500;
      } else {
        rt.hedgehogCurlCooldown = 2500 + Math.random() * 4000; // check again soon
      }
    }
  }

  function tickDeerBehavior(rt, dtMs, forest) {
    if (rt.deerGrazeTimer > 0) {
      // Grazing in place.
      rt.deerGrazeTimer -= dtMs;
      rt.customMovement = true;
      rt.behavior = 'idle';
      rt.wx = rt.deerGrazeTargetWx;
      rt.wy = rt.deerGrazeTargetWy;
      rt.deerHeadRaiseTimer -= dtMs;
      if (rt.deerHeadRaiseTimer <= 0) {
        rt.deerGrazeHeadDown = !rt.deerGrazeHeadDown;
        rt.deerHeadRaiseTimer = rt.deerGrazeHeadDown
          ? 1500 + Math.random() * 2000   // head down: grazing
          : 700 + Math.random() * 900;    // head up: surveying
      }
      if (rt.deerGrazeTimer <= 0) {
        rt.deerGrazeTimer = 0;
        rt.deerGrazeHeadDown = false;
        rt.customMovement = false;
        rt.deerGrazeCooldown = 10000 + Math.random() * 18000;
        rt.behavior = 'idle';
        rt.behaviorTimer = 800 + Math.random() * 1000;
      }
      return;
    }
    if (rt.deerGrazeWalking) {
      // Walking slowly to the grazing spot.
      rt.customMovement = true;
      rt.behavior = 'walk';
      const dx = rt.deerGrazeTargetWx - rt.wx;
      const dy = rt.deerGrazeTargetWy - rt.wy;
      const dist = Math.hypot(dx, dy);
      rt.facing = dx >= 0 ? 1 : -1;
      if (dist < 3) {
        rt.wx = rt.deerGrazeTargetWx;
        rt.wy = rt.deerGrazeTargetWy;
        rt.deerGrazeWalking = false;
        rt.deerGrazeTimer = 4000 + Math.random() * 5000;
        rt.deerGrazeHeadDown = true;
        rt.deerHeadRaiseTimer = 1500 + Math.random() * 2000;
        rt.behavior = 'idle';
      } else {
        const spd = 8;
        rt.wx += (dx / dist) * spd * (dtMs / 1000);
        rt.wy += (dy / dist) * spd * (dtMs / 1000);
        rt.walkFrameTimer -= dtMs;
        if (rt.walkFrameTimer <= 0) { rt.walkFrame = 1 - rt.walkFrame; rt.walkFrameTimer = 320; }
      }
      return;
    }
    rt.deerGrazeCooldown -= dtMs;
    if (rt.deerGrazeCooldown <= 0 && (rt.behavior === 'idle' || rt.behavior === 'walk')) {
      // Find a grass entity nearby, or just a random ground spot.
      let target = null;
      for (const e of forest.entities) {
        if (e.type !== 'grass') continue;
        const p = forest.plots[e.plot];
        const d = Math.hypot(p.x - rt.wx, p.y - rt.wy);
        if (d < 80 && d > 6) { target = p; break; }
      }
      if (!target) {
        target = {
          x: rt.wx + (Math.random() - 0.5) * 50,
          y: rt.wy + (Math.random() - 0.5) * 30,
        };
      }
      rt.deerGrazeTargetWx = target.x;
      rt.deerGrazeTargetWy = target.y;
      rt.deerGrazeWalking = true;
      rt.customMovement = true;
      rt.behavior = 'walk';
    }
  }

  // Owl: at night, face toward the nearest ground creature.
  function tickOwlNightBehavior(rt, dtMs, creatures, isNight) {
    if (!isNight) return;
    if (rt.owlMode !== 'perched' && rt.owlMode !== 'ground') return;
    // customMovement isn't set here — we only change facing.
    let nearestDist = Infinity;
    let nearestRt = null;
    for (const c2 of creatures) {
      if (c2.type === 'owl') continue;
      if (ALWAYS_FLYING_CREATURES.has(c2.type)) continue;
      const rt2 = creatureRuntimes.get(c2.id);
      if (!rt2 || rt2.exitMode) continue;
      const d = Math.hypot(rt2.wx - rt.wx, rt2.wy - rt.wy);
      if (d < nearestDist) { nearestDist = d; nearestRt = rt2; }
    }
    if (nearestRt && nearestDist < 130) {
      rt.facing = nearestRt.wx >= rt.wx ? 1 : -1;
    }
  }

  function tickFrogBehavior(rt, dtMs) {
    if (rt.frogTongueTimer > 0) {
      rt.frogTongueTimer -= dtMs;
      if (rt.frogTongueTimer <= 0) {
        rt.frogTongueTimer = 0;
        rt.frogTongueCooldown = 3500 + Math.random() * 7000;
      }
      return;
    }
    rt.frogTongueCooldown -= dtMs;
    if (rt.frogTongueCooldown <= 0
      && (rt.behavior === 'idle' || rt.behavior === 'walk' || rt.behavior === 'bounce')) {
      // Aim tongue somewhat upward and ahead.
      const spread = (Math.random() - 0.5) * Math.PI * 0.5;
      const dist = 11 + Math.random() * 9;
      rt.frogTongueToWx = rt.wx + Math.cos(spread) * dist * rt.facing;
      rt.frogTongueToWy = rt.wy - 3 - Math.abs(Math.sin(spread)) * dist * 0.6;
      rt.frogTongueLife = 280 + Math.random() * 100;
      rt.frogTongueTimer = rt.frogTongueLife;
    }
  }

  // --- Particle tickers -------------------------------------------------------

  function tickAcornParticles(dtMs) {
    for (const [id, p] of acornParticles) {
      p.age += dtMs;
      if (p.age >= p.life) { acornParticles.delete(id); continue; }
      // Trigger the tree sparkle a beat after burying.
      if (!p.sparkled && p.age > 400 && p.sparkleWx != null) {
        p.sparkled = true;
        p.sparkleAge = 0;
      }
      if (p.sparkled && p.sparkleAge < 900) p.sparkleAge += dtMs;
    }
  }

  function tickPollenParticles(dtMs) {
    const dt = dtMs / 1000;
    for (const [id, p] of pollenParticles) {
      p.age += dtMs;
      p.wx += p.vx * dt;
      p.wy += p.vy * dt;
      p.vx += Math.sin(p.age / 280 + p.wx) * 0.06;
      if (p.age >= p.life) pollenParticles.delete(id);
    }
  }

  function tickShimmerEffects(dtMs) {
    for (const [id, s] of shimmerEffects) {
      s.age += dtMs;
      if (s.age >= s.life) shimmerEffects.delete(id);
    }
  }

  // --- Master dispatcher (called once per render frame) ----------------------

  function tickSpecialBehaviors(dtMs, forest, creatures, isNight) {
    for (const c of creatures) {
      const rt = creatureRuntimes.get(c.id);
      if (!rt || rt.exitMode || rt.lunge) continue;
      if (c.type === 'squirrel')   tickSquirrelBehavior(rt, dtMs, forest);
      else if (c.type === 'bunny') tickBunnyBehavior(rt, dtMs, forest);
      else if (c.type === 'fox')   tickFoxBehavior(rt, dtMs, creatures);
      else if (c.type === 'butterfly') tickButterflyBehavior(rt, dtMs, forest);
      else if (c.type === 'bumblebee') tickBumblebeeBehavior(rt, dtMs, forest);
      else if (c.type === 'hedgehog')  tickHedgehogBehavior(rt, dtMs, creatures);
      else if (c.type === 'deer')      tickDeerBehavior(rt, dtMs, forest);
      else if (c.type === 'owl')       tickOwlNightBehavior(rt, dtMs, creatures, isNight);
      else if (c.type === 'frog')      tickFrogBehavior(rt, dtMs);
    }
  }

  // ============================================================
  // END AMBIENT ANIMAL BEHAVIORS
  // ============================================================

  function spawnSongNote(rt) {
    const id = nextNoteId++;
    const r1 = hashInt(id * 13 + rt.id * 7);
    const r2 = hashInt(id * 17 + rt.id * 11);
    noteParticles.set(id, {
      id,
      wx: rt.wx + (r1 * 2 - 1) * 6,
      wy: rt.wy - 5 + (r2 * 2 - 1) * 3,
      vx: (r1 * 2 - 1) * 2.2,
      vy: -3.2 - r2 * 1.4,
      age: 0,
      life: 2600 + r1 * 1200,
      kind: r1 > 0.5 ? 1 : 0,
      phase: r2 * Math.PI * 2,
    });
  }

  function tickSongNotes(dtMs) {
    const dt = dtMs / 1000;
    for (const [id, note] of noteParticles) {
      note.age += dtMs;
      note.wx += note.vx * dt;
      note.wy += note.vy * dt;
      note.vx += Math.sin(note.age / 600 + note.phase) * 0.08;
      if (note.age >= note.life) noteParticles.delete(id);
    }
  }

  function tickBattleTextEffects(dtMs) {
    for (const [id, effect] of battleTextEffects) {
      effect.age += dtMs;
      if (effect.age >= effect.life) battleTextEffects.delete(id);
    }
  }

  function tickBattleImpactEffects(dtMs) {
    for (const [id, effect] of battleImpactEffects) {
      effect.age += dtMs;
      if (effect.age >= effect.life) battleImpactEffects.delete(id);
    }
  }

  // Pop an on-target impact glyph at the unit's current spot. `key` selects the
  // art from IMPACT_FRAMES; unknown keys are simply ignored (no glyph).
  function spawnBattleImpact(unitId, key) {
    const rows = impactFramesFor(key);
    if (!rows) return;
    const rt = runtimeForBattleUnit(unitId);
    if (!rt) return;
    battleImpactEffects.set(nextBattleImpactId++, {
      key,
      wx: rt.wx,
      wy: rt.wy - 4, // roughly body-centre, a touch above the feet
      age: 0,
      life: 320,
    });
  }

  // Draw an impact glyph centred on a screen spot: a fast scale-up overshoot
  // with a quick fade, so the hit reads as a snappy pop. Screen coords are
  // passed in (projected at the call site), matching drawAbilityProjectile —
  // the world->screen `project` helper is local to render().
  function drawBattleImpact(effect, screenX, screenY, pixel) {
    const rows = impactFramesFor(effect.key);
    if (!rows) return;
    const frame = rows[0];
    const t = Math.max(0, Math.min(1, effect.age / effect.life));
    // Scale: 0.5 -> ~1.25 in the first third, settle toward 1.1; fade out late.
    const scale = t < 0.35 ? 0.5 + (1.25 - 0.5) * (t / 0.35) : 1.25 - 0.15 * ((t - 0.35) / 0.65);
    const alpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
    const u = Math.max(1, pixel * scale);
    const w = frame[0].length;
    const h = frame.length;
    const ox = Math.round(screenX - (w * u) / 2);
    const oy = Math.round(screenY - (h * u) / 2);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    for (let ry = 0; ry < h; ry++) {
      for (let rx = 0; rx < w; rx++) {
        const ch = frame[ry][rx];
        if (ch === '.') continue;
        ctx.fillStyle = PALETTE[ch] || '#f0f';
        ctx.fillRect(ox + rx * u, oy + ry * u, Math.ceil(u), Math.ceil(u));
      }
    }
    ctx.restore();
  }

  // Advance ranged-ability projectiles: arc from the launch point toward the
  // target's *current* position; on arrival fire onImpact (the damage) and
  // resolve the controller's await. Then drop the finished ones.
  function tickBattleProjectiles(dtMs) {
    if (battleProjectiles.length === 0) return;
    for (const p of battleProjectiles) {
      if (p.done) continue;
      p.elapsed += dtMs;
      const t = Math.min(1, p.elapsed / p.duration);
      const dRt = runtimeForBattleUnit(p.targetId);
      const tx = dRt ? dRt.wx : p.targetWx;
      const ty = dRt ? dRt.wy - 6 : p.targetWy;
      p.targetWx = tx;
      p.targetWy = ty;
      p.wx = p.startWx + (tx - p.startWx) * t;
      p.wy = p.startWy + (ty - p.startWy) * t - Math.sin(t * Math.PI) * 8; // gentle arc
      if (t >= 1) {
        p.done = true;
        p.onImpact?.();
        p.resolve?.();
      }
    }
    battleProjectiles = battleProjectiles.filter((p) => !p.done);
  }

  function runtimeForBattleUnit(id) {
    if (!battleRuntime) return creatureRuntimes.get(id);
    return battleRuntime.allyIds.has(id)
      ? creatureRuntimes.get(id)
      : battleRuntime.enemies.get(id);
  }

  function spawnBattleText(unitId, text, kind) {
    const rt = runtimeForBattleUnit(unitId);
    if (!rt) return;
    const isImpact = kind === 'damage' || kind === 'heal';
    battleTextEffects.set(nextBattleTextId++, {
      unitId,
      text,
      kind,
      wx: rt.wx,
      wy: rt.wy,
      follow: !isImpact,
      age: 0,
      life: isImpact ? 900 : 1500,
    });
  }

  function drawMusicNote(x, y, pixel, alpha, kind) {
    const u = Math.max(1, pixel);
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.translate(x, y);
    ctx.fillStyle = '#5b4a8c';
    ctx.fillRect(0, -5 * u, u, 5 * u);
    ctx.fillRect(-u, -u, 3 * u, 2 * u);
    if (kind === 1) {
      ctx.fillRect(3 * u, -5 * u, u, 5 * u);
      ctx.fillRect(2 * u, -u, 3 * u, 2 * u);
      ctx.fillRect(u, -5 * u, 3 * u, u);
    } else {
      ctx.fillRect(u, -5 * u, 3 * u, u);
    }
    ctx.restore();
  }

  // Semantic aura color palette (driven by battle-controller; not random).
  // blue=attack, yellow=counter, red=negative status, green=positive status, purple=passive.
  // Kept here for reference; the actual colors are set by battle-controller.js.

  // Float colors by kind/tone. 'damage'/'heal' are the impact numbers; the
  // word-floats use announcement tones: buff green, debuff red, status purple,
  // passive gold, neutral ('action') white.
  const BATTLE_TEXT_COLORS = {
    damage: '#ffd36a',
    heal: '#86efac',
    buff: '#7ef0a0',
    debuff: '#ff8a80',
    status: '#c9b8f0',
    passive: '#ffb84d',
    action: '#e8fff0',
  };

  function drawBattleText(text, x, y, pixel, alpha, kind) {
    const isImpact = kind === 'damage' || kind === 'heal';
    const fontSize = Math.max(10, Math.round(pixel * (isImpact ? 4.2 : 3.2)));
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    ctx.font = `900 ${fontSize}px ui-monospace, "Cascadia Code", Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = Math.max(2, Math.round(pixel * 0.65));
    ctx.strokeStyle = 'rgba(8, 18, 10, 0.9)';
    ctx.fillStyle = BATTLE_TEXT_COLORS[kind] ?? BATTLE_TEXT_COLORS.action;
    ctx.strokeText(text, x, y);
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  // Charge-up aura: drawn behind a battle unit's sprite when setAura(id,true).
  // `cx` is the sprite's horizontal center; `topY` is the top of the sprite.
  function drawBattleAura(unitId, cx, topY, spriteH, pixel, t) {
    if (!battleRuntime) return;
    const u = battleRuntime.units.get(unitId);
    if (!u?.aura) return;
    const color = u.auraColor ?? '#ffffff';
    const pulse = 0.5 + 0.5 * Math.sin(t / 140);
    const cy = topY + spriteH * 0.55; // vertical center of sprite
    ctx.save();
    ctx.fillStyle = color;

    // Soft glow behind the sprite.
    ctx.globalAlpha = 0.12 + 0.08 * pulse;
    const gw = spriteH * 0.95;
    ctx.fillRect(cx - gw / 2, topY - pixel * 2, gw, spriteH + pixel * 3);

    // Orbiting energy sparks (7 blocks in a flattened oval).
    const numSparks = 7;
    const angOffset = t / 200;
    const rx = spriteH * 0.58;
    const ry = spriteH * 0.32;
    ctx.globalAlpha = 0.65 + 0.3 * pulse;
    for (let i = 0; i < numSparks; i++) {
      const angle = (i / numSparks) * Math.PI * 2 + angOffset;
      const px = cx + Math.cos(angle) * rx;
      const py = cy + Math.sin(angle) * ry;
      const sz = Math.max(1, Math.round(pixel * (0.8 + 0.5 * Math.sin(angle + angOffset * 1.7))));
      ctx.fillRect(px - sz * 0.5, py - sz * 0.5, sz, sz);
    }

    // Upward energy streaks above the sprite top.
    const numStreaks = 4;
    ctx.globalAlpha = 0.5 + 0.35 * pulse;
    for (let i = 0; i < numStreaks; i++) {
      const xOff = (i - (numStreaks - 1) / 2) * pixel * 2.8;
      const sh = Math.max(pixel, Math.round(pixel * (1.5 + Math.sin(t / 120 + i * 1.8) * 1.2)));
      const sy = topY - sh - pixel * (0.5 + Math.sin(t / 160 + i * 2.3) * 0.5);
      ctx.fillRect(cx + xOff - Math.max(1, Math.round(pixel * 0.5)), sy, Math.max(1, Math.round(pixel)), sh);
    }
    ctx.restore();
  }

  // Draw a ranged ability's projectile. If the skill supplied a projectileKey
  // with authored frames (abilityFrames.js) those win; otherwise we draw the
  // default placeholder acorn (a little brown nut with a cap), in pixel blocks.
  function drawAbilityProjectile(x, y, pixel, key, facing = 1) {
    const frames = projectileFramesFor(key);
    if (frames) {
      // Custom projectile art: render frame 0 as a centered pixel grid. Art is
      // authored facing RIGHT (like creature sprites); mirror it when the shot
      // travels left (facing === -1) so directional art points the right way.
      const rows = frames[0];
      const w = rows[0].length;
      const h = rows.length;
      const ox = -Math.round((w * pixel) / 2);
      const oy = -Math.round((h * pixel) / 2);
      ctx.save();
      ctx.translate(Math.round(x), Math.round(y));
      ctx.scale(facing, 1);
      for (let ry = 0; ry < h; ry++) {
        for (let rx = 0; rx < w; rx++) {
          const ch = rows[ry][rx];
          if (ch === '.') continue;
          ctx.fillStyle = PALETTE[ch] || '#f0f';
          ctx.fillRect(ox + rx * pixel, oy + ry * pixel, pixel, pixel);
        }
      }
      ctx.restore();
      return;
    }
    // Default placeholder acorn — a 4x4-ish pixel nut.
    const u = Math.max(1, Math.round(pixel * 0.9));
    const cx = Math.round(x);
    const cy = Math.round(y);
    ctx.fillStyle = '#7a4a22'; // nut body
    ctx.fillRect(cx - u, cy - u, u * 2, u * 2);
    ctx.fillRect(cx - u + u * 0.5, cy + u, u, u); // pointed tip
    ctx.fillStyle = '#4f3016'; // cap
    ctx.fillRect(cx - u - 1, cy - u * 2, u * 2 + 2, u);
    ctx.fillStyle = '#27506f'; // tiny stem
    ctx.fillRect(cx - 1, cy - u * 2 - u, 2, u);
  }

  // PLACEHOLDER status-effect icon. This is a temporary template, NOT final art:
  // a colored square (by effect kind) with the effect's initial and a stack
  // count in the corner. TODO(art): replace with authored pixel-art icons keyed
  // by effect id (see abilityFrames.js for the same frames pattern), e.g. a
  // STATUS_ICON_FRAMES registry; until then this draws the placeholder.
  function drawStatusIcon(x, y, size, effect) {
    const kindColor = effect.kind === 'buff' ? '#2f9e5b'
      : effect.kind === 'debuff' ? '#b0432f'
      : '#7a52b8'; // status
    ctx.fillStyle = '#0e1014';
    ctx.fillRect(x - 1, y - 1, size + 2, size + 2); // outline
    ctx.fillStyle = kindColor;
    ctx.fillRect(x, y, size, size);
    // Initial letter.
    ctx.fillStyle = '#f4f7ff';
    ctx.font = `900 ${Math.max(7, Math.round(size * 0.72))}px ui-monospace, Consolas, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(effect.name ?? effect.id ?? '?')[0].toUpperCase(), x + size / 2, y + size / 2 + 0.5);
    // Stack count, bottom-right corner.
    if ((effect.stacks ?? 1) > 1) {
      const badge = Math.max(5, Math.round(size * 0.55));
      const bx = x + size - badge;
      const by = y + size - badge;
      ctx.fillStyle = '#11131a';
      ctx.fillRect(bx - 1, by - 1, badge + 2, badge + 2);
      ctx.fillStyle = '#ffd36a';
      ctx.font = `900 ${Math.max(6, Math.round(badge * 0.95))}px ui-monospace, Consolas, monospace`;
      ctx.fillText(String(effect.stacks), bx + badge / 2, by + badge / 2 + 0.5);
    }
  }

  function ensureAudioContext() {
    if (audioContext) return audioContext;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return null;
    audioContext = new AudioCtor();
    return audioContext;
  }

  function playTone(audio, frequency, startAt, duration, gainValue) {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(frequency, startAt);
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(gainValue, startAt + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
    oscillator.connect(gain);
    gain.connect(audio.destination);
    oscillator.start(startAt);
    oscillator.stop(startAt + duration + 0.04);
  }

  function playSongbirdInterval() {
    const audio = ensureAudioContext();
    if (!audio) return;
    if (audio.state === 'suspended') audio.resume();
    const interval = SONGBIRD_INTERVALS[Math.floor(Math.random() * SONGBIRD_INTERVALS.length)];
    const root = SONGBIRD_ROOT_HZ;
    const upper = root * Math.pow(2, interval / 12);
    const startAt = audio.currentTime + 0.01;
    playTone(audio, root, startAt, 0.48, 0.055);
    playTone(audio, upper, startAt + 0.12, 0.56, 0.045);
  }

  function handleClick(canvasX, canvasY) {
    const boxes = Array.from(creatureHitboxes.values()).reverse();
    for (const box of boxes) {
      const inside = canvasX >= box.x && canvasX <= box.x + box.w
        && canvasY >= box.y && canvasY <= box.y + box.h;
      if (!inside) continue;
      // Songbird: also play the musical notes effect on click.
      if (box.type === 'songbird') {
        const rt = creatureRuntimes.get(box.id);
        if (rt) { spawnSongNote(rt); spawnSongNote(rt); spawnSongNote(rt); }
        playSongbirdInterval();
      }
      // Return creature info so the caller can open a stats popup.
      return { id: box.id, type: box.type, box };
    }
    return null;
  }

  // Returns the status-effect object under (canvasX, canvasY), or null.
  // Used by the canvas mousemove handler to drive the tooltip.
  function getStatusIconAt(canvasX, canvasY) {
    for (const slot of statusIconHitboxes) {
      if (canvasX >= slot.x && canvasX <= slot.x + slot.w
          && canvasY >= slot.y && canvasY <= slot.y + slot.h) {
        return slot.effect;
      }
    }
    return null;
  }
  // -------------------------------------------------------------------------

  function getSprite(type, stage, pixel) {
    // Clamp to the authored frame index so an override keyed at that frame
    // matches what spriteFor would draw (stages clamp to the last sprite).
    const count = spriteFrameCount(type);
    const frame = count > 0 ? Math.min(stage, count - 1) : stage;

    const key = `${type}:${frame}:${pixel}`;
    let c = spriteCache.get(key);
    if (c) return c;

    // Resolve the frame to a pixel-grid (hex / null cells): the editor override
    // when enabled, else the default sprite converted from its char-grid.
    const pixels = resolveFramePixels(type, frame, customSprites, spriteFor(type, frame), PALETTE);
    if (!pixels) return null;
    const h = pixels.length;
    const w = pixels[0].length;

    c = document.createElement('canvas');
    c.width = w * pixel;
    c.height = h * pixel;
    const cx = c.getContext('2d');
    cx.imageSmoothingEnabled = false;
    for (let ry = 0; ry < h; ry++) {
      const row = pixels[ry];
      for (let rx = 0; rx < w; rx++) {
        const color = row[rx];
        if (!color) continue;
        cx.fillStyle = color;
        cx.fillRect(rx * pixel, ry * pixel, pixel, pixel);
      }
    }
    spriteCache.set(key, c);
    return c;
  }

  function drawGround(W, H, groundTopY, atmosphere) {
    const top = mixColor(mixColor('#79c268', '#355f4d', atmosphere.night), '#8bc064', atmosphere.twilight * 0.25);
    const bottom = mixColor(mixColor('#5fa94f', '#284f3f', atmosphere.night), '#6da84e', atmosphere.twilight * 0.2);
    const g = ctx.createLinearGradient(0, groundTopY, 0, H);
    g.addColorStop(0, top); // lighter near the horizon
    g.addColorStop(1, bottom); // richer in the foreground
    ctx.fillStyle = g;
    ctx.fillRect(0, groundTopY, W, H - groundTopY);
    // Soft horizon haze where ground meets sky.
    const haze = ctx.createLinearGradient(0, groundTopY, 0, groundTopY + 26);
    haze.addColorStop(0, `rgba(223,241,230,${lerp(0.7, 0.2, atmosphere.night)})`);
    haze.addColorStop(1, 'rgba(223,241,230,0)');
    ctx.fillStyle = haze;
    ctx.fillRect(0, groundTopY, W, 26);
  }

  // Scattered static grass dabs for ground texture, deterministic from the
  // forest seed so they don't shimmer between frames. They live in world
  // space, so they zoom along with the camera.
  function drawGroundDetail(forest, project, scale, groundTopY) {
    let a = (forest.seed ^ 0x9e3779b9) >>> 0;
    const rand = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    ctx.fillStyle = 'rgba(58,128,62,0.35)';
    const halfW = WORLD_WIDTH / 2 + 24;
    const halfH = WORLD_HEIGHT / 2 + 20;
    // Scale the dab count with the ring width so per-area ground density matches
    // the old single-screen field (off-screen dabs are culled by project anyway).
    for (let i = 0; i < 70 * RING_SCREENS; i++) {
      const wx = (rand() * 2 - 1) * halfW;
      const wy = (rand() * 2 - 1) * halfH;
      const p = project(wx, wy);
      if (p.y < groundTopY + 48) continue;
      const px = Math.max(1, Math.round(2 * scale));
      drawGroundDab(p.x, p.y, px, rand() < 0.45);
    }
  }

  function drawGroundDab(x, y, pixel, stacked) {
    const px = Math.round(x / pixel) * pixel;
    const py = Math.round(y / pixel) * pixel;
    ctx.fillRect(px, py, pixel, pixel);
    if (stacked) ctx.fillRect(px, py - pixel, pixel, pixel);
  }

  function drawPixelShadow(x, y, width, height, alpha) {
    const h = Math.max(1, Math.round(height));
    const w = Math.max(2, Math.round(width));
    const step = Math.max(1, Math.round(h / 3));
    const strips = [
      { dy: -step, scale: 0.55 },
      { dy: 0, scale: 1 },
      { dy: step, scale: 0.72 },
    ];
    ctx.fillStyle = `rgba(40,70,40,${alpha})`;
    for (const strip of strips) {
      const sw = Math.max(2, Math.round(w * strip.scale));
      ctx.fillRect(
        Math.round(x - sw / 2),
        Math.round(y + strip.dy),
        sw,
        step,
      );
    }
  }

  function render(state, now = 0) {
    const W = canvas.width;
    const H = canvas.height;
    const forest = state.forest;
    const creatures = state.creatures ?? [];

    // Delta time for creature animation (capped to avoid jumps after tab suspend).
    const dtMs = lastNow > 0 ? Math.min(now - lastNow, 100) : 16;
    lastNow = now;

    // Compute sky state FIRST so tickSpecialBehaviors can read atmosphere.night.
    const skyFrame = sky.update(now);
    const { atmosphere, skyPhase } = skyFrame;
    const isNight = atmosphere.night > 0.5;

    // Sync and tick creature runtimes.
    syncCreatureRuntimes(creatures);
    for (const c of creatures) {
      const rt = creatureRuntimes.get(c.id);
      if (rt) tickCreature(rt, dtMs, forest);
    }
    // Tick enemy runtimes (battle mode only).
    if (battleRuntime) {
      for (const rt of battleRuntime.enemies.values()) {
        tickCreature(rt, dtMs, forest);
      }
    }
    // Ambient animal behaviors (squirrel, bunny, fox, etc.)
    tickSpecialBehaviors(dtMs, forest, creatures, isNight);
    tickAcornParticles(dtMs);
    tickPollenParticles(dtMs);
    tickShimmerEffects(dtMs);

    for (const rt of creatureRuntimes.values()) {
      if (rt.type !== 'songbird') continue;
      if (rt.exitMode === 'exiting' || rt.exitMode === 'offstage') continue;
      rt.noteTimer -= dtMs;
      if (rt.noteTimer <= 0) {
        spawnSongNote(rt);
        rt.noteTimer = 1500 + hashInt(nextNoteId * 19 + rt.id) * 2200;
      }
    }
    tickSongNotes(dtMs);
    tickBattleTextEffects(dtMs);
    tickBattleImpactEffects(dtMs);
    tickBattleProjectiles(dtMs);

    // Reset all per-forest runtime state when a new forest starts.
    if (forest.seed !== lastForestSeed) {
      strippedBerryIds.clear();
      poofParticles.clear();
      noteParticles.clear();
      battleTextEffects.clear();
      // A fresh forest faces forward again.
      worldHeading = 0;
      applyHeadingToSky();
      battleImpactEffects.clear();
      for (const p of battleProjectiles) p.resolve?.();
      battleProjectiles = [];
      creatureHitboxes.clear();
      // Clear ambient behavior particles.
      acornParticles.clear();
      pollenParticles.clear();
      shimmerEffects.clear();
      // Reset per-creature special-behavior state so stale targets/phases don't
      // linger across forest resets.
      for (const rt of creatureRuntimes.values()) {
        rt.customMovement = false;
        rt.displayFrame = null;
        rt.squirrelDigging = false;
        rt.bunnyBinkyTimer = 0;
        rt.bunkyFlipped = false;
        rt.foxStalkTargetId = null;
        rt.butterflyLandTimer = 0;
        rt.butterflyLandSeeking = false;
        rt.bumblebeePollinateTarget = null;
        rt.hedgehogCurled = false;
        rt.deerGrazeTimer = 0;
        rt.deerGrazeWalking = false;
        rt.deerGrazeHeadDown = false;
        rt.frogTongueTimer = 0;
        // Any owl that was airborne must land — it will seek a new old-growth tree
        // in the fresh forest once it touches down.
        if (rt.type === 'owl' && rt.owlMode !== null && rt.owlMode !== 'ground') {
          rt.owlMode = 'descending';
        }
      }
      lastForestSeed = forest.seed;
    }

    // Sync dandelion poof particles — created when a dandelion first hits stage 4.
    for (const e of forest.entities) {
      if (e.type !== 'dandelion' || e.stage !== 4) continue;
      if (poofParticles.has(e.id)) continue;
      const plot = forest.plots[e.plot];
      const r1 = hashInt(e.id * 11 + 3);
      const r2 = hashInt(e.id * 11 + 7);
      poofParticles.set(e.id, {
        wx: plot.x,
        wy: plot.y - 4, // start just above the stem tip
        dir: r1 * Math.PI * 2,
        bouncePhase: r2 * Math.PI * 2,
      });
    }
    // Remove particles whose entity has been pruned (defensive).
    const dandelionStage4Ids = new Set(
      forest.entities.filter((e) => e.type === 'dandelion' && e.stage === 4).map((e) => e.id),
    );
    for (const id of poofParticles.keys()) {
      if (!dandelionStage4Ids.has(id)) poofParticles.delete(id);
    }

    // Tick poof particles — lazy spiral drift with a slight upward bias.
    const POOF_SPEED = 2.5;
    for (const p of poofParticles.values()) {
      const dt = dtMs / 1000;
      p.dir += 0.35 * dt; // slow clockwise spiral
      const nx = p.wx + Math.cos(p.dir) * POOF_SPEED * dt;
      const ny = p.wy + Math.sin(p.dir) * POOF_SPEED * 0.4 * dt - 1.5 * dt;
      const bx = WORLD_WIDTH / 2 - 6;
      const by = WORLD_HEIGHT / 2 - 6;
      if (Math.abs(nx) <= bx) p.wx = nx; else p.dir = Math.PI - p.dir;
      if (Math.abs(ny) <= by) p.wy = ny; else p.dir = -p.dir;
    }

    // Cardinal–berry interaction: a grounded cardinal close to a berry bush
    // strips its berries for the rest of this growth cycle.
    for (const c of creatures) {
      if (c.type !== 'cardinal') continue;
      const rt = creatureRuntimes.get(c.id);
      if (!rt || rt.flightMode) continue;
      for (const e of forest.entities) {
        if (e.type !== 'berry' || strippedBerryIds.has(e.id)) continue;
        const plot = forest.plots[e.plot];
        const dx = rt.wx - plot.x;
        const dy = rt.wy - plot.y;
        if (dx * dx + dy * dy < 64) { // within ~8 world units
          strippedBerryIds.add(e.id);
          rt.behavior = 'idle';
          rt.behaviorTimer = 1800 + Math.random() * 1200;
        }
      }
    }

    // (skyFrame / atmosphere / skyPhase already computed above before creature ticks)

    // --- Camera: zoom out as the field fills. ---
    // Stargaze uses a second fitted camera: it keeps the sky/ground boundary
    // low for the big-sky view, but scales the forest down so the playable field
    // and roaming/battle area remain visible.
    const camera = forestCameraForViewport(W, H, occupancy(forest), skyFrame.skyPan);
    const { scale } = camera;
    lastForestScale = scale;
    // World X relative to the current heading, wrapped to the shortest way around
    // the ring so the seam is seamless: an entity passing the far side reappears
    // on the other edge (off-screen, so the jump is invisible).
    const wrapDelta = (wx) => {
      let d = wx - worldHeading;
      d = ((d + HALF_WORLD) % WORLD_WIDTH + WORLD_WIDTH) % WORLD_WIDTH - HALF_WORLD;
      return d;
    };
    const project = (wx, wy) => ({
      x: W / 2 + wrapDelta(wx) * scale,
      y: camera.worldCenterY + wy * scale * DEPTH,
    });
    // Off-screen cull margin (px) — generous so wide canopies/shadows near the
    // edges aren't clipped early.
    const CULL_MARGIN = 220;

    const groundTopY = camera.groundTopY;
    lastGroundTopY = groundTopY;

    // --- Backdrop. ---
    sky.drawBackdrop(W, groundTopY, now, atmosphere, skyPhase);
    drawGround(W, H, Math.max(0, groundTopY), atmosphere);
    drawGroundDetail(forest, project, scale, Math.max(0, groundTopY));

    // --- Build a unified painter-sorted draw list (entities + creatures). ---
    const pixel = Math.max(1, Math.round(CELL * scale));
    const swayByType = { tree: 0.012, shrub: 0.02, grass: 0.03, flower: 0.038, tulip: 0.032, sunflower: 0.022, blossom: 0.014, pine: 0.01, birch: 0.013, maple: 0.012, oak: 0.011, apple: 0.014, willow: 0.025, rose: 0.036, lavender: 0.04, cleome: 0.033, berry: 0.02, fern: 0.028, lilac: 0.026, delphinium: 0.03, mushroom: 0.008, dandelion: 0.045 };

    // Tulip colour variant — stable per entity, derived from id so no state needed.
    const TULIP_VARIANTS = ['tulip-red', 'tulip-purple', 'tulip-golden'];
    const resolveType = (e) =>
      e.type === 'tulip' ? TULIP_VARIANTS[e.id % TULIP_VARIANTS.length] : e.type;

    const drawList = [];

    for (const e of forest.entities) {
      const plot = forest.plots[e.plot];
      drawList.push({ kind: 'entity', e, wx: plot.x, wy: plot.y });
    }

    for (const c of creatures) {
      const rt = creatureRuntimes.get(c.id);
      if (!rt || rt.exitMode === 'offstage') continue;
      drawList.push({ kind: 'creature', c, rt, wx: rt.wx, wy: rt.wy });
    }
    // Enemy units (battle mode).
    if (battleRuntime) {
      for (const [id, rt] of battleRuntime.enemies) {
        if (rt.exitMode === 'offstage') continue;
        drawList.push({ kind: 'creature', c: { id, type: rt.type }, rt, wx: rt.wx, wy: rt.wy });
      }
    }

    for (const [id, p] of poofParticles) {
      drawList.push({ kind: 'poof', id, wx: p.wx, wy: p.wy, p });
    }

    for (const [id, note] of noteParticles) {
      drawList.push({ kind: 'note', id, wx: note.wx, wy: note.wy, note });
    }

    // Ambient behavior particles.
    for (const [id, p] of acornParticles) {
      drawList.push({ kind: 'acorn', id, wx: p.wx, wy: p.wy, p });
      if (p.sparkled && p.sparkleAge < 900 && p.sparkleWx != null) {
        drawList.push({ kind: 'tree-sparkle', id: id + 0.5, wx: p.sparkleWx, wy: p.sparkleWy, p });
      }
    }
    for (const [id, pollen] of pollenParticles) {
      drawList.push({ kind: 'pollen', id, wx: pollen.wx, wy: pollen.wy, pollen });
    }
    for (const [id, s] of shimmerEffects) {
      drawList.push({ kind: 'shimmer', id, wx: s.wx, wy: s.wy, s });
    }

    drawList.sort((a, b) => a.wy - b.wy || a.wx - b.wx);
    creatureHitboxes.clear();
    statusIconHitboxes = [];

    for (const item of drawList) {
      // Skip anything panned off the visible slice (the ring is ~4 screens wide,
      // so most items are off-screen on any given frame).
      const itemScreenX = W / 2 + wrapDelta(item.wx) * scale;
      if (itemScreenX < -CULL_MARGIN || itemScreenX > W + CULL_MARGIN) continue;
      if (item.kind === 'entity') {
        const { e, wx, wy } = item;
        const effectiveType = (e.type === 'berry' && strippedBerryIds.has(e.id))
          ? 'berry-bare' : resolveType(e);
        const img = getSprite(effectiveType, e.stage, pixel);
        if (!img) continue;
        const base = project(wx, wy);
        const sway = Math.sin(now / 1100 + e.id * 0.7) * (swayByType[e.type] || 0.015);

        ctx.save();
        drawPixelShadow(base.x, base.y, img.width * 0.68, Math.max(2, pixel * 1.4), 0.16);
        ctx.restore();

        ctx.save();
        ctx.translate(base.x, base.y);
        ctx.rotate(sway);
        ctx.drawImage(img, -img.width / 2, -img.height);
        ctx.restore();

      } else if (item.kind === 'creature') {
        const { c, rt, wx, wy } = item;
        const isCardinalFlying = c.type === 'cardinal' && rt.flightMode;
        const isAlwaysFlying = ALWAYS_FLYING_CREATURES.has(c.type);
        // Owl is considered "airborne" for all perch states except 'ground'.
        const isOwlAirborne = c.type === 'owl' && rt.owlMode !== null && rt.owlMode !== 'ground';

        // Perched owl uses walkFrame for the blink animation; ascending/descending keep
        // frame 0 (alert eyes); all other creatures use the existing walk-frame logic.
        // A mid-kick battle hop overrides everything with its strike-pose frames
        // (2 = wind-up, 3 = strike); only set on creatures that authored them.
        // displayFrame (set by special behaviors, e.g. hedgehog curl) wins over all.
        const frame = rt.displayFrame != null ? rt.displayFrame
          : rt.lungeKick != null ? 2 + rt.lungeKick
          : isCardinalFlying ? 1
          : isOwlAirborne ? rt.walkFrame
          : (rt.behavior === 'walk' ? rt.walkFrame : 0);
        const img = getSprite(c.type, frame, pixel);
        if (!img) continue;
        const base = project(wx, wy);

        // Flying creatures hover above ground with a sine bob.
        const isFlying = isAlwaysFlying || isCardinalFlying || isOwlAirborne;
        const floatFreq = c.type === 'bumblebee' ? 400 : c.type === 'cardinal' ? 500 : c.type === 'songbird' ? 460 : c.type === 'fairy' ? 520 : 700;

        // Owl in flight/perch: elevation offset (sprite rows → canvas px) plus a
        // gentle perch sway; replaces the standard floatY entirely for owls.
        const owlElevOffset = isOwlAirborne ? Math.round(rt.owlElevation * pixel) : 0;
        const owlPerchSway = (isOwlAirborne && rt.owlMode === 'perched')
          ? Math.sin(now / 1800 + rt.bouncePhase) * pixel * 0.35
          : 0;

        // Butterfly / bumblebee suppress their float when landed on a flower.
        const isLandedOnFlower = (c.type === 'butterfly' && rt.butterflyLandTimer > 0)
          || (c.type === 'bumblebee' && rt.bumblebeePollinateTarget != null && rt.bumblebeePollinateHoverTimer > 0);
        const floatY = isOwlAirborne
          ? owlElevOffset + owlPerchSway
          : isLandedOnFlower ? -pixel * 2    // just barely above the flower
          : isFlying
            ? c.type === 'cardinal'
              ? Math.sin(now / floatFreq + rt.bouncePhase) * pixel * 0.6 - pixel * 2
              : c.type === 'songbird'
                ? Math.sin(now / floatFreq + rt.bouncePhase) * pixel * 0.9 - pixel * 4
              : c.type === 'fairy'
                ? Math.sin(now / floatFreq + rt.bouncePhase) * pixel * 1.1 - pixel * 6
              : Math.sin(now / floatFreq + rt.bouncePhase) * pixel * 1.5 - pixel * 5
          : 0;

        // Bunny binky: a single tall jump arc (much bigger than the normal bounce).
        const binkyY = (c.type === 'bunny' && rt.bunnyBinkyTimer > 0)
          ? Math.sin((1 - rt.bunnyBinkyTimer / rt.bunnyBinkyLife) * Math.PI) * -pixel * 9
          : 0;

        // Vertical bounce offset (ground creatures only). Suppressed during binky.
        const bounceY = binkyY !== 0 ? binkyY
          : (!isFlying && rt.behavior === 'bounce')
            ? Math.abs(Math.sin(now / 140 + rt.bouncePhase)) * -pixel * 2.5
            : 0;

        // Deer grazing: a tiny downward Y shift when head is lowered to the ground.
        const grazeOffsetY = (c.type === 'deer' && rt.deerGrazeHeadDown) ? pixel * 1.5 : 0;

        // Shadow: none for a perched owl (it's high in the canopy); small for other fliers.
        const shadowScale = (isOwlAirborne && rt.owlMode === 'perched') ? 0
          : isFlying ? 0.5
          : rt.behavior === 'bounce'
            ? 1 - Math.abs(Math.sin(now / 140 + rt.bouncePhase)) * 0.4
            : 1;

        const totalY = bounceY + floatY + grazeOffsetY;

        // Aura drawn behind shadow + sprite so it appears as a backdrop energy field.
        drawBattleAura(c.id, base.x, base.y + totalY - img.height, img.height, pixel, now);

        ctx.save();
        drawPixelShadow(
          base.x,
          base.y,
          img.width * 0.76 * shadowScale,
          Math.max(1, pixel * 1.1 * shadowScale),
          0.13,
        );
        ctx.restore();

        // Sprite — flip horizontally when facing left.
        ctx.save();
        ctx.translate(base.x, base.y + totalY);
        ctx.scale(rt.facing, 1);
        ctx.drawImage(img, -img.width / 2, -img.height);
        ctx.restore();
        creatureHitboxes.set(c.id, {
          id: c.id,
          type: c.type,
          x: base.x - img.width / 2,
          y: base.y + totalY - img.height,
          w: img.width,
          h: img.height,
        });

        // Frog tongue: a quick pink line that extends and retracts.
        if (c.type === 'frog' && rt.frogTongueTimer > 0) {
          const tProgress = 1 - rt.frogTongueTimer / rt.frogTongueLife;
          // 0→0.5 = extend, 0.5→1 = retract.
          const ext = tProgress < 0.5 ? tProgress * 2 : (1 - tProgress) * 2;
          const toBase = project(rt.frogTongueToWx, rt.frogTongueToWy);
          const tdx = toBase.x - base.x;
          const tdy = toBase.y - base.y;
          ctx.save();
          ctx.strokeStyle = '#e05070';
          ctx.lineWidth = Math.max(1, Math.round(pixel * 0.75));
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(base.x, base.y + totalY - pixel * 2);
          ctx.lineTo(base.x + tdx * ext, base.y + totalY - pixel * 2 + tdy * ext);
          ctx.stroke();
          ctx.restore();
        }

      } else if (item.kind === 'poof') {
        // Dandelion poof particle — centred in air, gentle sine bob.
        const img = getSprite('dandelion-poof', 0, pixel);
        if (!img) continue;
        const base = project(item.wx, item.wy);
        const bobY = Math.sin(now / 900 + item.p.bouncePhase) * pixel * 0.8;
        ctx.save();
        ctx.translate(base.x, base.y + bobY);
        ctx.drawImage(img, -img.width / 2, -img.height / 2);
        ctx.restore();
      } else if (item.kind === 'note') {
        const base = project(item.wx, item.wy);
        const alpha = 1 - item.note.age / item.note.life;
        const bobY = Math.sin(now / 500 + item.note.phase) * pixel * 0.4;
        drawMusicNote(base.x, base.y + bobY, pixel, alpha, item.note.kind);

      } else if (item.kind === 'acorn') {
        // Small half-buried acorn left by a squirrel.
        const base = project(item.wx, item.wy);
        const u = Math.max(1, pixel);
        const fadeIn = Math.min(1, item.p.age / 400);
        const fadeOut = Math.min(1, (item.p.life - item.p.age) / 2500);
        const alpha = fadeIn * fadeOut;
        ctx.save();
        ctx.globalAlpha = Math.max(0, alpha);
        ctx.fillStyle = '#4f3016'; // cap
        ctx.fillRect(Math.round(base.x - u), Math.round(base.y - u * 2), u * 2, Math.ceil(u * 0.6));
        ctx.fillStyle = '#7a4a22'; // nut body
        ctx.fillRect(Math.round(base.x - u), Math.round(base.y - u * 1.5), u * 2, u);
        ctx.restore();

      } else if (item.kind === 'tree-sparkle') {
        // Brief gold sparkle on a tree after a squirrel buries an acorn nearby.
        const base = project(item.wx, item.wy);
        const t = item.p.sparkleAge / 900;
        const alpha = t < 0.3 ? t / 0.3 : 1 - (t - 0.3) / 0.7;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        const r = pixel * (2 + t * 2);
        const sparkDots = [
          [0, -r], [r * 0.7, -r * 0.7], [r, 0], [r * 0.7, r * 0.7],
          [0, r], [-r * 0.7, r * 0.7], [-r, 0], [-r * 0.7, -r * 0.7],
        ];
        const sparkY = base.y - pixel * 10; // aim at mid-canopy
        for (let i = 0; i < sparkDots.length; i++) {
          const [ox, oy] = sparkDots[i];
          const sz = Math.max(1, Math.round(pixel * (0.6 + 0.4 * Math.sin(now / 80 + i * 0.9))));
          ctx.fillStyle = i % 2 === 0 ? '#ffe060' : '#fff4a0';
          ctx.fillRect(
            Math.round(base.x + ox) - Math.ceil(sz / 2),
            Math.round(sparkY + oy) - Math.ceil(sz / 2),
            sz, sz,
          );
        }
        ctx.restore();

      } else if (item.kind === 'pollen') {
        // Tiny pollen mote floating up from a flower.
        const base = project(item.pollen.wx, item.pollen.wy);
        const t = item.pollen.age / item.pollen.life;
        const alpha = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        ctx.fillStyle = '#f0d830';
        const sz = Math.max(1, Math.round(pixel * 0.65));
        ctx.fillRect(Math.round(base.x) - Math.ceil(sz / 2), Math.round(base.y) - Math.ceil(sz / 2), sz, sz);
        ctx.restore();

      } else if (item.kind === 'shimmer') {
        // Expanding ring of sparkles on a flower after bee pollination.
        const base = project(item.s.wx, item.s.wy);
        const t = item.s.age / item.s.life;
        const alpha = t < 0.25 ? t / 0.25 : 1 - (t - 0.25) / 0.75;
        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha)) * 0.85;
        const r = pixel * 3 * (0.4 + t * 0.8);
        for (let i = 0; i < 7; i++) {
          const angle = (i / 7) * Math.PI * 2 + t * Math.PI * 1.5;
          const px = Math.round(base.x + Math.cos(angle) * r);
          const py = Math.round(base.y - pixel * 4 + Math.sin(angle) * r * 0.55);
          const sz = Math.max(1, Math.round(pixel * 0.75));
          ctx.fillStyle = i % 3 === 0 ? '#ffe060' : i % 3 === 1 ? '#f0c8e0' : '#a0f8c0';
          ctx.fillRect(px - Math.ceil(sz / 2), py - Math.ceil(sz / 2), sz, sz);
        }
        ctx.restore();
      }
    }

    sky.drawTint(W, H, atmosphere);

    // --- Battle HP bars (drawn on top of atmosphere tint). ---
    if (battleRuntime) {
      for (const [id, unit] of battleRuntime.units) {
        if (!unit.alive) continue;
        const rt = battleRuntime.allyIds.has(id)
          ? creatureRuntimes.get(id)
          : battleRuntime.enemies.get(id);
        if (!rt || rt.exitMode === 'offstage') continue;
        const pos = project(rt.wx, rt.wy);
        const barW = Math.max(20, 26 * scale);
        const barH = Math.max(3, Math.round(4 * scale));
        const barX = Math.round(pos.x - barW / 2);
        const barY = Math.round(pos.y - pixel * 14 - barH - 2);
        ctx.fillStyle = '#0e1f13';
        ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
        const fillW = Math.max(0, barW * unit.hp / unit.maxHp);
        ctx.fillStyle = unit.side === 'ally' ? '#3dbb6a' : '#bb3d3d';
        ctx.fillRect(barX, barY, fillW, barH);

        // Status-effect icons, in a row just above the HP bar.
        const effects = unit.effects ?? [];
        if (effects.length) {
          const icon = Math.max(7, Math.round(pixel * 5));
          const gap = Math.max(1, Math.round(pixel));
          const totalW = effects.length * icon + (effects.length - 1) * gap;
          let ix = Math.round(pos.x - totalW / 2);
          const iy = barY - icon - 2;
          for (const effect of effects) {
            drawStatusIcon(ix, iy, icon, effect);
            statusIconHitboxes.push({ x: ix, y: iy, w: icon, h: icon, effect });
            ix += icon + gap;
          }
        }
      }
    }

    for (const p of battleProjectiles) {
      const s = project(p.wx, p.wy);
      drawAbilityProjectile(s.x, s.y, pixel, p.key, p.facing);
    }

    // Impact glyphs sit above sprites/projectiles but under the floating damage
    // number, so the hit reads first and the number lands on top of it.
    for (const effect of battleImpactEffects.values()) {
      const s = project(effect.wx, effect.wy);
      drawBattleImpact(effect, s.x, s.y, pixel);
    }

    for (const effect of battleTextEffects.values()) {
      let wx = effect.wx;
      let wy = effect.wy;
      if (effect.follow) {
        const rt = runtimeForBattleUnit(effect.unitId);
        if (rt) {
          wx = rt.wx;
          wy = rt.wy;
        }
      }
      const t = Math.max(0, Math.min(1, effect.age / effect.life));
      const base = project(wx, wy);
      const isImpact = effect.kind === 'damage' || effect.kind === 'heal';
      const rise = isImpact ? pixel * (8 + 14 * t) : pixel * (16 + 4 * t);
      const alpha = isImpact
        ? 1 - Math.max(0, (t - 0.35) / 0.65)
        : 1 - Math.max(0, (t - 0.55) / 0.45);
      drawBattleText(effect.text, base.x, base.y - rise, pixel, alpha, effect.kind);
    }
  }

  // ---- Battle API (called from newtab.js) -----------------------------------
  // Battle is framed to a single on-screen slice: heading is locked to 0 (see
  // start()) and both sides live within ±bx0 of centre, so VIEW_WIDTH — not the
  // full ring width — bounds the staging.
  const bx0 = VIEW_WIDTH / 2 - 6;
  const BATTLE_GAP = 34; // world-unit no-man's-land kept clear at centre
  const BATTLE_MAX_SIDE = 5;
  const BATTLE_LUNGE_STOP_GAP = 13;

  function battleLane(index, count, side) {
    const clampedCount = Math.max(1, Math.min(BATTLE_MAX_SIDE, count));
    const row = index - (clampedCount - 1) / 2;
    const column = Math.floor(index / 2);
    return {
      wx: side * (BATTLE_GAP + 18 + column * 18 + (index % 2) * 8),
      wy: row * 7,
    };
  }

  function isInBattleZone(rt, side) {
    if (side === 'ally') return rt.wx >= -bx0 && rt.wx <= -BATTLE_GAP;
    return rt.wx >= BATTLE_GAP && rt.wx <= bx0;
  }

  const battleApi = {
    start({ allyCreatureId, allyCreatureIds, enemyCount = 1, enemyTypes = null }) {
      // Snap the camera to face forward so the staged battle is centred, and
      // lock panning (panWorld bails while battleRuntime is set).
      worldHeading = 0;
      applyHeadingToSky();
      const allyIds = (allyCreatureIds ?? [allyCreatureId])
        .filter((id) => id != null)
        .slice(0, BATTLE_MAX_SIDE);
      const allyIdSet = new Set(allyIds);
      const enemyRoster = (Array.isArray(enemyTypes) && enemyTypes.length > 0
        ? enemyTypes
        : Array.from({ length: enemyCount }, () => 'bunny'))
        .slice(0, BATTLE_MAX_SIDE);
      battleRuntime = {
        allyIds: allyIdSet,
        enemies: new Map(),
        units: new Map(),
        nextEnemyId: -1,
      };

      // Restrict allies to the left half; send all others off-left.
      for (const [id, rt] of creatureRuntimes) {
        if (allyIdSet.has(id)) {
          const allyIndex = Math.max(0, allyIds.indexOf(id));
          const lane = battleLane(allyIndex, allyIds.length, -1);
          rt.zoneMinX = -bx0;
          rt.zoneMaxX = -BATTLE_GAP;
          if (isInBattleZone(rt, 'ally')) {
            rt.exitMode = null;
            rt.returnTargetWy = null;
          } else {
            rt.exitMode = 'returning';
            rt.returnTargetWx = lane.wx;
            rt.returnTargetWy = lane.wy;
            rt.returnSpeed = 60;
          }
          rt.facing = 1;
          battleRuntime.units.set(id, { hp: 100, maxHp: 100, side: 'ally', alive: true, effects: [], aura: false, auraColor: null });
        } else {
          rt.exitMode = 'exiting';
          rt.exitDir = -1;
        }
      }

      // Spawn enemies entering from the right — staggered heights and scattered destinations.
      for (let i = 0; i < enemyRoster.length; i++) {
        const id = battleRuntime.nextEnemyId--;
        const lane = battleLane(i, enemyRoster.length, 1);
        const rt = initCreatureRuntime({ id, type: enemyRoster[i] });
        rt.zoneMinX = BATTLE_GAP;
        rt.zoneMaxX = bx0;
        // Randomize the entry Y so enemies filter in from different heights.
        rt.wx = VIEW_WIDTH / 2 + 20;
        rt.wy = lane.wy + (Math.random() * 2 - 1) * 18;
        rt.facing = -1;
        rt.exitMode = 'returning';
        // Scatter the battle destination: random offset within the enemy half.
        rt.returnTargetWx = lane.wx + (Math.random() * 2 - 1) * 8;
        rt.returnTargetWy = lane.wy + (Math.random() * 2 - 1) * 10;
        rt.returnSpeed = 60;
        battleRuntime.enemies.set(id, rt);
        battleRuntime.units.set(id, { hp: 100, maxHp: 100, side: 'enemy', alive: true, effects: [], aura: false, auraColor: null });
      }
    },

    setHp(id, hp, maxHp) {
      const u = battleRuntime?.units.get(id);
      if (u) { u.hp = hp; u.maxHp = maxHp; }
    },

    // Set a unit's active status effects (for the icons above its HP bar).
    // `effects` is the controller's list of { id, name, kind, stacks }.
    setEffects(id, effects) {
      const u = battleRuntime?.units.get(id);
      if (u) u.effects = Array.isArray(effects) ? effects : [];
    },

    // Set the aura color on a unit. Pass a CSS color string to enable; null/falsy to clear.
    setAura(id, color) {
      const u = battleRuntime?.units.get(id);
      if (u) { u.aura = Boolean(color); u.auraColor = color || null; }
    },

    lunge(attackerId, defenderId, onContact) {
      if (!battleRuntime) return Promise.resolve();
      const aRt = battleRuntime.allyIds.has(attackerId)
        ? creatureRuntimes.get(attackerId)
        : battleRuntime.enemies.get(attackerId);
      const dRt = battleRuntime.allyIds.has(defenderId)
        ? creatureRuntimes.get(defenderId)
        : battleRuntime.enemies.get(defenderId);
      if (!aRt || !dRt) return Promise.resolve();
      let dx = dRt.wx - aRt.wx;
      let dy = dRt.wy - aRt.wy;
      let dist = Math.hypot(dx, dy);
      if (dist < 0.001) {
        dx = battleRuntime.allyIds.has(attackerId) ? 1 : -1;
        dy = 0;
        dist = 1;
      }
      const ux = dx / dist;
      const uy = dy / dist;
      const travel = Math.max(0, dist - BATTLE_LUNGE_STOP_GAP);
      const targetWx = aRt.wx + ux * travel;
      const targetWy = aRt.wy + uy * travel;
      aRt.facing = dx >= 0 ? 1 : -1;
      aRt.exitMode = null;
      aRt.returnTargetWy = null;
      // Creatures with extra sprite frames (a kick or slingshot pose) do a pose
      // animation during the strike; others keep the original taller, pose-less hop.
      const hasKick = spriteFrameCount(aRt.type) > 2;
      const isSlingshot = SLINGSHOT_CREATURES.has(aRt.type);
      // Pull-back position for slingshot: 16 wu opposite of facing direction.
      // After the forward phase the creature is AT targetWx; it eases back from
      // there, then snaps forward to the same spot for impact.
      const SLINGSHOT_PULL = 16;
      const snapPullWx = isSlingshot ? targetWx - aRt.facing * SLINGSHOT_PULL : 0;
      aRt.lungeKick = null;
      return new Promise(resolve => {
        aRt.lunge = { origWx: aRt.wx, origWy: aRt.wy, targetWx, targetWy, onContact, contacted: false, elapsed: 0, resolve, hasKick, hopHeight: hasKick ? 16 : 14, isSlingshot, snapPullWx };
      });
    },

    // Ranged attack: the attacker stays in place and launches a projectile that
    // travels to the target. onImpact (the damage) fires on arrival. Mirrors
    // lunge's promise contract so the controller awaits it the same way.
    projectile(attackerId, targetId, opts = {}, onImpact) {
      if (!battleRuntime) return Promise.resolve();
      const aRt = runtimeForBattleUnit(attackerId);
      const dRt = runtimeForBattleUnit(targetId);
      if (!aRt || !dRt) return Promise.resolve();
      const facing = (dRt.wx - aRt.wx) >= 0 ? 1 : -1;
      aRt.facing = facing;
      aRt.exitMode = null;
      aRt.returnTargetWy = null;
      const startWx = aRt.wx + facing * 6; // launch just ahead of the thrower
      const startWy = aRt.wy - 6;          // roughly head height
      return new Promise(resolve => {
        battleProjectiles.push({
          fromId: attackerId,
          targetId,
          key: opts.key ?? null,
          facing,
          startWx, startWy,
          wx: startWx, wy: startWy,
          targetWx: dRt.wx, targetWy: dRt.wy - 6,
          elapsed: 0,
          duration: 700,
          onImpact,
          resolve,
          done: false,
        });
      });
    },

    killed(id) {
      const u = battleRuntime?.units.get(id);
      if (u) u.alive = false;
    },

    listEnemyIds() {
      return battleRuntime ? [...battleRuntime.enemies.keys()] : [];
    },

    listEnemies() {
      return battleRuntime
        ? [...battleRuntime.enemies.entries()].map(([id, rt]) => ({ id, type: rt.type }))
        : [];
    },

    unitPosition(id) {
      const rt = runtimeForBattleUnit(id);
      return rt ? { wx: rt.wx, wy: rt.wy } : null;
    },

    // `tone` colors the float: 'buff' | 'debuff' | 'status' | 'passive' |
    // default neutral. Word floats all share the action-style drift/fade.
    showActionText(id, text, tone) {
      spawnBattleText(id, text, BATTLE_TEXT_COLORS[tone] ? tone : 'action');
    },

    showDamageText(id, amount) {
      spawnBattleText(id, `-${amount}`, 'damage');
    },

    // Pop an on-target impact glyph (melee hit spark). `key` selects IMPACT_FRAMES
    // art; an unknown/absent key is a no-op, so callers can pass a skill's
    // `animationKey` blindly.
    showImpact(id, key) {
      spawnBattleImpact(id, key);
    },

    showHealText(id, amount) {
      spawnBattleText(id, `+${amount}`, 'heal');
    },

    end() {
      if (!battleRuntime) return;
      // Resolve any in-flight lunges immediately so their awaits don't hang.
      for (const rt of [...creatureRuntimes.values(), ...battleRuntime.enemies.values()]) {
        if (rt.lunge) { rt.lunge.resolve?.(); rt.lunge = null; }
      }
      // Resolve any in-flight projectiles too (without firing their damage).
      for (const p of battleProjectiles) p.resolve?.();
      battleProjectiles = [];
      battleImpactEffects.clear();
      // Send enemies off right.
      for (const rt of battleRuntime.enemies.values()) {
        rt.exitMode = 'exiting';
        rt.exitDir = 1;
      }
      battleTextEffects.clear();
      // Restore ally zone and send off-stage creatures back in.
      for (const [id, rt] of creatureRuntimes) {
        if (battleRuntime.allyIds.has(id)) {
          rt.zoneMinX = null;
          rt.zoneMaxX = null;
        } else if (rt.exitMode === 'exiting' || rt.exitMode === 'offstage') {
          rt.exitMode = 'returning';
          rt.returnTargetWx = (Math.random() * 2 - 1) * (bx0 * 0.7);
          rt.returnTargetWy = null;
          if (rt.wx < -(VIEW_WIDTH / 2)) rt.wx = -(VIEW_WIDTH / 2 + 5);
        }
      }
      battleRuntime = null;
    },
  };

  function setStarCatalog(catalog) { sky.setStarCatalog(catalog); }
  function setStarLabels(on) { sky.setStarLabels(on); }
  function setConstellationCatalog(catalog) { sky.setConstellationCatalog(catalog); }
  function setShowConstellationLines(on) { sky.setShowConstellationLines(on); }
  function setShowConstellationNames(on) { sky.setShowConstellationNames(on); }
  function setMessierCatalog(catalog) { sky.setMessierCatalog(catalog); }
  function setShowMessier(on) { sky.setShowMessier(on); }
  function setDayNightPhase(phase) { sky.setDayNightPhase(phase); }
  function setCloudCoverOverride(cover) { sky.setCloudCoverOverride(cover); }
  function setStargaze(on) { sky.setStargaze(on); }
  function setSkyZoom(zoom) { sky.setSkyZoom(zoom); }
  function beginSkyInteraction() { sky.beginSkyInteraction(); }
  function resumeSkyAutomation() { sky.resumeSkyAutomation(); }
  function panSky(dxPx, dyPx, W) { sky.panSky(dxPx, dyPx, W); }
  // Half the world-unit width of the visible slice of the ring (the typing
  // panel uses it, with getHeading, to aim growth at what's on screen).
  function getViewHalfWidth() { return VIEW_WIDTH / 2; }
  function hitTestStar(canvasX, canvasY) { return sky.hitTestStar(canvasX, canvasY); }
  function getMessierAt(canvasX, canvasY) { return sky.getMessierAt(canvasX, canvasY); }

  return {
    render, handleClick, getStatusIconAt, battle: battleApi,
    setStarCatalog, setStarLabels, setConstellationCatalog, setShowConstellationLines, setShowConstellationNames,
    setMessierCatalog, setShowMessier,
    setDayNightPhase, setCloudCoverOverride, setStargaze, setSkyZoom, beginSkyInteraction, resumeSkyAutomation, panSky,
    panWorld, getHeading, setHeading, getViewHalfWidth, getHorizonY, isBattleActive, prefersHighFrameRate,
    hitTestStar, getMessierAt,
    setCustomSprites,
  };
}
