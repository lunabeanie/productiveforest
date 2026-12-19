// Sky / backdrop renderer — paints everything behind the forest: the
// day/dusk/night gradient, drifting weather clouds, the sun and moon, the real
// star field, constellation lines, Messier deep-sky objects, and the final
// atmosphere tint. It owns the sky-camera (pan / zoom / phase) and the dev
// overrides; renderer.js delegates the whole backdrop to it and just hands over
// the canvas context.
//
// Adapter layer: touches Canvas, but knows nothing about chrome.* or game
// state. The lighting + weather MATH is the pure, tested model in
// src/sky/atmosphere.js — this file is the painting and interaction state, and
// the natural home for future weather (rain, sun beams, fog, …).

import { clamp01, clamp, lerp, smoothstep, mixColor, hexToRgb, withAlpha } from './gfx.js';
import { hashInt, hashString, mulberry32 } from '../core/rng.js';
import {
  equatorialToHorizontal,
  projectSkyCamera,
  generateCluster,
  generateGalaxy,
  generateNebula,
  STAR_VIEW,
} from '../astronomy/astronomy.js';
import {
  atmosphereAt,
  cloudCoverAt,
  skyPhaseAt,
  lerpCircularPhase,
  SKY_RESUME_MS,
  DAY_NIGHT_CYCLE_MS,
} from '../sky/atmosphere.js';

// Vertical sky gradient, top (0) to horizon (1). Each stop carries a colour per
// lighting regime; the live sky cross-fades between them by the atmosphere's
// night/dawn/dusk weights (see skyStopColor). Midday is a clean deep-to-pale
// blue; dawn leans indigo -> mauve -> peach -> gold; dusk leans navy -> violet
// -> magenta -> ember orange. Tuned from the reference skies, in pixel taste.
const SKY_STOPS = [
  { p: 0.0,  day: '#3f86cf', night: '#0d1a36', dawn: '#2b3a72', dusk: '#1d2a5a' },
  { p: 0.34, day: '#6fb0e6', night: '#152848', dawn: '#6b4f9e', dusk: '#553b86' },
  { p: 0.62, day: '#a9d7ef', night: '#1d3354', dawn: '#c77ba6', dusk: '#b85a8e' },
  { p: 0.84, day: '#cfeaf1', night: '#243c5e', dawn: '#f0a884', dusk: '#e8795f' },
  { p: 1.0,  day: '#ecf6f0', night: '#2c4566', dawn: '#f8d79e', dusk: '#ffb86b' },
];

export function galaxyDustAlphaForRadius(radius, alpha = 1) {
  const detail = smoothstep((radius - 8) / 10);
  return Math.min(1, alpha * 0.16 * detail);
}

export function galaxyDrawsDustLane(profile) {
  return profile === 'edge-on-spiral';
}

// Blend one gradient stop for the current lighting: start from the daytime
// colour, fold toward night, then warm it for dawn/dusk. Dawn and dusk never
// overlap (separate bumps) and peak when night ~ 0, so the order is safe.
function skyStopColor(stop, atmosphere) {
  let c = mixColor(stop.day, stop.night, atmosphere.night);
  c = mixColor(c, stop.dawn, atmosphere.dawn);
  c = mixColor(c, stop.dusk, atmosphere.dusk);
  return c;
}

// Lumpy pixel-cumulus geometry: a union of half-discs gives a flat bottom and a
// rounded, bumpy top. Returns per-column heights (in grid units from the flat
// base), cached by seed + lump count so a given cloud never reshapes between
// frames. More lumps -> a wider, multi-headed cloud (the big sweeping banks).
const cloudShapeCache = new Map();
function buildCloudShape(seed, lumps = 0) {
  const want = lumps | 0;
  const key = (seed >>> 0) * 16 + (want & 15);
  const cached = cloudShapeCache.get(key);
  if (cached) return cached;
  const rng = mulberry32((seed >>> 0) || 1);
  const puffN = want >= 3 ? want : 3 + Math.floor(rng() * 3);
  const centers = [];
  let x = 1;
  for (let i = 0; i < puffN; i++) {
    const r = 3 + rng() * 3.5; // lump radius in units
    x += r * (0.55 + rng() * 0.5);
    centers.push({ x, r, lift: rng() * 1.4 });
    x += r * (0.5 + rng() * 0.45);
  }
  const wUnits = Math.max(7, Math.ceil(x + 1));
  const tops = new Array(wUnits).fill(0);
  let hUnits = 0;
  for (let gx = 0; gx < wUnits; gx++) {
    let h = 0;
    for (const c of centers) {
      const dx = gx + 0.5 - c.x;
      const inside = c.r * c.r - dx * dx;
      if (inside > 0) h = Math.max(h, Math.sqrt(inside) + c.lift);
    }
    tops[gx] = Math.round(h);
    if (tops[gx] > hUnits) hUnits = tops[gx];
  }
  const shape = { wUnits, hUnits, tops };
  cloudShapeCache.set(key, shape);
  return shape;
}

// Cloud shading for the current light: highlight (sunlit crown), body, and
// shadow (underside), folded toward a dim cool blue at night and warmed for
// dawn/dusk. `rim` is the warm edge light along the cloud tops at golden hour.
function cloudPalette(atmosphere) {
  const { night, dawn, dusk } = atmosphere;
  const warm = Math.max(dawn, dusk);
  const duskBias = dusk >= dawn;
  let hi = '#ffffff';
  let body = '#eef3fb';
  let sh = '#c2d3ea';
  hi = mixColor(hi, '#4a5a7e', night * 0.78);
  body = mixColor(body, '#34425f', night * 0.82);
  sh = mixColor(sh, '#212d49', night * 0.86);
  const hiWarm = duskBias ? '#ffe3b0' : '#ffeccb';
  const bodyWarm = duskBias ? '#f3b58c' : '#f6cabf';
  const shWarm = duskBias ? '#8a5580' : '#9a6a86';
  const rimWarm = duskBias ? '#ffcaa0' : '#ffd9c6';
  hi = mixColor(hi, hiWarm, warm * 0.62);
  body = mixColor(body, bodyWarm, warm * 0.5);
  sh = mixColor(sh, shWarm, warm * 0.55);
  const rim = mixColor('#ffffff', rimWarm, warm * 0.85);
  return { hi, body, sh, rim, warm };
}

export function createSkyRenderer(ctx) {
  // ---- Night-sky star field (renderer-only) ---------------------------------
  // A real star catalog supplied by the page ({ stars: [{ ra, dec, mag, name }] }).
  // When present, the night sky shows real stars instead of random dots.
  let starCatalog = null;
  let showStarLabels = false;

  // IAU constellation line figures ({ constellations: [{ lines: [[hip,...]] }] }).
  let constellationCatalog = null;
  let showConstellationLines = true;
  let showConstellationNames = false;

  // Messier objects ({ objects: [{ id, name, ra, dec, category, ... }] }).
  let messierCatalog = null;
  let showMessier = true;

  const clusterCache = new Map();
  const galaxyCache = new Map();
  const nebulaCache = new Map();

  // Dev-only lighting override. null = follow the real clock; otherwise a fixed
  // millisecond offset into the day/night cycle. The celestial sphere keeps its
  // own clock so test lighting cannot freeze the stars. Only affects the
  // atmosphere clock; animation, clouds, and stars keep moving.
  let dayNightOverrideMs = null;

  // Dev-only weather override. null = follow the drifting weather signal
  // (cloudCoverAt); otherwise a fixed cloud cover in [0, 1] for testing clear
  // vs overcast skies. Clouds keep scrolling either way.
  let cloudCoverOverride = null;

  // Stargaze pan: tilt the view up to the sky. skyPanTarget is the goal (0 normal,
  // 1 fully up); skyPan eases toward it each frame. It just slides the horizon
  // line down the screen, so the forest sinks and the sky band grows — the star
  // projection is unchanged, it simply gets more room.
  let skyPanTarget = 1;
  let skyPan = 1;

  // Sky exploration: user drag offsets, both in degrees. skyAzOffset turns the
  // view around the horizon; skyAltOffset tilts it up/down. Added to STAR_VIEW's
  // defaults to aim the sky camera anywhere.
  let skyAzOffset = 0;
  let skyAltOffset = 0;
  // The player's *facing* around the looping world ring (degrees). Turning the
  // land drags this; the sky rotates with it so the sun/moon/stars stay
  // consistent with which way you're looking. Independent of the stargaze
  // look-around (skyAzOffset) and untouched by its resume easing.
  let worldAzOffset = 0;
  let skyZoom = 1;
  let skyMode = 'auto'; // 'auto' | 'manual' | 'resuming'
  let manualSkyPhase = null;
  let displayedSkyPhase = 0;
  let skyResume = null;
  let lastNow = 0;
  let lastFrameDt = 16;

  // Projected star cache for click/hover hit-testing.
  // Populated by drawRealStars each frame; cleared when stars are not drawn.
  let projectedStarCache = [];
  let projectedStarU = 1;
  // Screen-space cache of the Messier objects drawn this frame, for hit-testing
  // (hover tooltips + click-to-research). { o, x, y, radius }.
  let projectedMessierCache = [];

  // ── Enhanced daytime sky effects ─────────────────────────────────────────
  // Sun screen position (pixels), written by drawCelestial, read by drawSunRays.
  let sunScreenX = 0;
  let sunScreenY = 0;

  // Slowly rotating seed that makes sun rays drift without flickering.
  let sunRaySeedPhase = 0;

  // Bird formations pool (max 3 active).
  // Each: { birds:[{ox,oy,phaseOff}], leadX, altitude, speed, flap, flapTimer }
  const birdFormations = [];
  let nextBirdAt = 0;

  // Sky insects pool (max 4 active).
  // Each: { x, y, vx, vy, wobblePhase, wobbleAmp, age, life }
  const skyInsects = [];
  let nextInsectAt = 0;

  // Wind streaks pool (max 5 active).
  // Each: { x, y, len, alpha, speed, age, life }
  const windStreaks = [];
  let nextWindAt = 0;

  // ---- per-frame update -----------------------------------------------------
  // Eases the stargaze pan, advances the celestial phase, and samples the
  // current lighting + weather. Returns what render() needs: the atmosphere, the
  // celestial phase, and skyPan (which feeds the forest camera).
  function update(now) {
    const dt = lastNow > 0 ? Math.min(now - lastNow, 100) : 16;
    lastFrameDt = dt;
    lastNow = now;
    skyPan += (skyPanTarget - skyPan) * Math.min(1, dt / 200);
    if (Math.abs(skyPanTarget - skyPan) < 0.001) skyPan = skyPanTarget;
    const atmosphere = atmosphereAt(dayNightOverrideMs != null ? dayNightOverrideMs : now);
    const skyPhase = updateSkyPhase(now);
    return { atmosphere, skyPhase, skyPan };
  }

  // The early backdrop, behind the forest: gradient, stars/deep-sky, sun/moon,
  // clouds. The ground is drawn by the caller after this.
  function drawBackdrop(W, groundTopY, now, atmosphere, skyPhase) {
    tickSkyAnimations(now, lastFrameDt, W, groundTopY, atmosphere);
    drawSky(W, ctx.canvas.height, groundTopY, atmosphere);
    drawStars(W, groundTopY, atmosphere, skyPhase);
    drawCelestial(W, groundTopY, atmosphere);
    drawSunRays(W, groundTopY, atmosphere, now);
    drawClouds(W, groundTopY, now, atmosphere);
    drawWindStreaks(W, groundTopY, atmosphere);
    drawBirdFormations(W, groundTopY, atmosphere);
    drawSkyInsects(W, groundTopY, atmosphere);
  }

  function drawSky(W, H, groundTopY, atmosphere) {
    // End the gradient at the horizon so the warm/pale band lands where the sky
    // meets the ground, and it stretches correctly when stargaze lowers it.
    const end = Math.max(H * 0.45, groundTopY + 4);
    const sky = ctx.createLinearGradient(0, 0, 0, end);
    for (const stop of SKY_STOPS) sky.addColorStop(stop.p, skyStopColor(stop, atmosphere));
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);
  }

  function drawStars(W, groundTopY, atmosphere, skyPhase) {
    projectedStarCache = []; // clear — repopulated by drawRealStars when active
    projectedMessierCache = []; // clear — repopulated by drawMessier when shown
    if (atmosphere.night <= 0.08) return;
    const alpha = (atmosphere.night - 0.08) / 0.92;
    if (starCatalog && Array.isArray(starCatalog.stars)) {
      drawRealStars(W, groundTopY, skyPhase, alpha);
    } else {
      drawBlockyStars(W, groundTopY, alpha);
    }
    if (showMessier && messierCatalog && Array.isArray(messierCatalog.objects)) {
      drawMessier(W, groundTopY, skyPhase, alpha);
    }
  }

  // Messier objects — drawn through the same sky camera as the stars (so they
  // pan/tilt together), with category-specific procedural art.
  function drawMessier(W, groundTopY, skyPhase, alpha) {
    ctx.save();
    const lst = skyPhase * 360;
    const look = currentSkyLook(W, groundTopY);
    const degPerPx = look.fovDeg / W;
    const u = Math.max(1, Math.round(W / 620)); // base point pixel
    const labels = [];
    projectedMessierCache = []; // repopulated below, for hit-testing
    for (const o of messierCatalog.objects) {
      const h = equatorialToHorizontal(o.ra, o.dec, STAR_VIEW.latitude, lst);
      const p = projectSkyCamera(h.altitude, h.azimuth, look);
      if (!p.visible) continue;
      const x = Math.round(p.x * W);
      const y = Math.round(look.skyTop + p.y * look.bandH);
      // On-screen radius from true angular size, gently exaggerated + clamped so
      // tiny objects stay visible and huge ones (Pleiades, Andromeda) don't fill
      // the screen.
      const angDeg = (o.sizeArcmin || 10) / 60;
      const maxObjectRadius = W * Math.min(0.34, 0.10 + (skyZoom - 1) * 0.05);
      const radius = Math.max(6, Math.min(maxObjectRadius, (angDeg / degPerPx) * 3.2));
      projectedMessierCache.push({ o, x, y, radius });
      if (o.category === 'globular' || o.category === 'open') {
        drawCluster(o, x, y, radius, u, alpha);
      } else if (o.category === 'galaxy') {
        drawGalaxy(o, x, y, radius, u, alpha);
      } else if (o.category === 'nebula') {
        drawNebula(o, x, y, radius, u, alpha);
      } else {
        // Placeholder green dot for the not-yet-styled categories.
        ctx.globalAlpha = alpha * 0.28; ctx.fillStyle = '#3aa55a';
        ctx.fillRect(x - u * 2, y - u * 2, u * 4, u * 4);
        ctx.globalAlpha = Math.min(1, alpha * 0.95); ctx.fillStyle = '#5fe07a';
        ctx.fillRect(x - u, y - u, u * 2, u * 2);
      }
      if (showStarLabels) labels.push({ x, y, name: o.id, r: radius });
    }
    if (labels.length) {
      ctx.globalAlpha = Math.min(1, alpha * 0.9);
      ctx.fillStyle = '#9be0ab';
      ctx.font = '9px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      for (const l of labels) ctx.fillText(l.name, Math.round(l.x + l.r + 2), l.y - 2);
    }
    ctx.restore();
  }

  function galaxyFallbackAxisRatio(kind) {
    if (kind === 'starburst') return 0.36;
    if (kind === 'lenticular') return 0.52;
    if (kind === 'elliptical') return 0.72;
    return 0.62;
  }

  function galaxyAxisRatio(o, kind) {
    const major = o.sizeArcmin || 0;
    const minor = o.sizeMinorArcmin || 0;
    const ratio = major > 0 && minor > 0 ? minor / major : galaxyFallbackAxisRatio(kind);
    return Math.max(0.12, Math.min(1, ratio));
  }

  // Render a cluster as a scaled field of tiny stars from its cached pattern.
  // Globulars get a warm core glow + dense centre; open clusters are looser and
  // cooler/brighter.
  function drawCluster(o, cx, cy, radius, u, alpha) {
    let pts = clusterCache.get(o.id);
    if (!pts) { pts = generateCluster(hashString(o.id), o.category); clusterCache.set(o.id, pts); }
    const globular = o.category === 'globular';
    if (globular) {
      const g = ctx.createRadialGradient(cx, cy, radius * 0.12, cx, cy, radius * 1.15);
      g.addColorStop(0, `rgba(245,236,208,${0.24 * alpha})`);
      g.addColorStop(1, 'rgba(245,236,208,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - radius * 1.15, cy - radius * 1.15, radius * 2.3, radius * 2.3);
    }
    ctx.fillStyle = globular ? '#f5ecd0' : '#dfe7ff';
    for (const pt of pts) {
      const s = pt.size * u;
      ctx.globalAlpha = Math.min(1, alpha * pt.b);
      ctx.fillRect(Math.round(cx + pt.x * radius), Math.round(cy + pt.y * radius), s, s);
    }
  }

  function drawGalaxy(o, cx, cy, radius, u, alpha) {
    let galaxy = galaxyCache.get(o.id);
    if (!galaxy) {
      galaxy = generateGalaxy(hashString(`${o.id}:${o.type}`), o.type, o.id);
      galaxyCache.set(o.id, galaxy);
    }
    const minorRadius = Math.max(u * 2, radius * galaxyAxisRatio(o, galaxy.kind));
    const rotationSeed = hashString(`${o.id}:angle`) / 4294967296;
    const rotation = (rotationSeed - 0.5) * Math.PI;
    const colorFor = (pt) => galaxy.palette[pt.color] || galaxy.palette.arm;
    const drawPoint = (pt) => {
      const w = Math.max(0.006, (pt.size * u) / radius);
      const h = Math.max(0.006, (pt.size * u) / minorRadius);
      const pointAlpha = pt.color === 'dust'
        ? galaxyDustAlphaForRadius(radius, alpha)
        : Math.min(1, alpha * pt.b);
      if (pointAlpha <= 0.01) return;
      ctx.globalAlpha = pointAlpha;
      ctx.fillStyle = colorFor(pt);
      ctx.fillRect(pt.x - w / 2, pt.y - h / 2, w, h);
    };

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotation);
    ctx.scale(radius, minorRadius);

    const halo = ctx.createRadialGradient(0, 0, 0.03, 0, 0, 1.12);
    halo.addColorStop(0, `rgba(255,236,194,${0.26 * alpha})`);
    halo.addColorStop(0.45, `rgba(190,205,255,${0.11 * alpha})`);
    halo.addColorStop(1, 'rgba(190,205,255,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(-1.2, -1.2, 2.4, 2.4);

    if (galaxy.profile === 'edge-on-spiral') {
      ctx.globalAlpha = alpha * 0.26;
      ctx.fillStyle = galaxy.palette.core;
      ctx.fillRect(-0.82, -0.03, 1.64, 0.06);
    } else if (galaxy.kind === 'barred-spiral') {
      ctx.globalAlpha = alpha * 0.32;
      ctx.fillStyle = galaxy.palette.core;
      ctx.fillRect(-0.48, -0.035, 0.96, 0.07);
    } else if (galaxy.kind === 'lenticular' || galaxy.kind === 'starburst') {
      ctx.globalAlpha = alpha * 0.22;
      ctx.fillStyle = galaxy.palette.core;
      ctx.fillRect(-0.82, -0.025, 1.64, 0.05);
    }

    for (const pt of galaxy.points) if (pt.color !== 'dust') drawPoint(pt);
    if (galaxyDrawsDustLane(galaxy.profile)) {
      for (const pt of galaxy.points) if (pt.color === 'dust') drawPoint(pt);
    }
    ctx.restore();
  }

  function nebulaAxisRatio(o, profile) {
    const major = o.sizeArcmin || 0;
    const minor = o.sizeMinorArcmin || 0;
    if (major > 0 && minor > 0) return Math.max(0.2, Math.min(1, minor / major));
    if (profile === 'dumbbell') return 0.68;
    if (profile === 'ring' || profile === 'owl') return 0.9;
    return 0.72;
  }

  function drawNebula(o, cx, cy, radius, u, alpha) {
    let nebula = nebulaCache.get(o.id);
    if (!nebula) {
      nebula = generateNebula(hashString(`${o.id}:${o.type}`), o.type, o.id);
      nebulaCache.set(o.id, nebula);
    }
    const minorRadius = Math.max(u * 3, radius * nebulaAxisRatio(o, nebula.profile));
    const rotationSeed = hashString(`${o.id}:nebula-angle`) / 4294967296;
    const rotation = (rotationSeed - 0.5) * Math.PI * 0.7;
    const colorFor = (key) => nebula.palette[key] || nebula.palette.a;
    const drawCloud = (cloud) => {
      const x = cloud.x * radius;
      const y = cloud.y * minorRadius;
      const r = Math.max(u * 2, cloud.r * radius);
      if (cloud.color === 'dark') {
        ctx.globalAlpha = alpha * cloud.b * 0.5;
        ctx.fillStyle = colorFor('dark');
        ctx.fillRect(Math.round(x - r * 0.55), Math.round(y - r * 0.28), Math.max(u, Math.round(r * 1.1)), Math.max(u, Math.round(r * 0.56)));
        return;
      }
      ctx.globalAlpha = alpha * cloud.b * 0.24;
      ctx.fillStyle = colorFor(cloud.color);
      ctx.fillRect(Math.round(x - r * 0.38), Math.round(y - r * 0.22), Math.max(u, Math.round(r * 0.76)), Math.max(u, Math.round(r * 0.44)));
      ctx.globalAlpha = alpha * cloud.b * 0.58;
      ctx.fillStyle = colorFor(cloud.color);
      const p = Math.max(u, Math.round(u * (cloud.r > 0.07 ? 2 : 1)));
      ctx.fillRect(Math.round(x), Math.round(y), p, p);
    };

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rotation);
    const halo = ctx.createRadialGradient(0, 0, Math.max(u, radius * 0.08), 0, 0, radius * 1.08);
    const haloRgb = hexToRgb(nebula.palette.a);
    halo.addColorStop(0, `rgba(${haloRgb[0]},${haloRgb[1]},${haloRgb[2]},${0.18 * alpha})`);
    halo.addColorStop(1, `rgba(${haloRgb[0]},${haloRgb[1]},${haloRgb[2]},0)`);
    ctx.globalAlpha = 1;
    ctx.fillStyle = halo;
    ctx.fillRect(-radius * 1.1, -minorRadius * 1.1, radius * 2.2, minorRadius * 2.2);
    for (const cloud of nebula.clouds) drawCloud(cloud);
    ctx.fillStyle = '#f7f0ce';
    for (const star of nebula.stars) {
      const s = Math.max(u, star.size * u);
      ctx.globalAlpha = Math.min(1, alpha * star.b);
      ctx.fillRect(Math.round(star.x * radius), Math.round(star.y * minorRadius), s, s);
    }
    ctx.restore();
  }

  // Fallback decorative star field (used until a catalog is supplied).
  function drawBlockyStars(W, groundTopY, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = '#f6f1d0';
    const count = Math.max(24, Math.floor(W / 34));
    const skyH = Math.max(1, groundTopY * 0.62);
    for (let i = 0; i < count; i++) {
      const r1 = hashInt(i * 17 + 5);
      const r2 = hashInt(i * 17 + 11);
      const size = hashInt(i * 17 + 19) > 0.82 ? 2 : 1;
      const x = Math.round(r1 * W);
      const y = Math.round(14 + r2 * skyH);
      ctx.fillRect(x, y, size, size);
      if (size === 2) {
        ctx.fillRect(x - 2, y, 1, 1);
        ctx.fillRect(x + 3, y, 1, 1);
      }
    }
    ctx.restore();
  }

  // Approximate star colour from its spectral type (first letter of `spect`).
  // Hot stars blue-white, cool stars orange-red — subtle, but it makes the field
  // read as a real sky and helps bright stars stand out.
  function starColor(spect) {
    switch ((spect || '')[0]) {
      case 'O': case 'B': return '#bcd0ff';
      case 'A': return '#dbe6ff';
      case 'F': return '#f6f4ff';
      case 'G': return '#fff6df';
      case 'K': return '#ffdfb0';
      case 'M': return '#ffba90';
      default: return '#f3f0e2';
    }
  }

  // Current sky-camera parameters: the sky band geometry plus the look direction
  // (defaults + the user's drag offsets). Shared by the stars and the moon so
  // they pan together.
  function currentSkyLook(W, groundTopY) {
    const skyTop = 12;
    const bandH = Math.max(1, groundTopY - skyTop);
    const fovDeg = STAR_VIEW.fovDeg / skyZoom;
    return {
      skyTop, bandH,
      lookAz: STAR_VIEW.lookAz + skyAzOffset + worldAzOffset,
      lookAlt: Math.max(-95, Math.min(95, STAR_VIEW.lookAlt + skyAltOffset)),
      fovDeg,
      aspect: bandH / W,
    };
  }

  // Real catalog stars, projected onto the sky band. The celestial sphere has a
  // separate phase from the lighting clock so dev day/night overrides do not
  // stop rotation, and manual exploration can pause/resume cleanly.
  function drawRealStars(W, groundTopY, skyPhase, alpha) {
    ctx.save();
    const lst = skyPhase * 360;
    const look = currentSkyLook(W, groundTopY);
    const u = Math.max(1, Math.round(W / 560)); // base star pixel
    const labels = [];
    const projectedStars = new Map();
    const draws = [];
    for (const s of starCatalog.stars) {
      const h = equatorialToHorizontal(s.ra, s.dec, STAR_VIEW.latitude, lst);
      // No horizon cull: the whole celestial sphere is explorable, so stars
      // below the horizon are drawn too. The camera frustum keeps them out of
      // view until you tilt down to look at them.
      const p = projectSkyCamera(h.altitude, h.azimuth, look);
      if (!p.visible) continue;
      const x = Math.round(p.x * W);
      const y = Math.round(look.skyTop + p.y * look.bandH);
      const mag = s.mag ?? 5;
      const bright = clamp01((6.5 - mag) / 6.5); // 0 (dim) .. 1 (bright)
      const col = starColor(s.spect);

      // size grows with brightness
      let size = u;
      if (mag < 1.0) size = u * 3;
      else if (mag < 2.2) size = u * 2;
      else if (mag < 3.4) size = Math.max(u, Math.round(u * 1.6));

      const draw = { s, x, y, mag, bright, col, size };
      draws.push(draw);
      if (s.hip) projectedStars.set(s.hip, draw);
    }

    // Cache projected positions so newtab.js can hit-test clicks.
    projectedStarCache = draws;
    projectedStarU = u;

    if (showConstellationLines && constellationCatalog?.constellations?.length) {
      drawConstellationLines(projectedStars, W, u, alpha);
    }

    for (const { s, x, y, mag, bright, col, size } of draws) {
      // soft glow halo behind the bright ones
      if (mag < 2.0) {
        ctx.globalAlpha = alpha * 0.22 * bright;
        ctx.fillStyle = col;
        const g = size + u * 3;
        ctx.fillRect(Math.round(x - g / 2), Math.round(y - g / 2), Math.round(g), Math.round(g));
      }

      // bright core (much higher floor than before so dim stars still register)
      ctx.globalAlpha = Math.min(1, alpha * (0.6 + 0.5 * bright));
      ctx.fillStyle = col;
      ctx.fillRect(Math.round(x - size / 2), Math.round(y - size / 2), size, size);

      // sparkle cross on the very brightest
      if (mag < 1.2) {
        const arm = size * 2;
        const t = Math.max(1, Math.round(u / 2));
        ctx.fillRect(Math.round(x - arm / 2), Math.round(y - t / 2), arm, t);
        ctx.fillRect(Math.round(x - t / 2), Math.round(y - arm / 2), t, arm);
      }

      if (showStarLabels && s.name && mag <= 2.6) labels.push({ x, y, name: s.name, size });
    }
    if (labels.length) {
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.fillStyle = '#dfe6ff';
      ctx.font = '10px system-ui, sans-serif';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'alphabetic';
      for (const l of labels) ctx.fillText(l.name, Math.round(l.x + l.size / 2 + 2), l.y - 3);
    }
    ctx.restore();
  }

  function drawConstellationLines(projectedStars, W, u, alpha) {
    ctx.save();
    ctx.lineWidth = Math.max(1, Math.round(u * 0.75));
    ctx.strokeStyle = '#9db7ff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalAlpha = Math.min(0.55, alpha * 0.34);
    const maxSpan = W * 0.82;
    const constellationLabels = showConstellationNames ? [] : null;
    for (const constellation of constellationCatalog.constellations) {
      for (const line of constellation.lines || []) {
        for (let i = 1; i < line.length; i++) {
          const a = projectedStars.get(line[i - 1]);
          const b = projectedStars.get(line[i]);
          if (!a || !b) continue;
          if (Math.hypot(a.x - b.x, a.y - b.y) > maxSpan) continue;
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
        }
      }
      if (constellationLabels) {
        // Geometric center of all visible (projected) stars in this constellation.
        const seen = new Set();
        let sumX = 0, sumY = 0, count = 0;
        for (const line of constellation.lines || []) {
          for (const hip of line) {
            if (seen.has(hip)) continue;
            seen.add(hip);
            const s = projectedStars.get(hip);
            if (s) { sumX += s.x; sumY += s.y; count++; }
          }
        }
        if (count > 0) {
          constellationLabels.push({
            x: sumX / count,
            y: sumY / count,
            name: constellation.name || constellation.id,
          });
        }
      }
    }
    if (constellationLabels && constellationLabels.length > 0) {
      ctx.globalAlpha = Math.min(0.65, alpha * 0.50);
      ctx.fillStyle = '#b0c0ff';
      ctx.font = `11px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      for (const l of constellationLabels) {
        ctx.fillText(l.name, Math.round(l.x), Math.round(l.y));
      }
    }
    ctx.restore();
  }

  function drawCelestial(W, groundTopY, atmosphere) {
    const skyH = Math.max(80, groundTopY);
    const arc = Math.sin(atmosphere.phase * Math.PI * 2);
    const isMoon = arc < 0;
    const strength = isMoon ? atmosphere.night : atmosphere.day;
    if (strength <= 0.04) return;

    const path = isMoon ? 1 - ((atmosphere.phase - 0.5) / 0.5) : atmosphere.phase / 0.5;
    const u = Math.max(3, Math.round(W / 260));

    ctx.save();
    if (isMoon) {
      // The moon has a real sky position (arcs through the south) and is drawn
      // through the same camera as the stars, so it pans when you explore.
      const look = currentSkyLook(W, groundTopY);
      const moonAlt = Math.sin(clamp01(path) * Math.PI) * 55; // rises and sets
      const moonAz = lerp(120, 240, clamp01(path));           // ESE -> S -> WSW
      const mp = projectSkyCamera(moonAlt, moonAz, look);
      if (mp.visible) drawMoon(mp.x * W, look.skyTop + mp.y * look.bandH, u, strength);
    } else {
      // The sun has a real sky position (arcs through the south) and is drawn
      // through the same camera as the moon/stars, so it pans when you turn
      // around the world ring — turn away and it leaves view (still daytime,
      // since lighting is time-based, not direction-based).
      const look = currentSkyLook(W, groundTopY);
      const sunAlt = Math.sin(clamp01(path) * Math.PI) * 55; // rises and sets
      const sunAz = lerp(120, 240, clamp01(path));           // ESE -> S -> WSW
      const sp = projectSkyCamera(sunAlt, sunAz, look);
      if (sp.visible) {
        const x = sp.x * W;
        const y = look.skyTop + sp.y * look.bandH;
        sunScreenX = x;
        sunScreenY = y;
        drawSunBurst(x, y, u, strength, atmosphere.twilight);
        drawSun(x, y, u, strength, atmosphere.twilight);
      } else {
        sunScreenX = null;
        sunScreenY = null;
      }
    }
    ctx.restore();
  }

  // A round pixel moon: soft glow halo, a shaded edge for a gibbous look, and a
  // few craters. Crisp pixels rather than the old rough block blob.
  function drawMoon(x, y, u, strength) {
    const r = 6;
    const glow = ctx.createRadialGradient(x, y, r * u * 0.5, x, y, (r + 4) * u);
    glow.addColorStop(0, `rgba(206,217,242,${0.30 * strength})`);
    glow.addColorStop(1, 'rgba(206,217,242,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x - (r + 4) * u, y - (r + 4) * u, (r + 4) * 2 * u, (r + 4) * 2 * u);

    for (let gy = -r; gy <= r; gy++) {
      for (let gx = -r; gx <= r; gx++) {
        if (gx * gx + gy * gy > r * r + r * 0.5) continue;
        const lit = gx > -r * 0.4; // shade the left edge -> gibbous
        ctx.globalAlpha = strength * (lit ? 0.96 : 0.55);
        ctx.fillStyle = lit ? '#eef1e8' : '#9aa3bd';
        ctx.fillRect(Math.round(x + gx * u - u / 2), Math.round(y + gy * u - u / 2), u, u);
      }
    }
    ctx.globalAlpha = strength * 0.45;
    ctx.fillStyle = '#c4c8d6';
    for (const [cx, cy, cw, ch] of [[1, -2, 1, 1], [2, 1, 2, 2], [-1, 2, 1, 1], [-2, -1, 1, 1]]) {
      ctx.fillRect(Math.round(x + cx * u - u / 2), Math.round(y + cy * u - u / 2), cw * u, ch * u);
    }
  }

  // Warm sun disk with a radial glow. When the sun is low (dawn/dusk, warm > 0)
  // the glow swells and shifts toward ember orange for a golden-hour feel.
  function drawSun(x, y, u, strength, warm = 0) {
    const core = mixColor('#ffd36a', '#ff9a4d', warm);
    const edge = mixColor('#ffba5a', '#ff7048', warm);
    const radius = u * (9 + warm * 8);
    const glow = ctx.createRadialGradient(x, y, u, x, y, radius);
    glow.addColorStop(0, withAlpha(core, 0.5 * strength * (1 + warm * 0.4)));
    glow.addColorStop(0.5, withAlpha(edge, 0.18 * strength));
    glow.addColorStop(1, withAlpha(edge, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    ctx.globalAlpha = 0.92 * strength;
    ctx.fillStyle = core;
    const r = 4;
    for (let gy = -r; gy <= r; gy++)
      for (let gx = -r; gx <= r; gx++)
        if (gx * gx + gy * gy <= r * r + r * 0.5)
          ctx.fillRect(Math.round(x + gx * u - u / 2), Math.round(y + gy * u - u / 2), u, u);
  }

  // Layered, parallax cloud field driven by the weather signal (cloudCoverAt).
  // Three depths — high wispy cirrus, mid-level cumulus, big near-horizon
  // cumulus — each holding a fixed pool of seeded slots. Every slot has its own
  // size (skewed small with a heavy tail, so most are puffs and a few are large
  // sweeping banks) and its own appearance threshold, so as cover rises slots
  // fade in: clear sky → scattered → heavy overcast with overlapping masses.
  // Clouds are shaded by the live light (white by day, warm-rimmed at dawn/dusk,
  // dim blue at night).
  function drawClouds(W, groundTopY, now, atmosphere) {
    const skyH = Math.max(60, groundTopY);
    const pal = cloudPalette(atmosphere);
    const nightDim = lerp(1, 0.4, atmosphere.night);
    const cover = cloudCoverOverride != null ? cloudCoverOverride : cloudCoverAt(now);
    const scl = W / 1280;
    // Wide wrap margin so even the biggest bank is fully offscreen at the seam.
    const margin = Math.round(640 * scl);
    const span = W + margin * 2;
    const layers = [
      { type: 'cirrus', slots: 9, baseU: Math.max(2, Math.round(3 * scl)), yMin: 0.08, yMax: 0.30, speed: 0.0016, alpha: 0.5, depth: 0.55 },
      { type: 'cumulus', slots: 8, baseU: Math.max(2, Math.round(4 * scl)), yMin: 0.24, yMax: 0.46, speed: 0.0040, alpha: 0.85, depth: 0.8 },
      { type: 'cumulus', slots: 7, baseU: Math.max(3, Math.round(6 * scl)), yMin: 0.50, yMax: 0.76, speed: 0.0072, alpha: 0.95, depth: 1.05 },
    ];
    // Clouds drift with your facing around the ring (turn right → clouds slide
    // left), with nearer layers parallaxing more than high cirrus. Wraps over
    // `span` like their wind drift, so the seam stays invisible.
    const azPxPerDeg = W / 110; // ~one sky FOV across the band

    ctx.save();
    layers.forEach((layer, li) => {
      const azShift = worldAzOffset * azPxPerDeg * layer.depth;
      for (let i = 0; i < layer.slots; i++) {
        // Soft fade-in as the weather thickens past this slot's threshold.
        const vis = hashInt(li * 9173 + i * 131 + 17);
        const appear = smoothstep(clamp01((cover - vis) / 0.14));
        if (appear <= 0.01) continue;
        const jx = hashInt(li * 911 + i * 53 + 7);
        const jy = hashInt(li * 271 + i * 97 + 31);
        const sizeRoll = hashInt(li * 613 + i * 419 + 89);
        // Size distribution: heavy tail -> rare large sweeping masses.
        const scale = layer.type === 'cirrus'
          ? 0.7 + sizeRoll * 1.7
          : 0.6 + Math.pow(sizeRoll, 2.0) * 1.7;
        const baseX = ((i + 0.5) / layer.slots + (jx - 0.5) / layer.slots) * span;
        const cx = ((baseX + now * layer.speed - azShift) % span + span) % span - margin;
        const cy = skyH * lerp(layer.yMin, layer.yMax, jy);
        if (cy <= 0) continue;
        const alpha = layer.alpha * nightDim * appear;
        const seed = li * 1313 + i * 877 + 41;
        if (layer.type === 'cirrus') {
          drawCirrus(cx, cy, Math.round((14 + jx * 18) * scale), layer.baseU, pal.hi, alpha, seed);
        } else {
          const u = Math.max(2, Math.round(layer.baseU * scale));
          const lumps = clamp(Math.round(3 + (scale - 0.6) * 2.2), 3, 7);
          const shape = buildCloudShape(seed, lumps);
          // Slightly darken raining clouds — pass a modified palette copy.
          const rainKey = li * 100 + i;
          const rainSeed = hashInt(rainKey * 13 + 99);
          const isRaining = li === 2 && scale > 1.0 && atmosphere.day > 0.15 && rainSeed > 0.55;
          let rainFade = 0;
          if (isRaining) {
            const cyclePeriod = 90000;
            const rainOnFrac = 0.38;
            const cyclePhase = (now % cyclePeriod) / cyclePeriod;
            const adjustedPhase = (cyclePhase + rainSeed) % 1;
            if (adjustedPhase < rainOnFrac) {
              rainFade = Math.min(adjustedPhase / 0.04, 1) * Math.min((rainOnFrac - adjustedPhase) / 0.04, 1);
            }
          }
          const drawPal = rainFade > 0.01 ? {
            hi: mixColor(pal.hi, '#8898aa', rainFade * 0.22),
            body: mixColor(pal.body, '#6a7a8e', rainFade * 0.25),
            sh: mixColor(pal.sh, '#4a5a6e', rainFade * 0.18),
            rim: pal.rim,
            warm: pal.warm,
          } : pal;
          drawCumulus(shape, cx, cy, u, drawPal, alpha);
          if (rainFade > 0.01) {
            const cloudWidthPx = shape.wUnits * u;
            drawCloudRain(cx + cloudWidthPx * 0.5, cy, cloudWidthPx, now, rainFade * alpha * 0.85, skyH);
          }
        }
      }
    });
    ctx.restore();
  }

  // A lumpy cumulus from per-column heights: shaded base + body, a sunlit crown,
  // and a warm top rim at golden hour. Pure blocks (pixel-art consistent).
  function drawCumulus(shape, x, baseY, u, pal, alpha) {
    const { tops, wUnits } = shape;
    for (let gx = 0; gx < wUnits; gx++) {
      const top = tops[gx];
      if (top <= 0) continue;
      const colX = Math.round(x + gx * u);
      for (let k = 0; k < top; k++) {
        const frac = top <= 1 ? 1 : k / (top - 1); // 0 = flat bottom, 1 = crown
        let color = pal.body;
        if (frac >= 0.6) color = pal.hi;
        else if (frac <= 0.28) color = pal.sh;
        if (k === 0) color = pal.sh; // grounded contact shadow
        if (k === top - 1 && pal.warm > 0.15) color = pal.rim;
        ctx.globalAlpha = alpha;
        ctx.fillStyle = color;
        ctx.fillRect(colX, Math.round(baseY - (k + 1) * u), u, u);
      }
    }
  }

  // Thin, wispy high cirrus: broken dashes with a gentle wave and varied alpha.
  function drawCirrus(x, y, lenUnits, u, color, alpha, seed) {
    const rng = mulberry32((seed >>> 0) || 1);
    ctx.fillStyle = color;
    for (let gx = 0; gx < lenUnits; ) {
      const dash = 2 + Math.floor(rng() * 5);
      const gap = 1 + Math.floor(rng() * 3);
      const yo = Math.round(Math.sin(gx * 0.5) * 1) + (rng() < 0.3 ? 1 : 0);
      ctx.globalAlpha = alpha * (0.45 + rng() * 0.55);
      ctx.fillRect(Math.round(x + gx * u), Math.round(y + yo * u), dash * u, u);
      gx += dash + gap;
    }
  }

  function updateSkyPhase(now) {
    const livePhase = skyPhaseAt(now);
    if (skyMode === 'manual') {
      displayedSkyPhase = manualSkyPhase ?? displayedSkyPhase ?? livePhase;
      return displayedSkyPhase;
    }
    if (skyMode === 'resuming' && skyResume) {
      const t = clamp01((now - skyResume.startedAt) / SKY_RESUME_MS);
      const ease = smoothstep(t);
      skyAzOffset = lerp(skyResume.az, 0, ease);
      skyAltOffset = lerp(skyResume.alt, 0, ease);
      // Lerp toward the phase that was live when resume started (fixed endpoint),
      // not the ever-advancing livePhase. This makes the animation duration and
      // speed independent of how far the sky was dragged — the smoothstep curve
      // always takes exactly SKY_RESUME_MS regardless of angular distance.
      displayedSkyPhase = lerpCircularPhase(skyResume.phase, skyResume.targetPhase, ease);
      if (t >= 1) {
        skyMode = 'auto';
        skyResume = null;
        manualSkyPhase = null;
        skyAzOffset = 0;
        skyAltOffset = 0;
        displayedSkyPhase = livePhase; // snap to current live position (minimal drift)
      }
      return displayedSkyPhase;
    }
    displayedSkyPhase = livePhase;
    return displayedSkyPhase;
  }

  // Full-screen wash drawn on top of the scene: cool multiply at night, warm
  // overlay at golden hour (rosy at dawn, ember at dusk).
  function drawTint(W, H, atmosphere) {
    if (atmosphere.night <= 0.02 && atmosphere.twilight <= 0.02) return;
    ctx.save();
    if (atmosphere.night > 0.02) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgba(42,54,92,${atmosphere.night * 0.36})`;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.globalCompositeOperation = 'source-over';
    if (atmosphere.dawn > 0.02) {
      ctx.fillStyle = `rgba(255,150,170,${atmosphere.dawn * 0.10})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (atmosphere.dusk > 0.02) {
      ctx.fillStyle = `rgba(255,120,60,${atmosphere.dusk * 0.12})`;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.restore();
  }

  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
  // ENHANCED DAYTIME SKY — tick + draw functions
  // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

  // Advance all animated daytime sky systems. Called at the top of drawBackdrop
  // so we have W and groundTopY available. Uses lastFrameDt (stored by update).
  function tickSkyAnimations(now, dt, W, groundTopY, atmosphere) {
    const dayStr = atmosphere.day;
    const skyH = Math.max(60, groundTopY);

    // sunRaySeedPhase is intentionally not incremented — rays stay fixed.

    // ── Wind streaks ─────────────────────────────────────────────────────────
    if (dayStr > 0.05 && now >= nextWindAt && windStreaks.length < 5) {
      windStreaks.push({
        x: -180,
        y: 16 + Math.random() * skyH * 0.82,
        len: 55 + Math.random() * 160,
        alpha: 0.04 + Math.random() * 0.08,
        speed: 340 + Math.random() * 420,
        age: 0,
        life: 550 + Math.random() * 650,
      });
      nextWindAt = now + 2200 + Math.random() * 7500;
    }
    for (let i = windStreaks.length - 1; i >= 0; i--) {
      const s = windStreaks[i];
      s.x += s.speed * dt / 1000;
      s.age += dt;
      if (s.age >= s.life || s.x > W + 250) windStreaks.splice(i, 1);
    }

    // ── Bird formations ───────────────────────────────────────────────────────
    // Spawn every ~1.7–3 min during daytime.
    if (dayStr > 0.15 && now >= nextBirdAt && birdFormations.length < 3) {
      const count = 3 + Math.floor(Math.random() * 5);
      const goRight = Math.random() > 0.5;
      const speed = (60 + Math.random() * 55) * (goRight ? 1 : -1);
      const altitude = 0.06 + Math.random() * 0.30;
      const birds = [];
      for (let i = 0; i < count; i++) {
        const row = i === 0 ? 0 : Math.ceil(i / 2);
        const side = i === 0 ? 0 : (i % 2 === 1 ? 1 : -1);
        birds.push({
          ox: (goRight ? -1 : 1) * row * 13,
          oy: row * 6 + Math.abs(side) * 2,
          phaseOff: i * 0.5,
        });
      }
      birdFormations.push({
        birds,
        leadX: goRight ? -60 : W + 60,
        altitude,
        speed,
        flap: 0,
        flapTimer: 115,
      });
      nextBirdAt = now + 100000 + Math.random() * 80000;
    }
    for (let i = birdFormations.length - 1; i >= 0; i--) {
      const f = birdFormations[i];
      f.leadX += f.speed * dt / 1000;
      f.flapTimer -= dt;
      if (f.flapTimer <= 0) {
        f.flap = 1 - f.flap;
        f.flapTimer = 95 + Math.random() * 105;
      }
      const off = f.speed > 0 ? f.leadX > W + 110 : f.leadX < -110;
      if (off) birdFormations.splice(i, 1);
    }

    // ── Insects ───────────────────────────────────────────────────────────────
    if (dayStr > 0.2 && now >= nextInsectAt && skyInsects.length < 4) {
      skyInsects.push({
        x: Math.random() * W,
        y: skyH * (0.70 + Math.random() * 0.24),
        vx: (Math.random() * 2 - 1) * 105,
        vy: (Math.random() * 2 - 1) * 48,
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleAmp: 16 + Math.random() * 30,
        age: 0,
        life: 1100 + Math.random() * 1900,
      });
      nextInsectAt = now + 9000 + Math.random() * 26000;
    }
    for (let i = skyInsects.length - 1; i >= 0; i--) {
      const ins = skyInsects[i];
      ins.age += dt;
      ins.x += ins.vx * dt / 1000;
      ins.y += (ins.vy + Math.sin(ins.age * 0.013 + ins.wobblePhase) * ins.wobbleAmp * 0.07) * dt / 1000;
      if (ins.age >= ins.life || ins.x < -12 || ins.x > W + 12) {
        skyInsects.splice(i, 1);
      }
    }
  }

  // Soft pulsing halo drawn behind the sun disk — extra warmth at midday.
  function drawSunBurst(x, y, u, strength, warm) {
    if (strength < 0.12) return;
    const pulse = 0.88 + 0.12 * Math.sin(lastNow * 0.0007);
    const burstR = u * (22 + warm * 14) * pulse;
    const haloColor = warm > 0.3 ? [255, 195, 100] : [255, 242, 195];
    const halo = ctx.createRadialGradient(x, y, u * 2.5, x, y, burstR);
    halo.addColorStop(0, `rgba(${haloColor},${0.13 * strength * pulse})`);
    halo.addColorStop(0.45, `rgba(${haloColor},${0.05 * strength})`);
    halo.addColorStop(1, `rgba(${haloColor},0)`);
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.fillStyle = halo;
    ctx.fillRect(x - burstR, y - burstR, burstR * 2, burstR * 2);
    ctx.restore();
  }

  // God rays (crepuscular rays) from the sun position, visible when there is
  // some cloud cover to cast shadows through. Drawn as tapered triangles with
  // a gentle fade-to-transparent from the sun outward.
  function drawSunRays(W, groundTopY, atmosphere, now) {
    if (atmosphere.day <= 0.12) return;
    const cover = cloudCoverOverride != null ? cloudCoverOverride : cloudCoverAt(now);
    if (cover < 0.08) return;
    const maxAlpha = atmosphere.day * Math.min(1, cover * 4.5) * 0.20;
    if (maxAlpha < 0.015) return;
    // No rays when the sun itself is off-screen (turned away from it).
    if (sunScreenX == null) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, groundTopY);
    ctx.clip();

    const sx = sunScreenX;
    const sy = sunScreenY;
    const numRays = 9;
    const seedOff = sunRaySeedPhase * Math.PI * 2;
    const pulse = 0.84 + 0.16 * Math.sin(now * 0.00055);

    for (let i = 0; i < numRays; i++) {
      const angle = (i / numRays) * Math.PI * 2 + seedOff;
      const lenFrac = 0.48 + 0.32 * hashInt(i * 37 + Math.floor(sunRaySeedPhase * 8) * 53);
      const rayLen = W * lenFrac;
      const ex = sx + Math.cos(angle) * rayLen;
      const ey = sy + Math.sin(angle) * rayLen;

      const rawA = hashInt(i * 71 + 3);
      const rayAlpha = maxAlpha * pulse * (0.35 + 0.65 * rawA);
      if (rayAlpha < 0.01) continue;

      const perp = angle + Math.PI / 2;
      const halfW = 4 + hashInt(i * 53 + 17) * 9;

      ctx.beginPath();
      ctx.moveTo(sx + Math.cos(perp) * halfW, sy + Math.sin(perp) * halfW);
      ctx.lineTo(ex, ey);
      ctx.lineTo(sx - Math.cos(perp) * halfW, sy - Math.sin(perp) * halfW);
      ctx.closePath();
      ctx.fillStyle = `rgba(255,242,178,${rayAlpha})`;
      ctx.globalAlpha = 1;
      ctx.fill();
    }
    ctx.restore();
  }

  // Gentle rain streaks falling from the base of a single cloud slot.
  // Fully procedural — driven by `now` so no mutable per-cloud state needed.
  function drawCloudRain(cx, cloudBaseY, cloudWidthPx, now, rainAlpha, skyH) {
    if (rainAlpha < 0.01) return;
    ctx.save();
    // Clip rain to a box below the cloud so it doesn't bleed sideways.
    ctx.beginPath();
    ctx.rect(cx - cloudWidthPx * 0.55, cloudBaseY, cloudWidthPx * 1.1, Math.min(60, skyH - cloudBaseY));
    ctx.clip();
    ctx.strokeStyle = '#b8cce0';
    ctx.lineWidth = 1;
    const numDrops = 12;
    for (let d = 0; d < numDrops; d++) {
      const dSeed = hashInt(d * 113 + 7);
      const dSeed2 = hashInt(d * 113 + 29);
      const dx = (dSeed - 0.5) * cloudWidthPx * 0.88;
      const fallMs = 1700 + dSeed2 * 900;
      const phase = (dSeed * 0.7 + now / fallMs) % 1;
      const dropY = cloudBaseY + phase * 52;
      const alpha = rainAlpha * (1 - phase * 0.45) * 0.55;
      if (alpha < 0.01) continue;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(cx + dx, dropY);
      ctx.lineTo(cx + dx + 0.8, dropY + 5);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Thin horizontal speed-lines that whoosh across the sky. Very fast, very
  // low opacity — just enough to suggest wind without being distracting.
  function drawWindStreaks(W, groundTopY, atmosphere) {
    if (atmosphere.day <= 0.05 || windStreaks.length === 0) return;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, W, groundTopY);
    ctx.clip();
    ctx.strokeStyle = '#ffffff';
    for (const s of windStreaks) {
      const t = s.age / s.life;
      const fade = Math.min(t * 6, 1) * Math.min((1 - t) * 6, 1);
      const a = s.alpha * fade * atmosphere.day;
      if (a < 0.005) continue;
      ctx.globalAlpha = a;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(s.x), Math.round(s.y));
      ctx.lineTo(Math.round(s.x + s.len), Math.round(s.y));
      ctx.stroke();
      // Shorter, dimmer echo line adds feather effect.
      ctx.globalAlpha = a * 0.35;
      ctx.beginPath();
      ctx.moveTo(Math.round(s.x + s.len * 0.12), Math.round(s.y + 2));
      ctx.lineTo(Math.round(s.x + s.len * 0.68), Math.round(s.y + 2));
      ctx.stroke();
    }
    ctx.restore();
  }

  // V-formation of tiny birds flying across the sky. Each bird is a 5px
  // pixel-art silhouette: a body dot flanked by two wing pixels that alternate
  // up/down for a two-frame flap animation.
  function drawBirdFormations(W, groundTopY, atmosphere) {
    if (atmosphere.day <= 0.05 || birdFormations.length === 0) return;
    const skyH = Math.max(60, groundTopY);
    ctx.save();
    ctx.fillStyle = '#283826';
    for (const f of birdFormations) {
      const leadY = skyH * f.altitude;
      ctx.globalAlpha = atmosphere.day * 0.72;
      const wingDip = f.flap === 0 ? -1 : 1; // wings up or down
      for (const b of f.birds) {
        const bx = Math.round(f.leadX + b.ox);
        const by = Math.round(leadY + b.oy);
        // Left tip
        ctx.fillRect(bx - 3, by + wingDip, 1, 1);
        // Left inner
        ctx.fillRect(bx - 1, by, 1, 1);
        // Body
        ctx.fillRect(bx,     by, 1, 1);
        // Right inner
        ctx.fillRect(bx + 1, by, 1, 1);
        // Right tip
        ctx.fillRect(bx + 3, by + wingDip, 1, 1);
      }
    }
    ctx.restore();
  }

  // Small insects near the top of the tree canopy — erratic, fast, 3px.
  function drawSkyInsects(W, groundTopY, atmosphere) {
    if (atmosphere.day <= 0.10 || skyInsects.length === 0) return;
    ctx.save();
    ctx.fillStyle = '#1e2e1c';
    for (const ins of skyInsects) {
      const t = ins.age / ins.life;
      const alpha = atmosphere.day * 0.45 * Math.min(t * 7, 1) * Math.min((1 - t) * 9, 1);
      if (alpha < 0.01) continue;
      ctx.globalAlpha = alpha;
      const x = Math.round(ins.x);
      const y = Math.round(ins.y);
      ctx.fillRect(x,     y, 2, 1); // body
      ctx.fillRect(x - 1, y, 1, 1); // left wing
      ctx.fillRect(x + 2, y, 1, 1); // right wing
    }
    ctx.restore();
  }

  // ---- setters / interaction (called from renderer.js, which proxies the page) --
  function setStarCatalog(catalog) { starCatalog = catalog; }
  function setStarLabels(on) { showStarLabels = !!on; }
  function setConstellationCatalog(catalog) { constellationCatalog = catalog; }
  function setShowConstellationLines(on) { showConstellationLines = !!on; }
  function setShowConstellationNames(on) { showConstellationNames = !!on; }
  function setMessierCatalog(catalog) { messierCatalog = catalog; }
  function setShowMessier(on) { showMessier = !!on; }
  // Dev-only: force the lighting phase in [0,1) (0.25 = noon, 0.75 = midnight),
  // or null to resume the real day/night clock.
  function setDayNightPhase(phase) {
    dayNightOverrideMs = phase == null ? null : (((phase % 1) + 1) % 1) * DAY_NIGHT_CYCLE_MS;
  }
  // Dev-only: force cloud cover in [0,1] (0 = clear, 1 = overcast), or null to
  // resume the drifting weather signal.
  function setCloudCoverOverride(cover) {
    cloudCoverOverride = cover == null ? null : clamp01(cover);
  }
  // Compatibility hook for older callers; the big-sky fitted camera is always on.
  function setStargaze(on) {
    skyPanTarget = 1;
  }
  function setSkyZoom(zoom) {
    skyZoom = clamp(Number.isFinite(zoom) ? zoom : 1, 1, 6);
  }
  // Aim the sky to match the player's facing around the world ring. Driven by
  // the land-turn drag; one full loop of the ring = one full 360° turn.
  function setWorldAzimuth(deg) {
    worldAzOffset = (((Number.isFinite(deg) ? deg : 0) % 360) + 360) % 360;
  }
  function beginSkyInteraction() {
    manualSkyPhase = displayedSkyPhase ?? skyPhaseAt(lastNow || 0);
    skyMode = 'manual';
    skyResume = null;
  }
  function resumeSkyAutomation() {
    if (skyMode === 'auto' && Math.abs(skyAzOffset) < 0.001 && Math.abs(skyAltOffset) < 0.001) return;
    skyMode = 'resuming';
    const nowPhase = skyPhaseAt(lastNow || 0);
    skyResume = {
      startedAt: lastNow || 0,
      az: skyAzOffset,
      alt: skyAltOffset,
      phase: displayedSkyPhase ?? nowPhase,
      // Capture the live phase RIGHT NOW as the fixed animation target. The easing
      // curve will interpolate from the manual position to this snapshot over
      // SKY_RESUME_MS, keeping speed constant regardless of angular distance.
      targetPhase: nowPhase,
    };
  }
  // Drag the sky: dxPx turns the view around the horizon, dyPx tilts it up/down.
  // Pixel deltas convert to degrees via the field of view (same scale on both
  // axes, so dragging feels 1:1). lookAlt is clamped near the zenith/horizon.
  function panSky(dxPx, dyPx, W) {
    if (skyMode !== 'manual') beginSkyInteraction();
    const degPerPx = (STAR_VIEW.fovDeg / skyZoom) / Math.max(1, W);
    skyAzOffset = (((skyAzOffset - dxPx * degPerPx) % 360) + 360) % 360;
    skyAltOffset = Math.max(-95 - STAR_VIEW.lookAlt, Math.min(95 - STAR_VIEW.lookAlt, skyAltOffset + dyPx * degPerPx));
  }

  // Find the nearest visible star to a canvas-space click point.
  // Returns { star, screenX, screenY, size } or null if nothing is close enough.
  // Threshold scales with star size so dim stars get a slightly larger hit area.
  function hitTestStar(canvasX, canvasY) {
    if (!projectedStarCache.length) return null;
    const u = projectedStarU;
    let best = null, bestDist = Infinity;
    for (const { s, x, y, size } of projectedStarCache) {
      // Larger hit target for dimmer/smaller stars — they're harder to click precisely.
      const threshold = Math.max(size * 1.5 + u * 3, u * 7);
      const d = Math.hypot(canvasX - x, canvasY - y);
      if (d <= threshold && d < bestDist) {
        bestDist = d;
        best = { star: s, screenX: x, screenY: y, size };
      }
    }
    return best;
  }

  // Find the Messier object under a canvas-space point (for hover tooltips +
  // click-to-research). Returns the catalog object or null. Uses the radius the
  // object was drawn at, with a small floor so tiny objects stay clickable.
  function getMessierAt(canvasX, canvasY) {
    if (!projectedMessierCache.length) return null;
    let best = null, bestDist = Infinity;
    for (const { o, x, y, radius } of projectedMessierCache) {
      const threshold = Math.max(radius, 10);
      const d = Math.hypot(canvasX - x, canvasY - y);
      if (d <= threshold && d < bestDist) {
        bestDist = d;
        best = o;
      }
    }
    return best;
  }

  return {
    update,
    drawBackdrop,
    drawTint,
    setStarCatalog, setStarLabels, setConstellationCatalog, setShowConstellationLines, setShowConstellationNames,
    setMessierCatalog, setShowMessier,
    setDayNightPhase, setCloudCoverOverride, setStargaze, setSkyZoom,
    beginSkyInteraction, resumeSkyAutomation, panSky, setWorldAzimuth,
    hitTestStar, getMessierAt,
  };
}
