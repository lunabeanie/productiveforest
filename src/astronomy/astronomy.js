// Astronomy — pure celestial-sphere model + quiz seam.
//
// PURE: no DOM, no chrome.*, no Canvas, no Date, no network. Just data and
// deterministic math, so it can be unit-tested in plain Node like src/core/*
// and src/eartraining/eartraining.js. The page owns the canvas star-map and the
// quiz UI; this module owns the catalog, the coordinate math, and (later) the
// prompt/grade logic — mirroring how eartraining.js relates to newtab.js.
//
// THE MODEL (why this stays simple):
//   - Stars sit at fixed positions on the celestial sphere: right ascension
//     (RA, like longitude) and declination (Dec, like latitude). This catalog
//     never changes.
//   - What changes your view is only (1) your LATITUDE and (2) TIME, and time
//     does nothing but SPIN the sphere. So we drop real clocks entirely and
//     expose the spin as `lst` (local sidereal time, in degrees) — a free
//     control: a slider, a slow auto-rotate, or "animate to a target". No Date,
//     no geolocation, no compass. The result is physically correct for the
//     chosen latitude at *some* moment — just not "right now".

import { mulberry32 } from '../core/rng.js';

// ---- small math helpers ----------------------------------------------------
const DEG = Math.PI / 180;
const rad = (d) => d * DEG;
const deg = (r) => r / DEG;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const norm360 = (d) => ((d % 360) + 360) % 360;

// ---- viewing locations: just a few latitudes --------------------------------
// Longitude is irrelevant here (it only shifts the clock, which we've dropped),
// so "where you view from" is purely a latitude choice.
export const LATITUDE_PRESETS = [
  { name: 'North Pole',        latitude:  90 },
  { name: 'Mid-North (~40°N)', latitude:  40 }, // US / Europe / Japan
  { name: 'Equator',           latitude:   0 },
  { name: 'Mid-South (~33°S)', latitude: -33 }, // Sydney / Santiago / Cape Town
  { name: 'South Pole',        latitude: -90 },
];

// ---- a tiny starter catalog: the Big Dipper (asterism in Ursa Major) --------
// RA/Dec in degrees (J2000). `mag` = brightness (smaller = brighter). This is
// the stand-in dataset; a real build swaps in a trimmed naked-eye catalog JSON
// with this same shape.
export const BIG_DIPPER = {
  name: 'Big Dipper',
  stars: [
    { id: 'dubhe',   name: 'Dubhe',   ra: 165.93, dec: 61.75, mag: 1.79 },
    { id: 'merak',   name: 'Merak',   ra: 165.46, dec: 56.38, mag: 2.37 },
    { id: 'phecda',  name: 'Phecda',  ra: 178.46, dec: 53.69, mag: 2.44 },
    { id: 'megrez',  name: 'Megrez',  ra: 183.86, dec: 57.03, mag: 3.31 },
    { id: 'alioth',  name: 'Alioth',  ra: 193.51, dec: 55.96, mag: 1.77 },
    { id: 'mizar',   name: 'Mizar',   ra: 200.98, dec: 54.92, mag: 2.04 },
    { id: 'alkaid',  name: 'Alkaid',  ra: 206.88, dec: 49.31, mag: 1.86 },
  ],
  // Asterism lines, as pairs of star ids (bowl, then handle).
  lines: [
    ['dubhe', 'merak'], ['merak', 'phecda'], ['phecda', 'megrez'], ['megrez', 'dubhe'],
    ['megrez', 'alioth'], ['alioth', 'mizar'], ['mizar', 'alkaid'],
  ],
};

// ---- the engine: where does a star appear in the sky? -----------------------
// Convert a star's fixed sphere position (ra, dec) into what an observer at
// `latitude` sees at spin `lst`: altitude (degrees above the horizon, negative =
// below / not visible) and azimuth (compass bearing, 0=N, 90=E, 180=S, 270=W).
// Pure trig — the whole "physics" of the feature lives in these ~10 lines.
export function equatorialToHorizontal(ra, dec, latitude, lst) {
  const H = rad(norm360(lst - ra)); // hour angle: how far past the meridian
  const phi = rad(latitude);
  const d = rad(dec);

  const sinAlt = Math.sin(d) * Math.sin(phi) + Math.cos(d) * Math.cos(phi) * Math.cos(H);
  const altitude = Math.asin(clamp(sinAlt, -1, 1));

  const denom = Math.cos(altitude) * Math.cos(phi);
  let azimuth;
  if (Math.abs(denom) < 1e-9) {
    azimuth = 0; // degenerate at the poles / exact zenith; bearing is undefined
  } else {
    const cosAz = clamp((Math.sin(d) - Math.sin(altitude) * Math.sin(phi)) / denom, -1, 1);
    azimuth = Math.acos(cosAz);          // 0..π, measured from North
    if (Math.sin(H) > 0) azimuth = 2 * Math.PI - azimuth; // flip to the east side
  }
  return { altitude: deg(altitude), azimuth: deg(azimuth) };
}

// ---- the projection: sky position -> flat canvas ----------------------------
// A "looking up at the dome" projection. Zenith (straight up) is the centre;
// the horizon is the rim of a unit circle. Returns x/y in [-1, 1] plus whether
// the point is above the horizon. North is up; East is to the LEFT, because when
// you tip your head back to look up, the map mirrors left-right vs a ground map.
// The renderer scales the unit circle to pixels.
export function projectDome(altitude, azimuth) {
  const visible = altitude >= 0;
  const r = clamp((90 - altitude) / 90, 0, 1); // 0 at zenith, 1 at horizon
  const a = rad(azimuth);
  return {
    x: -r * Math.sin(a), // East to the left (looking-up mirror)
    y: -r * Math.cos(a), // North up
    r,
    visible,
  };
}

// ---- horizon projection: for a landscape / side-view sky band ---------------
// The dome projection above is for "looking straight up". A side-view scene (the
// forest) instead shows a strip of sky above the horizon, looking toward a
// compass bearing `lookAz` (default due south, ideal for northern latitudes)
// across a horizontal field of view `fovDeg`. Returns x in [0,1] left->right and
// y in [0,1] where 0 = horizon and 1 = zenith, plus whether the star is both
// above the horizon AND inside the visible FOV window.
export function projectHorizon(altitude, azimuth, { lookAz = 180, fovDeg = 200 } = {}) {
  const rel = ((azimuth - lookAz + 540) % 360) - 180; // -180..180 from screen centre
  const visible = altitude >= 0 && Math.abs(rel) <= fovDeg / 2;
  return {
    x: 0.5 + rel / fovDeg,         // 0..1 across the band
    y: clamp(altitude / 90, 0, 1), // 0 = horizon, 1 = straight up
    visible,
  };
}

// 3D rectilinear (gnomonic) sky camera. Looking toward (lookAz, lookAlt) with a
// horizontal field of view `fovDeg`, project a star's (alt, az) to normalised
// screen coords: x,y in [0,1] (x left->right, y top->bottom). `aspect` is the
// viewport height/width so the vertical FOV scales correctly. `visible` = inside
// the frustum and in front of the camera. Unlike projectHorizon's fixed band,
// this can aim anywhere — including straight up — so you can pan the whole sky.
export function projectSkyCamera(alt, az, { lookAz = 180, lookAlt = 35, fovDeg = 110, aspect = 0.5 } = {}) {
  const vec = (a, A) => { const h = rad(a), r = rad(A); const c = Math.cos(h); return [c * Math.sin(r), c * Math.cos(r), Math.sin(h)]; };
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
  const f = vec(lookAlt, lookAz);                 // forward (look direction)
  let right = cross(f, [0, 0, 1]);                // = world-up cross, points "east of view"
  const rl = Math.hypot(right[0], right[1], right[2]);
  right = rl < 1e-6 ? [1, 0, 0] : right.map((c) => c / rl);
  const up = cross(right, f);                     // view up
  const v = vec(alt, az);
  const depth = dot(v, f);
  if (depth <= 1e-4) return { x: 0.5, y: 0.5, visible: false }; // behind the camera
  const halfW = Math.tan(rad(fovDeg / 2));
  const halfH = halfW * aspect;
  const nx = (dot(v, right) / depth) / halfW;     // -1..1
  const ny = (dot(v, up) / depth) / halfH;        // -1..1 (up positive)
  return { x: 0.5 + nx / 2, y: 0.5 - ny / 2, visible: Math.abs(nx) <= 1 && Math.abs(ny) <= 1 };
}

// ---- deep-sky procedural generation (Phase 2) -------------------------------
// Generate a star-cloud point pattern for a cluster, deterministically from a
// seed (so each Messier object looks unique but stable run-to-run). Points are
// normalised to the unit disk (x,y in roughly [-1,1]); the renderer scales them
// to the object's on-screen size. `b` is brightness 0..1, `size` a pixel mult.
//   - 'globular' clusters: many stars, concentrated toward the centre.
//   - 'open' clusters: fewer, brighter stars, loosely scattered over the area.
export function generateCluster(seed, kind) {
  const rng = mulberry32((seed >>> 0) || 1);
  const pts = [];
  if (kind === 'open') {
    const n = 12 + Math.floor(rng() * 16); // 12..27 loose, bright stars
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()); // ~uniform over the area -> scattered
      pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, b: 0.55 + rng() * 0.45, size: rng() < 0.22 ? 2 : 1 });
    }
  } else { // globular (default)
    const n = 70 + Math.floor(rng() * 60); // 70..129 dense stars
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.pow(rng(), 1.8); // central concentration
      pts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r, b: clamp(0.3 + (1 - r) * 0.6 + rng() * 0.1, 0, 1), size: r < 0.22 ? 2 : 1 });
    }
  }
  return pts;
}

export function galaxyKindForType(type = '') {
  const t = type.toLowerCase();
  if (t.includes('starburst')) return 'starburst';
  if (t.includes('barred spiral')) return 'barred-spiral';
  if (t.includes('spiral')) return 'spiral';
  if (t.includes('lenticular')) return 'lenticular';
  if (t.includes('elliptical')) return 'elliptical';
  return 'spiral';
}

function pickGalaxyPalette(rng, kind) {
  if (kind === 'starburst') return { core: '#ffe0b3', arm: '#ffc0a8', halo: '#b6c8ff', dust: '#3a2f45' };
  if (kind === 'elliptical' || kind === 'lenticular') return { core: '#ffe7bd', arm: '#f0d8ad', halo: '#d5c39b', dust: '#3d3347' };
  const palettes = [
    { core: '#fff0c8', arm: '#c9d8ff', halo: '#92aaff', dust: '#372d46' },
    { core: '#ffe5b4', arm: '#f1c8df', halo: '#b7c8ff', dust: '#433249' },
    { core: '#f8e4b8', arm: '#dce8ff', halo: '#bed2ff', dust: '#334157' },
  ];
  return palettes[Math.floor(rng() * palettes.length)];
}

// Generate a normalized point/light pattern for a Messier galaxy. The renderer
// scales this by the object's apparent major/minor axes, so the pattern stays
// decorative while the sky footprint remains data-driven.
export function generateGalaxy(seed, type = 'Spiral galaxy', id = '') {
  const rng = mulberry32((seed >>> 0) || 1);
  const kind = galaxyKindForType(type);
  const objectId = String(id).toUpperCase();
  const profile = objectId === 'M31' || objectId === 'M104' ? 'edge-on-spiral' : kind;
  const palette = pickGalaxyPalette(rng, kind);
  const pts = [];
  const add = (x, y, b, size = 1, color = 'arm') => {
    pts.push({ x: clamp(x, -1, 1), y: clamp(y, -1, 1), b: clamp(b, 0, 1), size, color });
  };

  if (profile === 'edge-on-spiral') {
    const n = objectId === 'M31' ? 150 : 105;
    for (let i = 0; i < n; i++) {
      const x = (rng() * 2 - 1) * Math.pow(rng(), 0.28);
      const edge = Math.max(0, 1 - Math.abs(x));
      const y = (rng() * 2 - 1) * (0.10 + 0.26 * edge) * Math.pow(rng(), 1.5);
      const core = Math.abs(x) < 0.18 && Math.abs(y) < 0.12;
      add(x, y, 0.28 + edge * 0.36 + rng() * 0.25, core ? 2 : 1, core ? 'core' : 'arm');
    }
    for (let i = 0; i < 36; i++) {
      const x = (rng() * 2 - 1) * 0.9;
      add(x, (rng() - 0.5) * (0.05 + 0.05 * Math.abs(x)), 0.34 + rng() * 0.28, 1, 'dust');
    }
  } else if (kind === 'starburst') {
    const n = 90 + Math.floor(rng() * 45);
    for (let i = 0; i < n; i++) {
      const x = (rng() * 2 - 1) * Math.pow(rng(), 0.35);
      const y = (rng() * 2 - 1) * (0.12 + 0.18 * rng()) * (1 - Math.abs(x) * 0.25);
      add(x, y, 0.32 + rng() * 0.55, rng() < 0.18 ? 2 : 1, rng() < 0.22 ? 'core' : 'arm');
    }
    for (let i = 0; i < 22; i++) add((rng() * 2 - 1) * 0.8, (rng() - 0.5) * 0.08, 0.35 + rng() * 0.3, 1, 'dust');
  } else if (kind === 'elliptical' || kind === 'lenticular') {
    const n = kind === 'lenticular' ? 105 : 85;
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.pow(rng(), kind === 'lenticular' ? 1.25 : 1.65);
      const ySquash = kind === 'lenticular' ? 0.45 : 0.72;
      add(Math.cos(a) * r, Math.sin(a) * r * ySquash, 0.28 + (1 - r) * 0.55 + rng() * 0.12, r < 0.18 ? 2 : 1, r < 0.22 ? 'core' : 'arm');
    }
  } else {
    const barred = kind === 'barred-spiral';
    const arms = rng() < 0.18 ? 3 : 2;
    const n = 130 + Math.floor(rng() * 70);
    const wind = 2.2 + rng() * 1.4;
    for (let i = 0; i < n; i++) {
      const arm = Math.floor(rng() * arms);
      const r = Math.pow(rng(), 0.65);
      const base = (arm / arms) * Math.PI * 2;
      const a = base + r * wind * Math.PI + (rng() - 0.5) * (0.35 - r * 0.16);
      const jitter = (rng() - 0.5) * 0.16 * (1 - r * 0.25);
      add(Math.cos(a) * r + Math.cos(a + Math.PI / 2) * jitter, Math.sin(a) * r + Math.sin(a + Math.PI / 2) * jitter, 0.28 + (1 - r) * 0.22 + rng() * 0.42, rng() < 0.12 || r < 0.15 ? 2 : 1, r < 0.2 ? 'core' : 'arm');
    }
    if (barred) {
      for (let i = 0; i < 34; i++) add((rng() * 2 - 1) * 0.5, (rng() - 0.5) * 0.12, 0.45 + rng() * 0.35, rng() < 0.35 ? 2 : 1, 'core');
    }
    for (let i = 0; i < 28; i++) {
      const x = (rng() * 2 - 1) * 0.75;
      add(x, (rng() - 0.5) * (0.10 + 0.18 * Math.abs(x)), 0.28 + rng() * 0.22, 1, 'dust');
    }
  }

  return { kind, profile, palette, points: pts };
}

export function nebulaKindForType(type = '') {
  const t = type.toLowerCase();
  if (t.includes('planetary')) return 'planetary';
  if (t.includes('supernova remnant')) return 'remnant';
  if (t.includes('diffuse')) return 'reflection';
  if (t.includes('h ii') || t.includes('nebula')) return 'emission';
  return 'emission';
}

function nebulaProfileFor(id, kind) {
  const objectId = String(id).toUpperCase();
  if (objectId === 'M27' || objectId === 'M76') return 'dumbbell';
  if (objectId === 'M57') return 'ring';
  if (objectId === 'M97') return 'owl';
  if (objectId === 'M42' || objectId === 'M43') return 'orion';
  if (objectId === 'M20') return 'trifid';
  if (kind === 'remnant') return 'filament';
  if (kind === 'reflection') return 'reflection';
  return 'cloud';
}

function pickNebulaPalette(id, kind, profile) {
  const objectId = String(id).toUpperCase();
  if (objectId === 'M20') return { a: '#e98aa9', b: '#9fc6ff', c: '#ffe8c2', dark: '#253454' };
  if (objectId === 'M42' || objectId === 'M43') return { a: '#9fe8d5', b: '#d28bd8', c: '#fff0c4', dark: '#26304d' };
  if (objectId === 'M1') return { a: '#c08cff', b: '#ffb36f', c: '#eff0ff', dark: '#35243d' };
  if (profile === 'ring' || profile === 'owl') return { a: '#8ce8c4', b: '#9ebdff', c: '#f6f0c8', dark: '#20314a' };
  if (profile === 'dumbbell') return { a: '#88e0cf', b: '#ff9f9b', c: '#f5edc8', dark: '#263348' };
  if (kind === 'reflection') return { a: '#9bbcff', b: '#c9d9ff', c: '#f1f5ff', dark: '#243557' };
  return { a: '#ef8fa9', b: '#7fd6c5', c: '#ffe2ac', dark: '#2b314e' };
}

export function generateNebula(seed, type = 'H II region nebula', id = '') {
  const rng = mulberry32((seed >>> 0) || 1);
  const kind = nebulaKindForType(type);
  const profile = nebulaProfileFor(id, kind);
  const palette = pickNebulaPalette(id, kind, profile);
  const clouds = [];
  const stars = [];
  const addCloud = (x, y, r, b, color = 'a') => {
    clouds.push({ x: clamp(x, -1, 1), y: clamp(y, -1, 1), r: clamp(r, 0.02, 0.7), b: clamp(b, 0, 1), color });
  };
  const addStar = (x, y, b, size = 1) => {
    stars.push({ x: clamp(x, -1, 1), y: clamp(y, -1, 1), b: clamp(b, 0, 1), size });
  };

  if (profile === 'ring' || profile === 'owl') {
    const n = profile === 'owl' ? 70 : 82;
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2;
      const r = 0.46 + (rng() - 0.5) * 0.22;
      addCloud(Math.cos(a) * r, Math.sin(a) * r * 0.82, 0.035 + rng() * 0.045, 0.38 + rng() * 0.5, rng() < 0.55 ? 'a' : 'b');
    }
    addCloud(0, 0, 0.34, 0.2, 'dark');
    if (profile === 'owl') {
      addCloud(-0.22, -0.04, 0.11, 0.55, 'dark');
      addCloud(0.22, -0.04, 0.11, 0.55, 'dark');
    }
    addStar(0, 0, 0.95, 2);
  } else if (profile === 'dumbbell') {
    for (let i = 0; i < 90; i++) {
      const side = rng() < 0.5 ? -1 : 1;
      const a = rng() * Math.PI * 2;
      const r = Math.pow(rng(), 0.65) * 0.42;
      addCloud(side * (0.32 + Math.cos(a) * r * 0.55), Math.sin(a) * r, 0.035 + rng() * 0.05, 0.35 + rng() * 0.5, side < 0 ? 'a' : 'b');
    }
    addCloud(0, 0, 0.24, 0.38, 'c');
    addStar(0, 0, 0.9, 1);
  } else if (profile === 'filament') {
    for (let arm = 0; arm < 5; arm++) {
      const base = rng() * Math.PI * 2;
      for (let i = 0; i < 22; i++) {
        const t = i / 21;
        const a = base + t * (1.2 + rng() * 0.2) + Math.sin(t * Math.PI * 2) * 0.24;
        const r = 0.12 + t * (0.75 + rng() * 0.12);
        addCloud(Math.cos(a) * r, Math.sin(a) * r * 0.72, 0.022 + rng() * 0.035, 0.35 + rng() * 0.5, rng() < 0.5 ? 'a' : 'b');
      }
    }
    addCloud(0, 0, 0.22, 0.34, 'c');
  } else {
    const centres = profile === 'trifid'
      ? [[-0.28, 0.08, 'a'], [0.18, -0.1, 'b'], [0.16, 0.24, 'a']]
      : profile === 'orion'
        ? [[-0.25, 0.02, 'a'], [0.12, -0.02, 'b'], [0.2, 0.22, 'a'], [-0.04, -0.24, 'c']]
        : [[-0.22, 0.05, 'a'], [0.2, -0.08, 'b'], [0.06, 0.2, 'a']];
    for (const [cx, cy, color] of centres) {
      for (let i = 0; i < 26; i++) {
        const a = rng() * Math.PI * 2;
        const r = Math.pow(rng(), 0.6) * (0.18 + rng() * 0.28);
        addCloud(cx + Math.cos(a) * r, cy + Math.sin(a) * r * (0.55 + rng() * 0.5), 0.04 + rng() * 0.075, 0.26 + rng() * 0.45, color);
      }
    }
    if (profile === 'trifid') {
      addCloud(-0.02, 0, 0.08, 0.55, 'dark');
      addCloud(0.18, 0.16, 0.08, 0.45, 'dark');
      addCloud(-0.2, -0.12, 0.07, 0.44, 'dark');
    }
    const nStars = type.toLowerCase().includes('cluster') ? 12 : 5;
    for (let i = 0; i < nStars; i++) {
      const a = rng() * Math.PI * 2;
      const r = Math.sqrt(rng()) * 0.78;
      addStar(Math.cos(a) * r, Math.sin(a) * r * 0.7, 0.45 + rng() * 0.5, rng() < 0.2 ? 2 : 1);
    }
  }

  return { kind, profile, palette, clouds, stars };
}

// Default night-sky view the forest renderer uses: fixed mid-northern latitude,
// looking south and a bit up, with a wide field of view. lookAz/lookAlt are the
// defaults the user's drag offsets from.
export const STAR_VIEW = { latitude: 40, lookAz: 180, lookAlt: 35, fovDeg: 110 };

// Convenience: project a whole catalog for a given latitude + spin. Returns the
// stars with their screen coords, flagged by visibility (renderer hides the
// below-horizon ones, or you can show them dim for context).
export function projectCatalog(catalog, latitude, lst) {
  return catalog.stars.map((s) => {
    const { altitude, azimuth } = equatorialToHorizontal(s.ra, s.dec, latitude, lst);
    const p = projectDome(altitude, azimuth);
    return { ...s, altitude, azimuth, ...p };
  });
}

// ---- quiz seam (stub) -------------------------------------------------------
// Mirrors eartraining.js: a deterministic prompt builder with an injectable rng.
// Phase 1 quiz = "name this star". This is the seam the battler would plug into
// (same drill shape as buildPrompt / buildChordPrompt), fleshed out later.
export function buildStarPrompt(catalog, rng = Math.random) {
  const stars = catalog.stars;
  const target = stars[Math.floor(rng() * stars.length)];
  // Multiple-choice from the other star names in this catalog.
  const choices = stars.map((s) => s.name);
  return { targetId: target.id, answer: target.name, choices };
}
