// New-tab controller — a VIEWER of forest state.
//
// In the extension the service worker is the single writer: it accrues PP from
// real tracking and persists. This page loads state once, then live-updates
// via chrome.storage.onChanged (the subscribe* helpers). It never writes game
// state itself — even the debug "+PP" button is routed through the worker — so
// there's no SW-vs-tab write race.
//
// Outside the extension (the dev http preview) there is no worker, so the
// button falls back to earning locally. The render loop just paints whatever
// `state` currently is, so swapping it on every update is all we need.

import { createGameState, earn, isForestComplete, migrateGameState, prestige, grantReward, pickOnboardingChoices, pickFirstPlant, randomReward, PRESTIGE_CREATURES, UNLOCKABLE_PLANTS, PP_PER_MINUTE, DRIP_MS } from "../core/economy.js";
import {
  loadState,
  saveState,
  subscribeState,
  loadStatus,
  saveStatus,
  subscribeStatus,
  loadSession,
  saveSession,
  loadFocusSettings,
  subscribeFocusSettings,
  DEFAULT_FOCUS_SETTINGS,
  loadTaskMode,
  subscribeTaskMode,
  loadBattleParty,
  saveBattleParty,
  subscribeBattleParty,
  loadOnboarding,
  saveOnboarding,
  loadCustomSprites,
  saveCustomSprites,
  subscribeCustomSprites,
  saveFocusSettings,
  loadWhitelist,
  saveWhitelist,
  loadResearch,
  saveResearch,
  subscribeResearch,
  loadContributions,
  saveContributions,
  loadLifetime,
  saveLifetime,
} from "../adapters/storage.js";
import { createTypingPanel } from "./typing-panel.js";
import { addReadingContribution } from "../core/productivity.js";
import { ppForChars, TYPING_STEPS_PER_WORD } from "../typing/typing.js";
import { createOnboarding } from "./onboarding.js";
import { createRenderer } from "../render/renderer.js";
import {
  BATTLE_PARTY_MAX,
  BATTLE_DEFAULTS,
  idsEqual,
  normalizeBattlePartyIds as normalizePartyIds,
  withStarterBattleCreatures,
} from "../battle/battle.js";
import { createAlmanacPanel } from "./almanac-panel.js";
import { createAnimalsPanel } from "./animals-panel.js";
import { createPixelEditor } from "./pixel-editor-panel.js";
import { createSettingsPanel } from "./settings-panel.js";
import { createBattleController } from "./battle-controller.js";
import { openCreaturePopup, closeCreaturePopup } from "./creature-popup.js";
import { createEarTrainingPanel } from "./eartraining-panel.js";
import { createResearchView } from "./research-panel.js";
import {
  normalizeResearchProgress,
  busyBadgeCount,
  schemaFor,
  itemKeyFor,
  entryKey,
} from "../research/research.js";
import { getStatusEffect } from "../battle/statusEffects.js";
import {
  factsForStar,
  formatFactValue,
  systemCounts,
  STAR_FACT_FIELDS,
  SYSTEM_STAR_FIELDS,
  PLANET_FIELDS,
} from "../astronomy/starFacts.js";

const STATE_VERSION = 1;

// A full-screen canvas at 120/144 Hz can keep the GPU busy even though this is
// calm pixel art. Normal ambience runs at 30 FPS; direct dragging and short
// battle effects get a temporary 60 FPS boost. Capping DPR trims fill-rate on
// high-density screens while retaining enough backing pixels for crisp art.
const MAX_CANVAS_DPR = 1.5;
const IDLE_RENDER_FPS = 30;
const ACTIVE_RENDER_FPS = 60;
const ACTIVE_RENDER_GRACE_MS = 180;

// Debug "+PP" amounts. A normal click is generous enough to clearly grow the
// forest; shift-click jumps ahead so the zoom-out is easy to see.
const PP_PER_CLICK = 50;
const PP_PER_SHIFT_CLICK = 800;
// Battle constants and pure rules live in ../battle/battle.js (imported above).

const hasRuntime =
  typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage;

const canvas = document.getElementById("forest");
const renderer = createRenderer(canvas);

// Real star catalog for the night sky (renderer-only; falls back to decorative
// dots if it can't be loaded). Labels are off until toggled.
fetch(new URL("../astronomy/catalog.json", import.meta.url))
  .then((r) => r.json())
  .then((cat) => renderer.setStarCatalog(cat))
  .catch(() => {});

// IAU constellation-line figures, projected through the same sky camera as the
// real stars. Lines are on by default and can be toggled from the HUD.
fetch(new URL("../astronomy/constellations.json", import.meta.url))
  .then((r) => r.json())
  .then((cat) => renderer.setConstellationCatalog(cat))
  .catch(() => {});

// Messier objects for the night sky (renderer-only). Phase 1: green-dot
// placeholders, shown by default and toggled by the HUD button.
fetch(new URL("../astronomy/messier.json", import.meta.url))
  .then((r) => r.json())
  .then((cat) => renderer.setMessierCatalog(cat))
  .catch(() => {});

// Player-drawn pixel-art overrides (viewer-side, renderer-only). Kept in memory
// here so the pixel editor and the renderer share one map; pushed into the
// renderer on load, on editor saves, and on cross-tab storage changes.
let customSprites = {};
function applyCustomSprites(map, { persist = false } = {}) {
  customSprites = map || {};
  renderer.setCustomSprites(customSprites);
  if (persist) saveCustomSprites(customSprites);
}
loadCustomSprites()
  .then((map) => applyCustomSprites(map || {}))
  .catch(() => {});
subscribeCustomSprites((map) => {
  // Cross-tab / external change: adopt it without re-persisting.
  customSprites = map || {};
  renderer.setCustomSprites(customSprites);
});

// Dev-only: cycle the lighting between the real clock, noon, and midnight.
// Handy for testing the night star field without waiting for the day/night cycle.
const DAYNIGHT_MODES = [
  { label: "light: auto", phase: null },
  { label: "light: dawn", phase: 0.0 },
  { label: "light: day", phase: 0.25 },
  { label: "light: dusk", phase: 0.5 },
  { label: "light: night", phase: 0.75 },
];
let dayNightModeIndex = 0;
const dayNightBtn = document.getElementById("daynight");
dayNightBtn?.addEventListener("click", () => {
  dayNightModeIndex = (dayNightModeIndex + 1) % DAYNIGHT_MODES.length;
  const mode = DAYNIGHT_MODES[dayNightModeIndex];
  renderer.setDayNightPhase(mode.phase);
  dayNightBtn.textContent = mode.label;
});

// Dev-only: cycle cloud cover between the live drifting weather and fixed
// clear/cloudy/overcast states, for previewing the cloud system.
const WEATHER_MODES = [
  { label: "sky: auto", cover: null },
  { label: "sky: clear", cover: 0.02 },
  { label: "sky: cloudy", cover: 0.5 },
  { label: "sky: overcast", cover: 0.97 },
];
let weatherModeIndex = 0;
const weatherBtn = document.getElementById("weather");
weatherBtn?.addEventListener("click", () => {
  weatherModeIndex = (weatherModeIndex + 1) % WEATHER_MODES.length;
  const mode = WEATHER_MODES[weatherModeIndex];
  renderer.setCloudCoverOverride(mode.cover);
  weatherBtn.textContent = mode.label;
});

// ── Sky stargaze rail ────────────────────────────────────────────────────────
// The rail (upper-right panel) is the home for all sky controls during stargaze.
// Opening it immediately transitions to night so stars are visible. Closing it
// resumes sky automation and lets the natural day/night cycle continue from the
// current (night) time — no attempt to restore the previous time of day.

const skyRail = document.getElementById("sky-rail");
const skyRailCloseBtn = document.getElementById("sky-rail-close");
const skyOpenBtn = document.getElementById("sky-open");

let stargazeActive = false;
let stargazeNightForced = false;

function enterStargaze({ forceNight = true } = {}) {
  stargazeActive = true;
  document.body.classList.add("stargazing");
  if (forceNight) {
    stargazeNightForced = true;
    renderer.setDayNightPhase(0.75); // jump to midnight so stars are immediately visible
  }
  if (skyRail) skyRail.hidden = false;
}

function exitStargaze() {
  if (stargazeNightForced) {
    renderer.setDayNightPhase(null); // resume the natural day/night cycle from current time
    stargazeNightForced = false;
  }
  renderer.resumeSkyAutomation?.();
  stargazeActive = false;
  document.body.classList.remove("stargazing");
  if (skyRail) skyRail.hidden = true;
}

skyOpenBtn?.addEventListener("click", () => enterStargaze({ forceNight: true }));
skyRailCloseBtn?.addEventListener("click", exitStargaze);

// Zoom controls (slider moved into the sky rail; same IDs as before).
const SKY_ZOOM_MIN = 1;
const SKY_ZOOM_MAX = 6;
const SKY_ZOOM_STEP = 0.25;
let skyZoom = 1;
const skyZoomSlider = document.getElementById("sky-zoom");
const skyZoomValue = document.getElementById("sky-zoom-value");

function setSkyZoom(nextZoom) {
  skyZoom = Math.max(SKY_ZOOM_MIN, Math.min(SKY_ZOOM_MAX, Number(nextZoom) || SKY_ZOOM_MIN));
  skyZoom = Math.round(skyZoom / SKY_ZOOM_STEP) * SKY_ZOOM_STEP;
  renderer.setSkyZoom(skyZoom);
  if (skyZoomSlider) skyZoomSlider.value = String(skyZoom);
  if (skyZoomValue) skyZoomValue.textContent = `${skyZoom.toFixed(skyZoom % 1 === 0 ? 0 : 2).replace(/0$/, "")}x`;
}

skyZoomSlider?.addEventListener("input", () => {
  setSkyZoom(skyZoomSlider.valueAsNumber);
});

// Prewarm audio context on first interaction to avoid lag on first sound.
let audioPrewarmed = false;
function prewarmAudioOnce() {
  if (!audioPrewarmed) {
    audioPrewarmed = true;
    earTrainingPanel.prewarmAudio?.();
  }
}
window.addEventListener("click", prewarmAudioOnce, { once: true });
window.addEventListener("keydown", prewarmAudioOnce, { once: true });

window.addEventListener("keydown", (event) => {
  const target = event.target;
  const tag = target?.tagName?.toLowerCase();
  if (tag === "input" || tag === "textarea" || tag === "select" || target?.isContentEditable) return;
  if (event.key === "+" || event.key === "=" || event.key === "ArrowUp" || event.key === "ArrowRight") {
    event.preventDefault();
    setSkyZoom(skyZoom + SKY_ZOOM_STEP);
  } else if (event.key === "-" || event.key === "_" || event.key === "ArrowDown" || event.key === "ArrowLeft") {
    event.preventDefault();
    setSkyZoom(skyZoom - SKY_ZOOM_STEP);
  } else if (event.key === "0") {
    event.preventDefault();
    setSkyZoom(1);
  }
});

setSkyZoom(1);

// Messier objects toggle (HUD button): show/hide the deep-sky green dots.
// Defaults on (the button starts with the "active" class).
let messierOn = true;
const messierBtn = document.getElementById("messier");
messierBtn?.addEventListener("click", () => {
  messierOn = !messierOn;
  renderer.setShowMessier(messierOn);
  messierBtn.classList.toggle("active", messierOn);
  messierBtn.setAttribute("aria-pressed", String(messierOn));
});

// Star-name label toggle (HUD button). Labels only render during night lighting,
// on the brightest named stars.
let starLabelsOn = false;
const starLabelsBtn = document.getElementById("star-labels");
starLabelsBtn?.addEventListener("click", () => {
  starLabelsOn = !starLabelsOn;
  renderer.setStarLabels(starLabelsOn);
  starLabelsBtn.classList.toggle("active", starLabelsOn);
  starLabelsBtn.setAttribute("aria-pressed", String(starLabelsOn));
});

let constellationsOn = true;
const constellationsBtn = document.getElementById("constellations");
constellationsBtn?.addEventListener("click", () => {
  constellationsOn = !constellationsOn;
  renderer.setShowConstellationLines(constellationsOn);
  constellationsBtn.classList.toggle("active", constellationsOn);
  constellationsBtn.setAttribute("aria-pressed", String(constellationsOn));
});

// CRT filter toggle. Defaults OFF; persisted in localStorage.
const CRT_KEY = "productive-forest:crt-filter";
let crtOn = localStorage.getItem(CRT_KEY) === "true";
document.body.classList.toggle("crt-on", crtOn);
const crtToggleBtn = document.getElementById("settings-crt-toggle");
if (crtToggleBtn) {
  crtToggleBtn.setAttribute("aria-checked", String(crtOn));
  crtToggleBtn.addEventListener("click", () => {
    crtOn = !crtOn;
    document.body.classList.toggle("crt-on", crtOn);
    crtToggleBtn.setAttribute("aria-checked", String(crtOn));
    localStorage.setItem(CRT_KEY, String(crtOn));
  });
}

// Constellation-name label toggle. Defaults OFF; persisted in localStorage.
const CONSTELLATION_NAMES_KEY = "productive-forest:sky-constellation-names";
let constellationNamesOn = localStorage.getItem(CONSTELLATION_NAMES_KEY) === "true";
const constellationNamesBtn = document.getElementById("constellation-names");
if (constellationNamesBtn) {
  constellationNamesBtn.classList.toggle("active", constellationNamesOn);
  constellationNamesBtn.setAttribute("aria-pressed", String(constellationNamesOn));
  renderer.setShowConstellationNames(constellationNamesOn);
  constellationNamesBtn.addEventListener("click", () => {
    constellationNamesOn = !constellationNamesOn;
    renderer.setShowConstellationNames(constellationNamesOn);
    constellationNamesBtn.classList.toggle("active", constellationNamesOn);
    constellationNamesBtn.setAttribute("aria-pressed", String(constellationNamesOn));
    localStorage.setItem(CONSTELLATION_NAMES_KEY, String(constellationNamesOn));
  });
}

let suppressClick = false;
canvas.addEventListener("click", (event) => {
  if (suppressClick) { suppressClick = false; return; } // it was a drag, not a click
  const rect = canvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) * (canvas.width / rect.width);
  const y = (event.clientY - rect.top) * (canvas.height / rect.height);
  const hit = renderer.handleClick?.(x, y);
  if (hit) {
    openCreaturePopup({
      id: hit.id,
      type: hit.type,
      box: hit.box,
      canvas,
      getUnit: (id) => battleController.getUnit(id),
    });
    closeStarPanel();
  } else {
    closeCreaturePopup();
    // Try to hit a star, then a Messier object (only meaningful at night when the
    // sky is shown). Stars are smaller, so check them first.
    const starHit = renderer.hitTestStar?.(x, y);
    if (starHit) {
      showStarPanel(starHit.star, event.clientX, event.clientY);
    } else {
      closeStarPanel();
      const messierHit = renderer.getMessierAt?.(x, y);
      if (messierHit) showMessierPanel(messierHit, event.clientX, event.clientY);
    }
  }
});

// Hover over a battle status-effect icon → show a tooltip. (Sky objects — stars
// and Messier objects — have no hover tooltip; they open a themed panel on click.)
const effectTooltip = document.createElement("div");
effectTooltip.className = "effect-tooltip";
effectTooltip.hidden = true;
document.body.appendChild(effectTooltip);

function positionTooltipAt(event) {
  const margin = 12;
  const tw = effectTooltip.offsetWidth || 180;
  const th = effectTooltip.offsetHeight || 60;
  let left = event.clientX + margin;
  let top  = event.clientY - th / 2;
  if (left + tw > window.innerWidth - margin) left = event.clientX - tw - margin;
  top = Math.max(margin, Math.min(window.innerHeight - th - margin, top));
  effectTooltip.style.left = `${left}px`;
  effectTooltip.style.top  = `${top}px`;
}

function tooltipRow(cls, text) {
  const el = document.createElement("div");
  el.className = cls;
  el.textContent = text;
  return el;
}

canvas.addEventListener("mousemove", (event) => {
  const rect = canvas.getBoundingClientRect();
  const x = (event.clientX - rect.left) * (canvas.width / rect.width);
  const y = (event.clientY - rect.top) * (canvas.height / rect.height);

  const effect = renderer.getStatusIconAt?.(x, y);
  if (effect) {
    const def = getStatusEffect(effect.id);
    const kindLabel = effect.kind === "buff" ? "Buff" : effect.kind === "debuff" ? "Debuff" : "Status";
    const stackText = (effect.stacks ?? 1) > 1 ? ` ×${effect.stacks}` : "";
    effectTooltip.innerHTML = "";
    effectTooltip.appendChild(tooltipRow(`effect-tooltip-title effect-tooltip-title--${effect.kind}`, `${effect.name}${stackText}`));
    effectTooltip.appendChild(tooltipRow("effect-tooltip-kind", kindLabel));
    const description = def?.description ?? effect.description ?? null;
    if (description) effectTooltip.appendChild(tooltipRow("effect-tooltip-desc", description));
    positionTooltipAt(event);
    effectTooltip.hidden = false;
    return;
  }

  // Messier objects (like stars) have no hover tooltip — you click them to open
  // the themed info panel. Only the battle status-effect icons use this tooltip.
  effectTooltip.hidden = true;
});

canvas.addEventListener("mouseleave", () => { effectTooltip.hidden = true; });

// ── Star info panel ──────────────────────────────────────────────────────────
// A floating DOM card that appears when the user clicks a star in sky-map mode.

const CONSTELLATION_NAMES = {
  And: 'Andromeda', Ant: 'Antlia', Aps: 'Apus', Aqr: 'Aquarius', Aql: 'Aquila',
  Ara: 'Ara', Ari: 'Aries', Aur: 'Auriga', Boo: 'Boötes', Cae: 'Caelum',
  Cam: 'Camelopardalis', Cnc: 'Cancer', CVn: 'Canes Venatici', CMa: 'Canis Major',
  CMi: 'Canis Minor', Cap: 'Capricornus', Car: 'Carina', Cas: 'Cassiopeia',
  Cen: 'Centaurus', Cep: 'Cepheus', Cet: 'Cetus', Cha: 'Chamaeleon',
  Cir: 'Circinus', Col: 'Columba', Com: 'Coma Berenices', CrA: 'Corona Australis',
  CrB: 'Corona Borealis', Crv: 'Corvus', Crt: 'Crater', Cru: 'Crux',
  Cyg: 'Cygnus', Del: 'Delphinus', Dor: 'Dorado', Dra: 'Draco',
  Equ: 'Equuleus', Eri: 'Eridanus', For: 'Fornax', Gem: 'Gemini',
  Gru: 'Grus', Her: 'Hercules', Hor: 'Horologium', Hya: 'Hydra',
  Hyi: 'Hydrus', Ind: 'Indus', Lac: 'Lacerta', Leo: 'Leo',
  LMi: 'Leo Minor', Lep: 'Lepus', Lib: 'Libra', Lup: 'Lupus',
  Lyn: 'Lynx', Lyr: 'Lyra', Men: 'Mensa', Mic: 'Microscopium',
  Mon: 'Monoceros', Mus: 'Musca', Nor: 'Norma', Oct: 'Octans',
  Oph: 'Ophiuchus', Ori: 'Orion', Pav: 'Pavo', Peg: 'Pegasus',
  Per: 'Perseus', Phe: 'Phoenix', Pic: 'Pictor', Psc: 'Pisces',
  PsA: 'Piscis Austrinus', Pup: 'Puppis', Pyx: 'Pyxis', Ret: 'Reticulum',
  Sge: 'Sagitta', Sgr: 'Sagittarius', Sco: 'Scorpius', Scl: 'Sculptor',
  Sct: 'Scutum', Ser: 'Serpens', Sex: 'Sextans', Tau: 'Taurus',
  Tel: 'Telescopium', TrA: 'Triangulum Australe', Tri: 'Triangulum',
  Tuc: 'Tucana', UMa: 'Ursa Major', UMi: 'Ursa Minor', Vel: 'Vela',
  Vir: 'Virgo', Vol: 'Volans', Vul: 'Vulpecula',
};

const BAYER_LETTERS = {
  Alp: 'α', Bet: 'β', Gam: 'γ', Del: 'δ', Eps: 'ε', Zet: 'ζ',
  Eta: 'η', The: 'θ', Iot: 'ι', Kap: 'κ', Lam: 'λ', Mu: 'μ',
  Nu: 'ν', Xi: 'ξ', Omi: 'ο', Pi: 'π', Rho: 'ρ', Sig: 'σ',
  Tau: 'τ', Ups: 'υ', Phi: 'φ', Chi: 'χ', Psi: 'ψ', Ome: 'ω',
};

function _starDisplayName(star) {
  if (star.name) return star.name;
  const conFull = star.con ? (CONSTELLATION_NAMES[star.con] || star.con) : '';
  if (star.bayer) {
    // Bayer field may be "Alp", "Alp2", etc. Strip trailing digits for lookup.
    const base = star.bayer.replace(/\d+$/, '');
    const greek = BAYER_LETTERS[base] || star.bayer;
    return conFull ? `${greek} ${conFull}` : greek;
  }
  if (star.flam && star.con) return `${star.flam} ${conFull || star.con}`;
  if (conFull) return `Star in ${conFull}`;
  return 'Unnamed Star';
}

function _spectralInfo(spect) {
  if (!spect) return null;
  const cls = spect[0];
  const typeMap = {
    O: 'Hot Blue', B: 'Blue-White', A: 'White', F: 'Yellow-White',
    G: 'Yellow', K: 'Orange', M: 'Red',
  };
  const color = typeMap[cls] || '';
  // Parse luminosity class from the suffix after the spectral digit(s).
  const lumStr = spect.replace(/^[A-Z]\d*(\.\d+)?/, '');
  let kind = '';
  if (lumStr.startsWith('Ia') || lumStr.startsWith('Ib')) kind = 'Supergiant';
  else if (lumStr.startsWith('IV')) kind = 'Subgiant';
  else if (lumStr.startsWith('II') || lumStr.startsWith('III')) kind = 'Giant';
  else if (lumStr.startsWith('V')) kind = 'Dwarf';
  return [color, kind].filter(Boolean).join(' ') || null;
}

// Escape user-authored strings (descriptions, component names, notes from
// starFacts.js) before they go into innerHTML.
function _esc(s) {
  return String(s).replace(/[&<>"]/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

// Render a label/value list as a `.star-panel-rows` block (or '' if empty).
function _starRowsHtml(rows) {
  if (!rows.length) return '';
  const inner = rows.map(([label, val]) =>
    `<div class="star-panel-row"><span class="star-panel-label">${_esc(label)}</span><span class="star-panel-value">${_esc(val)}</span></div>`
  ).join('');
  return `<div class="star-panel-rows">${inner}</div>`;
}

// Render one sub-card (a system star component or a planet) from a fields spec.
function _starCardHtml(item, fields, fallbackName) {
  const sub = fields.map((f) => {
    const v = formatFactValue(item[f.key], f);
    return v == null ? null
      : `<div class="star-card-row"><span class="star-card-label">${_esc(f.label)}</span><span class="star-card-value">${_esc(v)}</span></div>`;
  }).filter(Boolean).join('');
  const name = _esc(item.name || fallbackName);
  return `<div class="star-card"><div class="star-card-name">${name}</div>${sub}</div>`;
}

// Render the system section (headline counts + per-star and per-planet cards).
function _starSystemHtml(system) {
  if (!system) return '';
  const stars = Array.isArray(system.stars) ? system.stars : [];
  const planets = Array.isArray(system.planets) ? system.planets : [];
  const { starCount, planetCount } = systemCounts(system);

  const headRows = [];
  if (starCount != null) headRows.push(['Stars in system', String(starCount)]);
  if (planetCount != null) headRows.push(['Known planets', String(planetCount)]);

  let html = _starRowsHtml(headRows);

  if (stars.length) {
    const cards = stars.map((s, i) => _starCardHtml(s, SYSTEM_STAR_FIELDS, `Component ${i + 1}`)).join('');
    html += `<div class="star-panel-section"><div class="star-panel-section-title">Star System</div>${cards}</div>`;
  }
  if (planets.length) {
    const cards = planets.map((p, i) => _starCardHtml(p, PLANET_FIELDS, `Planet ${i + 1}`)).join('');
    html += `<div class="star-panel-section"><div class="star-panel-section-title">Planets</div>${cards}</div>`;
  }
  return html;
}

// Read an item's locked-in research entry, or null when it hasn't been
// researched yet. Used to fold a player's notes into the click tooltips.
function lockedResearchEntry(category, item) {
  const ik = itemKeyFor(category, item);
  if (!ik) return null;
  const entry = getResearchProgress()?.entries?.[entryKey(category, ik)];
  return entry?.locked ? entry : null;
}

// Render the player's locked-in research (blanks + optional fields) as a tooltip
// section, so they don't have to reopen the research panel to read it. The Neat
// fact is shown as a paragraph; everything else as label/value rows.
function _researchSectionHtml(category, item) {
  const entry = lockedResearchEntry(category, item);
  if (!entry) return '';
  const schema = schemaFor(category);
  if (!schema) return '';
  const values = entry.values || {};
  const rows = [];
  let neat = '';
  for (const f of [...schema.blanks, ...(schema.optional ?? [])]) {
    const v = values[f.key];
    if (v == null || String(v).trim() === '') continue;
    if (f.key === 'neat') { neat = String(v); continue; }
    rows.push([f.label, v]);
  }
  if (!neat && !rows.length) return '';
  const neatHtml = neat
    ? `<div class="star-panel-desc star-panel-neat">${_esc(neat)}</div>` : '';
  return `<div class="star-panel-section">`
    + `<div class="star-panel-section-title">Your Research 📔</div>`
    + neatHtml
    + _starRowsHtml(rows)
    + `</div>`;
}

function _buildStarPanelHtml(star) {
  const name = _starDisplayName(star);
  const spectDesc = _spectralInfo(star.spect);
  const conFull = star.con ? (CONSTELLATION_NAMES[star.con] || star.con) : null;
  const facts = factsForStar(star);

  // Tooltip shows what we know without spoiling the research: the star type
  // (derived from spectral class), distance, and constellation. Spectral class
  // and magnitude moved into the research journal.
  const rows = [];
  if (facts && facts.distance != null) {
    rows.push(['Distance', formatFactValue(facts.distance, { unit: ' ly' })]);
  }
  if (conFull) rows.push(['Constellation', conFull]);
  if (facts) {
    // Other hand-authored physical properties (distance already shown above).
    for (const field of STAR_FACT_FIELDS) {
      if (field.key === 'distance') continue;
      const val = formatFactValue(facts[field.key], field);
      if (val != null) rows.push([field.label, val]);
    }
  }

  const subtitle = spectDesc
    ? `<div class="star-panel-subtitle">${_esc(spectDesc)}</div>` : '';
  const descHtml = facts && facts.description
    ? `<div class="star-panel-desc">${_esc(facts.description)}</div>` : '';
  const systemHtml = facts ? _starSystemHtml(facts.system) : '';
  const researchHtml = _researchSectionHtml('star', star);

  return `
    <button class="star-panel-close" aria-label="Close star info">✕</button>
    <div class="star-panel-name">${_esc(name)}</div>
    ${subtitle}
    ${_starRowsHtml(rows)}
    ${descHtml}
    ${systemHtml}
    ${researchHtml}
    <button class="star-panel-research" type="button">&#128212; Research</button>
  `.trim();
}

// Resolve the supplemental distance (light-years) we hand off to the research
// journal so it can prefill the Distance row.
function _starDistanceLy(star) {
  const facts = factsForStar(star);
  return facts && facts.distance != null ? facts.distance : null;
}

// Build the Messier info tooltip — mirrors the star panel so both sky objects
// share the same click → info → Research flow.
function _buildMessierPanelHtml(mo) {
  const subtitle = mo.type
    ? `<div class="star-panel-subtitle">${_esc(mo.type)}</div>` : '';
  const rows = [];
  if (mo.con) rows.push(['Constellation', mo.con]);
  if (mo.mag != null) rows.push(['Magnitude', String(mo.mag)]);
  const size = mo.dim || (mo.sizeArcmin != null ? `${mo.sizeArcmin}′` : null);
  if (size) rows.push(['Apparent size', size]);
  const researchHtml = _researchSectionHtml('messier', mo);

  return `
    <button class="star-panel-close" aria-label="Close object info">✕</button>
    <div class="star-panel-name">${_esc(`${mo.id} · ${mo.name}`)}</div>
    ${subtitle}
    ${_starRowsHtml(rows)}
    ${researchHtml}
    <button class="star-panel-research" type="button">&#128212; Research</button>
  `.trim();
}

const starPanel = document.createElement('div');
starPanel.id = 'star-panel';
starPanel.hidden = true;
document.body.appendChild(starPanel);

function closeStarPanel() {
  starPanel.hidden = true;
}

// Position the (already-populated) star panel next to the click point.
function _positionStarPanel(clientX, clientY) {
  // Move off-screen first, then un-hide so we can measure without a visible flash.
  starPanel.style.left = '-9999px';
  starPanel.style.top = '0px';
  starPanel.hidden = false;

  const margin = 14;
  const vpW = window.innerWidth;
  const vpH = window.innerHeight;
  const pw = starPanel.offsetWidth || 220;
  const ph = starPanel.offsetHeight || 100;

  let left = clientX + margin;
  let top  = clientY - Math.round(ph / 2);
  if (left + pw > vpW - margin) left = clientX - pw - margin;
  if (top < margin) top = margin;
  if (top + ph > vpH - margin) top = vpH - ph - margin;

  starPanel.style.left = `${Math.round(left)}px`;
  starPanel.style.top  = `${Math.round(top)}px`;
}

function showStarPanel(star, clientX, clientY) {
  starPanel.innerHTML = _buildStarPanelHtml(star);
  starPanel.querySelector('.star-panel-close')?.addEventListener('click', closeStarPanel);
  starPanel.querySelector('.star-panel-research')?.addEventListener('click', () => {
    closeStarPanel();
    openResearchModal('star', {
      ...star,
      distance: _starDistanceLy(star),
      conFull: star.con ? (CONSTELLATION_NAMES[star.con] || star.con) : null,
    });
  });
  _positionStarPanel(clientX, clientY);
}

// Messier objects reuse the star panel shell: click → info tooltip → Research,
// matching the star flow (previously they jumped straight to the research modal).
function showMessierPanel(mo, clientX, clientY) {
  starPanel.innerHTML = _buildMessierPanelHtml(mo);
  starPanel.querySelector('.star-panel-close')?.addEventListener('click', closeStarPanel);
  starPanel.querySelector('.star-panel-research')?.addEventListener('click', () => {
    closeStarPanel();
    openResearchModal('messier', { ...mo, size: mo.dim });
  });
  _positionStarPanel(clientX, clientY);
}

// Drag to look around. WHAT moves depends on whether the stargaze menu is open:
//   • stargaze menu open (🔭) → explore the SKY: horizontal turns the view
//     around the horizon, vertical nudges it up/down.
//   • stargaze menu closed → turn the WORLD regardless of where you press: the
//     looping forest ring scrolls and the sky rotates with you (one full loop =
//     one full turn). You cannot drag the sky until the menu is open.
// A small drag still counts as a click (so songbirds stay clickable); a larger
// drag suppresses the click. Pan is disabled while a battle is staged.
let dragMode = null; // 'sky' | 'land' | null
let dragState = null;
let highFrameRateUntil = 0;

function boostRenderRate(durationMs = ACTIVE_RENDER_GRACE_MS) {
  highFrameRateUntil = Math.max(highFrameRateUntil, performance.now() + durationMs);
}

canvas.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) return;
  closeStarPanel(); // dismiss panel on any drag/click start
  if (stargazeActive) {
    dragMode = "sky";
    renderer.beginSkyInteraction?.();
  } else if (!renderer.isBattleActive?.()) {
    dragMode = "land";
  } else {
    dragMode = null;
  }
  if (dragMode) {
    dragState = { x: event.clientX, y: event.clientY, moved: 0 };
    boostRenderRate();
    canvas.style.cursor = "grabbing";
  }
});
window.addEventListener("pointermove", (event) => {
  if (!dragState) return;
  boostRenderRate();
  const rect = canvas.getBoundingClientRect();
  const dx = (event.clientX - dragState.x) * (canvas.width / rect.width);
  const dy = (event.clientY - dragState.y) * (canvas.height / rect.height);
  dragState.moved += Math.abs(event.clientX - dragState.x) + Math.abs(event.clientY - dragState.y);
  if (dragMode === "sky") renderer.panSky?.(dx, dy, canvas.width);
  else if (dragMode === "land") renderer.panWorld?.(dx);
  dragState.x = event.clientX;
  dragState.y = event.clientY;
});
window.addEventListener("pointerup", () => {
  if (dragState) {
    if (dragState.moved > 6) {
      suppressClick = true;
      // Sky dragging only happens while the stargaze rail is already open
      // (entered via the 🔭 button), so there is nothing to open here.
    }
    dragState = null;
    dragMode = null;
    boostRenderRate();
  }
  canvas.style.cursor = "";
});
window.addEventListener("pointercancel", () => {
  dragState = null;
  dragMode = null;
  canvas.style.cursor = "";
});

const els = {
  onboardingOverlay: document.getElementById("onboarding-overlay"),
  onboardingCoach: document.getElementById("onboarding-coach"),
  onboardingSkipDev: document.getElementById("onboarding-skip-dev"),
  pp: document.getElementById("pp"),
  today: document.getElementById("today"),
  earned: document.getElementById("earned"),
  count: document.getElementById("count"),
  addpp: document.getElementById("addpp"),
  reset: document.getElementById("reset"),
  unlockAll: document.getElementById("unlock-all"),
  badgeCount: document.getElementById("badge-count"),
  researchOverlay: document.getElementById("research-overlay"),
  researchBody: document.getElementById("research-body"),
  researchClose: document.getElementById("research-close"),
  almanac: document.getElementById("almanac"),
  almanacOverlay: document.getElementById("almanac-overlay"),
  almanacClose: document.getElementById("almanac-close"),
  almanacList: document.getElementById("almanac-list"),
  animals: document.getElementById("animals"),
  animalsOverlay: document.getElementById("animals-overlay"),
  animalsClose: document.getElementById("animals-close"),
  partyList: document.getElementById("party-list"),
  animalsList: document.getElementById("animals-list"),
  pixelEditor: document.getElementById("pixel-editor"),
  pixelEditorOverlay: document.getElementById("pixel-editor-overlay"),
  pixelEditorClose: document.getElementById("pixel-editor-close"),
  pixelEditorBody: document.getElementById("pixel-editor-body"),
  settings: document.getElementById("settings"),
  settingsOverlay: document.getElementById("settings-overlay"),
  settingsClose: document.getElementById("settings-close"),
  settingsEls: {
    chips: document.getElementById("settings-chips"),
    input: document.getElementById("settings-domain-input"),
    addBtn: document.getElementById("settings-add-btn"),
    addCurrentBtn: document.getElementById("settings-add-current-btn"),
    restoreBtn: document.getElementById("settings-restore-btn"),
    error: document.getElementById("settings-error"),
    ratePerMin: document.getElementById("settings-rate-per-min"),
    ratePerHour: document.getElementById("settings-rate-per-hour"),
    rateFullHours: document.getElementById("settings-rate-full-hours"),
    idleTrackerToggle: document.getElementById("settings-idle-tracker-toggle"),
    whitelistTrackingToggle: document.getElementById("settings-whitelist-tracking-toggle"),
    idleThreshold: document.getElementById("settings-idle-threshold"),
    taskDuration: document.getElementById("settings-task-duration"),
    activityInput: document.getElementById("settings-task-activity"),
    cancelTaskBtn: document.getElementById("settings-cancel-task-btn"),
    lockInBtn: document.getElementById("settings-lock-in-btn"),
    saveSettingsBtn: document.getElementById("settings-save-settings-btn"),
    focusStatus: document.getElementById("settings-focus-status"),
    productivityEmpty: document.getElementById("settings-productivity-empty"),
    productivityStats: document.getElementById("settings-productivity-stats"),
    prodTotalTime: document.getElementById("settings-prod-total-time"),
    prodFocusTime: document.getElementById("settings-prod-focus-time"),
    prodTaskTime: document.getElementById("settings-prod-task-time"),
    prodWordsTyped: document.getElementById("settings-prod-words-typed"),
    prodActivities: document.getElementById("settings-prod-activities"),
    prodActivityList: document.getElementById("settings-prod-activity-list"),
    resetProgressBtn: document.getElementById("settings-reset-progress-btn"),
  },
  midi: document.getElementById("midi"),
  midiOverlay: document.getElementById("midi-overlay"),
  midiClose: document.getElementById("midi-close"),
  midiDeviceInfo: document.getElementById("midi-device-info"),
  midiPiano: document.getElementById("midi-piano"),
  midiVolume: document.getElementById("midi-volume"),
  midiInstBtns: document.querySelectorAll(".midi-inst-btn"),
  trainNew: document.getElementById("train-new"),
  trainReplay: document.getElementById("train-replay"),
  trainLockin: document.getElementById("train-lockin"),
  trainStatus: document.getElementById("train-status"),
  trainModeHarmonic: document.getElementById("train-mode-harmonic"),
  trainModeMelodic: document.getElementById("train-mode-melodic"),
  trainLevelBtns: document.querySelectorAll("[data-level]"),
  trainPrimer: document.getElementById("train-primer"),
  trainKey: document.getElementById("train-key"),
  trainMc: document.getElementById("train-mc"),
  trainStats: document.getElementById("train-stats"),
  trainAnswerModeBtns: document.querySelectorAll("[data-answer-mode]"),
  trainDirBtns: document.querySelectorAll("[data-direction]"),
  trainScore: document.getElementById("train-score"),
  trainExIntervals: document.getElementById("train-ex-intervals"),
  trainExChords: document.getElementById("train-ex-chords"),
  trainIntervalLevelGroup: document.getElementById("train-interval-level-group"),
  trainChordLevelGroup: document.getElementById("train-chord-level-group"),
  trainAnswerModeGroup: document.getElementById("train-answer-mode-group"),
  trainChordLevelBtns: document.querySelectorAll("[data-chord-level]"),
  battle: document.getElementById("battle"),
  battleBar: document.getElementById("battle-bar"),
  battleClose: document.getElementById("battle-close"),
  battleLogWrap: document.getElementById("battle-log-wrap"),
  battleLogResize: document.getElementById("battle-log-resize"),
  battleLogToggle: document.getElementById("battle-log-toggle"),
  battleLog: document.getElementById("battle-log"),
  battleControls: document.getElementById("battle-controls"),
  battlePhaseLabel: document.getElementById("battle-phase-label"),
  battleFeedback: document.getElementById("battle-feedback"),
  battleMc: document.getElementById("battle-mc"),
  battleOptions: document.getElementById("battle-options"),
  battleModeNormal: document.getElementById("battle-mode-normal"),
  battleModeEarTraining: document.getElementById("battle-mode-ear-training"),
  battleEarTrainingSubmenu: document.getElementById("battle-ear-training-submenu"),
  battleModeFree: document.getElementById("battle-mode-free"),
  battleModeJourney: document.getElementById("battle-mode-journey"),
  battleEarModes: document.getElementById("battle-ear-modes"),
  battleEarError: document.getElementById("battle-ear-error"),
  battleExIntervals: document.getElementById("battle-ex-intervals"),
  battleExChords: document.getElementById("battle-ex-chords"),
  battleJourney: document.getElementById("battle-journey"),
  battleJourneyStage: document.getElementById("battle-journey-stage"),
  battleJourneyPrev: document.getElementById("battle-journey-prev"),
  battleJourneyNext: document.getElementById("battle-journey-next"),
  battleJourneyName: document.getElementById("battle-journey-name"),
  battleJourneyStars: document.getElementById("battle-journey-stars"),
  battleJourneyBlurb: document.getElementById("battle-journey-blurb"),
  battleActionRow: document.getElementById("battle-action-row"),
  battleStart: document.getElementById("battle-start"),
  battleReplay: document.getElementById("battle-replay"),
  battleReplayTogether: document.getElementById("battle-replay-together"),
  battleKey: document.getElementById("battle-key"),
  battleInstrumentPicker: document.getElementById("battle-instrument-picker"),
  battleInstBtns: document.querySelectorAll(".battle-inst-btn"),
  battleResult: document.getElementById("battle-result"),
  battleResultText: document.getElementById("battle-result-text"),
  battleResultStars: document.getElementById("battle-result-stars"),
  battleNextLevel: document.getElementById("battle-next-level"),
  battleAgain: document.getElementById("battle-again"),
  battleResultClose: document.getElementById("battle-result-close"),
  growing: document.getElementById("growing"),
  growingDomain: document.getElementById("growing-domain"),
  taskTimer: document.getElementById("task-timer"),
  taskRemaining: document.getElementById("task-remaining"),
  ppDisabledWarning: document.getElementById("pp-disabled-warning"),
  prestigeRow: document.getElementById("prestige-row"),
  prestigeCount: document.getElementById("prestige-count"),
  prestigeBanner: document.getElementById("prestige-banner"),
};

// Battle log: collapse/expand toggle
els.battleLogToggle.addEventListener("click", () => {
  const collapsed = els.battleLogWrap.classList.toggle("is-collapsed");
  if (collapsed) {
    els.battleLogWrap.dataset.expandedHeight = els.battleLogWrap.style.height;
    els.battleLogWrap.style.height = "";
  } else {
    els.battleLogWrap.style.height = els.battleLogWrap.dataset.expandedHeight || "";
  }
  els.battleLogToggle.textContent = collapsed ? "+" : "−";
  els.battleLogToggle.setAttribute("aria-label", collapsed ? "Expand battle log" : "Collapse battle log");
  els.battleLogToggle.title = collapsed ? "Expand" : "Collapse";
});

// Battle log: custom resize handle (top-right → ne-resize: right = wider, up = taller)
els.battleLogResize.addEventListener("mousedown", (e) => {
  e.preventDefault();
  const startX = e.clientX;
  const startY = e.clientY;
  const rect = els.battleLogWrap.getBoundingClientRect();
  const startW = rect.width;
  const startH = rect.height;
  function onMove(e) {
    if (els.battleLogWrap.classList.contains("is-collapsed")) return;
    const newW = Math.max(120, startW + (e.clientX - startX));
    const newH = Math.max(40, startH - (e.clientY - startY)); // drag up = taller
    els.battleLogWrap.style.width = newW + "px";
    els.battleLogWrap.style.height = newH + "px";
  }
  function onUp() {
    document.removeEventListener("mousemove", onMove);
    document.removeEventListener("mouseup", onUp);
  }
  document.addEventListener("mousemove", onMove);
  document.addEventListener("mouseup", onUp);
});

let state = createGameState();
let focusSettings = { ...DEFAULT_FOCUS_SETTINGS };
let taskMode = { endsAt: null };
let battlePartyIds = [];
let taskTimerInterval = null;

const earTrainingPanel = createEarTrainingPanel({
  elements: {
    openButton: els.midi,
    overlay: els.midiOverlay,
    closeButton: els.midiClose,
    deviceInfo: els.midiDeviceInfo,
    piano: els.midiPiano,
    volume: els.midiVolume,
    instrumentButtons: els.midiInstBtns,
    newRound: els.trainNew,
    replay: els.trainReplay,
    lockin: els.trainLockin,
    status: els.trainStatus,
    modeHarmonic: els.trainModeHarmonic,
    modeMelodic: els.trainModeMelodic,
    levelButtons: els.trainLevelBtns,
    primer: els.trainPrimer,
    key: els.trainKey,
    mc: els.trainMc,
    stats: els.trainStats,
    answerModeButtons: els.trainAnswerModeBtns,
    directionButtons: els.trainDirBtns,
    score: els.trainScore,
    exerciseIntervals: els.trainExIntervals,
    exerciseChords: els.trainExChords,
    intervalLevelGroup: els.trainIntervalLevelGroup,
    chordLevelGroup: els.trainChordLevelGroup,
    answerModeGroup: els.trainAnswerModeGroup,
    chordLevelButtons: els.trainChordLevelBtns,
  },
});

function resizeCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_CANVAS_DPR);
  canvas.width = Math.floor(window.innerWidth * dpr);
  canvas.height = Math.floor(window.innerHeight * dpr);
  canvas.style.width = window.innerWidth + "px";
  canvas.style.height = window.innerHeight + "px";
  canvas.getContext("2d").imageSmoothingEnabled = false;
}

let prestigeBannerTimer = null;

function showPrestigeBanner(count) {
  els.prestigeBanner.textContent = `🌲 Forest complete! Prestige #${count}`;
  els.prestigeBanner.hidden = false;
  clearTimeout(prestigeBannerTimer);
  prestigeBannerTimer = setTimeout(() => {
    els.prestigeBanner.hidden = true;
  }, 5000);
}

// Apply a soft glow to the Almanac / Animals HUD button when a prestige
// awarded a new plant or creature respectively. Compares creature and plant
// counts before and after so no glow appears when collection is complete.
function applyPrestigeRewardGlow(prevState, nextState) {
  const gotCreature = (nextState.creatures ?? []).length > (prevState.creatures ?? []).length;
  const gotPlant    = (nextState.unlockedPlants ?? []).length > (prevState.unlockedPlants ?? []).length;
  if (gotCreature) els.animals.classList.add('prestige-reward--glow');
  if (gotPlant)    els.almanac.classList.add('prestige-reward--glow');
}

function updateHud() {
  els.pp.textContent = Math.floor(state.pp);
  els.earned.textContent = Math.floor(state.totalPPEarned);
  els.count.textContent = state.forest.entities.length;
  const pc = state.prestigeCount ?? 0;
  els.prestigeRow.hidden = pc === 0;
  els.prestigeCount.textContent = pc;
  if (almanacPanel.isOpen()) almanacPanel.render();
  if (animalsPanel.isOpen()) animalsPanel.render();
  if (settingsPanel.isOpen()) settingsPanel.render();
}

function displayName(type) {
  return String(type)
    .split("-")
    .flatMap((part) => part.split(/\s+/))
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(" ");
}

// ── Research journal ("Busy Badges") ────────────────────────────────────────
// Viewer-side only (like the battle party / custom sprites). The shared research
// view writes drafts and lock-ins back through setResearchProgress; we persist
// and refresh the HUD badge count. Cross-tab changes only update the readout —
// they never rebuild an open form (that would clobber what the player is typing).
let researchProgress = { entries: {} };
function getResearchProgress() {
  return researchProgress;
}
function setResearchProgress(next) {
  researchProgress = normalizeResearchProgress(next);
  saveResearch(researchProgress);
  updateBadgeReadout();
}
function updateBadgeReadout() {
  if (els.badgeCount) els.badgeCount.textContent = busyBadgeCount(researchProgress);
}
loadResearch()
  .then((p) => { researchProgress = normalizeResearchProgress(p); updateBadgeReadout(); })
  .catch(() => {});
subscribeResearch((p) => { researchProgress = normalizeResearchProgress(p); updateBadgeReadout(); });

function buildResearchView(category, item) {
  return createResearchView({
    category,
    item,
    displayName,
    getProgress: getResearchProgress,
    setProgress: setResearchProgress,
    onTypeArticle: (title) => {
      closeResearchModal();
      if (almanacPanel.isOpen()) almanacPanel.close();
      if (animalsPanel.isOpen()) animalsPanel.close();
      closeStarPanel();
      typingPanel.openArticle(title);
    },
  });
}

function openResearchModal(category, item) {
  if (!els.researchOverlay || !els.researchBody) return;
  els.researchBody.innerHTML = "";
  els.researchBody.appendChild(buildResearchView(category, item));
  els.researchOverlay.hidden = false;
}
function closeResearchModal() {
  if (els.researchOverlay) els.researchOverlay.hidden = true;
}
els.researchClose?.addEventListener("click", closeResearchModal);
els.researchOverlay?.addEventListener("click", (event) => {
  if (event.target === els.researchOverlay) closeResearchModal();
});

const settingsPanel = createSettingsPanel({
  overlay: els.settingsOverlay,
  closeButton: els.settingsClose,
  els: els.settingsEls,
  hasRuntime,
});

const almanacPanel = createAlmanacPanel({
  overlay: els.almanacOverlay,
  closeButton: els.almanacClose,
  list: els.almanacList,
  getState: () => state,
  displayName,
  buildResearchView: (plantType) =>
    buildResearchView("plant", { type: plantType, common: displayName(plantType) }),
});

// The live "🌿 growing — <domain>" indicator + today's PP, written by the SW.
// Thin wrapper over the pure rule: supply the player's owned creatures so the
// many call sites can keep passing just the id list.
function normalizeBattlePartyIds(ids, creatures = state.creatures ?? []) {
  return normalizePartyIds(ids, creatures);
}

function setBattlePartyIds(nextIds, { persist = true } = {}) {
  const normalized = normalizeBattlePartyIds(nextIds);
  const changed = !idsEqual(battlePartyIds, normalized);
  battlePartyIds = normalized;
  if (persist && changed) saveBattleParty(battlePartyIds);
  if (animalsPanel.isOpen()) animalsPanel.render();
}

const animalsPanel = createAnimalsPanel({
  overlay: els.animalsOverlay,
  closeButton: els.animalsClose,
  partyList: els.partyList,
  animalsList: els.animalsList,
  getState: () => state,
  getPartyIds: () => battlePartyIds,
  setPartyIds: setBattlePartyIds,
  normalizePartyIds: normalizeBattlePartyIds,
  idsEqual,
  displayName,
  maxPartySize: BATTLE_PARTY_MAX,
  defaultStats: BATTLE_DEFAULTS,
  onOpenResearch: (type) => openResearchModal("animal", { type, common: displayName(type) }),
});

const pixelEditor = createPixelEditor({
  overlay: els.pixelEditorOverlay,
  closeButton: els.pixelEditorClose,
  body: els.pixelEditorBody,
  getOverrides: () => customSprites,
  setOverrides: (map) => applyCustomSprites(map, { persist: true }),
  displayName,
  getState: () => state,
});

function renderStatus(status) {
  const domain = status && status.domain;
  els.growing.hidden = !domain;
  if (domain) els.growingDomain.textContent = domain;
  els.today.textContent = status ? Math.floor(status.todayPP || 0) : 0;
}

// Temporary dev helper. Remove this function, its listener, and the HUD button
// before production release.
function unlockAllForDev() {
  const now = Date.now();
  const creatures = Array.isArray(state.creatures) ? state.creatures : [];
  const usedIds = new Set(creatures.map((c) => c.id));
  const ownedCreatureTypes = new Set(creatures.map((c) => c.type));
  let nextId = creatures.length > 0 ? Math.max(...creatures.map((c) => c.id)) + 1 : 1;
  const creatureAdditions = PRESTIGE_CREATURES
    .filter((type) => !ownedCreatureTypes.has(type))
    .map((type) => {
      while (usedIds.has(nextId)) nextId++;
      const id = nextId++;
      usedIds.add(id);
      return { id, type, unlockedAt: now, history: null };
    });

  const plantHistory = Array.isArray(state.plantHistory) ? state.plantHistory : [];
  const plantHistoryTypes = new Set(plantHistory.map((entry) => entry.type));
  const plantHistoryAdditions = UNLOCKABLE_PLANTS
    .filter((type) => !plantHistoryTypes.has(type))
    .map((type) => ({ type, unlockedAt: now, history: null }));

  state = {
    ...state,
    creatures: [...creatures, ...creatureAdditions],
    unlockedPlants: [...UNLOCKABLE_PLANTS],
    plantHistory: [...plantHistory, ...plantHistoryAdditions],
    forest: {
      ...state.forest,
      unlockedPlants: [...UNLOCKABLE_PLANTS],
    },
  };

  battlePartyIds = normalizeBattlePartyIds(battlePartyIds, state.creatures);
  updateHud();
  saveBattleParty(battlePartyIds);
  saveState(state);
}

els.addpp.addEventListener("click", (event) => {
  const amount = event.shiftKey ? PP_PER_SHIFT_CLICK : PP_PER_CLICK;
  if (hasRuntime) {
    chrome.runtime.sendMessage({ type: "debug-earn", amount });
  } else {
    const prev = state.prestigeCount ?? 0;
    const prevState = state;
    state = earn(state, amount);
    if (isForestComplete(state)) state = prestige(state);
    updateHud();
    if ((state.prestigeCount ?? 0) > prev) {
      showPrestigeBanner(state.prestigeCount);
      applyPrestigeRewardGlow(prevState, state);
    }
    saveState(state);
  }
});

els.unlockAll.addEventListener("click", unlockAllForDev);

els.settings.addEventListener("click", () => settingsPanel.open());

els.almanac.addEventListener("click", () => {
  els.almanac.classList.remove('prestige-reward--glow');
  almanacPanel.open();
});
els.animals.addEventListener("click", () => {
  els.animals.classList.remove('prestige-reward--glow');
  animalsPanel.open();
});
els.pixelEditor.addEventListener("click", () => {
  pixelEditor.open();
});

window.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (typingPanel.isOpen()) typingPanel.close();
    closeStarPanel();
    if (almanacPanel.isOpen()) almanacPanel.close();
    if (animalsPanel.isOpen()) animalsPanel.close();
    if (pixelEditor.isOpen()) pixelEditor.close();
    if (earTrainingPanel.isOpen()) earTrainingPanel.close();
    if (settingsPanel.isOpen()) settingsPanel.close();
    if (stargazeActive) exitStargaze();
  }
});

els.reset.addEventListener("click", () => {
  if (!confirm("Reset all forest progress back to a bare field?")) return;
  if (hasRuntime) {
    chrome.runtime.sendMessage({ type: "debug-reset" });
  } else {
    // Dev preview fallback: clear everything locally.
    state = createGameState();
    updateHud();
    renderStatus(null);
    saveState(state);
    saveStatus(null);
    saveSession(null);
  }
});

els.settingsEls.resetProgressBtn.addEventListener("click", () => {
  if (!confirm("Reset all forest progress? This will permanently wipe your plants, animals, and PP.")) return;
  if (!confirm("ARE YOU SURE??? All progress will be lost forever.")) return;
  if (hasRuntime) {
    chrome.runtime.sendMessage({ type: "debug-reset" });
  } else {
    state = createGameState();
    updateHud();
    renderStatus(null);
    saveState(state);
    saveStatus(null);
    saveSession(null);
  }
});

function isUsableState(saved) {
  return (
    saved &&
    saved.version === STATE_VERSION &&
    saved.forest &&
    Array.isArray(saved.forest.plots) &&
    Array.isArray(saved.forest.entities)
  );
}

function formatCountdown(ms) {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function updateTaskModeDisplay() {
  const now = Date.now();
  const endsAt = taskMode && taskMode.endsAt;
  const taskActive = endsAt != null && endsAt > now;

  els.taskTimer.hidden = !taskActive;
  if (taskActive) {
    els.taskRemaining.textContent = formatCountdown(endsAt - now);
  }

  const ppEnabled =
    focusSettings.idleTracker || focusSettings.whitelistTracking || taskActive;
  els.ppDisabledWarning.hidden = ppEnabled;
}

function startTaskTimerTick() {
  if (taskTimerInterval) clearInterval(taskTimerInterval);
  taskTimerInterval = setInterval(updateTaskModeDisplay, 1000);
}

// Drip timer — fires every DRIP_MS while the page is visible.
// In extension mode, sends a grow-tick to the SW (single writer) so it releases
// one step's worth of banked PP. In dev-preview mode, earns+spends locally so
// you can see smooth growth without any service worker.
let dripInterval = null;
const PP_PER_DRIP = (PP_PER_MINUTE / 60000) * DRIP_MS;

function startDripTimer() {
  if (dripInterval) clearInterval(dripInterval);
  dripInterval = setInterval(() => {
    if (document.visibilityState === 'hidden') return;
    if (hasRuntime) {
      chrome.runtime.sendMessage({ type: 'grow-tick' }).catch(() => {});
    } else {
      // Dev fallback: auto-earn one drip's worth and release one step.
      const prev = state.prestigeCount ?? 0;
      const prevState = state;
      state = earn(state, PP_PER_DRIP, { maxSteps: 1 });
      if (isForestComplete(state)) state = prestige(state);
      updateHud();
      if ((state.prestigeCount ?? 0) > prev) {
        showPrestigeBanner(state.prestigeCount);
        applyPrestigeRewardGlow(prevState, state);
      }
      saveState(state);
    }
  }, DRIP_MS);
}

// Throttle render-error logging so a persistent bad frame doesn't flood the
// console — but the loop ALWAYS reschedules, so one bad draw can never freeze
// the whole page (a single throw in render() used to kill the RAF loop).
let lastRenderErrorAt = -Infinity;
let renderFrameId = null;
let lastRenderedAt = -Infinity;

function renderFpsFor(now) {
  const interactionActive = dragState != null || now < highFrameRateUntil;
  const animationActive = renderer.prefersHighFrameRate?.() ?? false;
  return interactionActive || animationActive ? ACTIVE_RENDER_FPS : IDLE_RENDER_FPS;
}

function scheduleFrame() {
  if (renderFrameId == null && document.visibilityState !== "hidden") {
    renderFrameId = requestAnimationFrame(frame);
  }
}

function frame(now) {
  renderFrameId = null;
  if (document.visibilityState === "hidden") return;

  const frameInterval = 1000 / renderFpsFor(now);
  const elapsed = now - lastRenderedAt;
  if (!Number.isFinite(lastRenderedAt) || elapsed >= frameInterval - 0.5) {
    try {
      renderer.render(state, now);
    } catch (err) {
      if (now - lastRenderErrorAt > 1000) {
        console.error("[render] frame error (loop continues):", err);
        lastRenderErrorAt = now;
      }
    }
    lastRenderedAt = Number.isFinite(lastRenderedAt)
      ? now - (elapsed % frameInterval)
      : now;
  }
  scheduleFrame();
}

function handleVisibilityChange() {
  if (document.visibilityState === "hidden") {
    if (renderFrameId != null) cancelAnimationFrame(renderFrameId);
    renderFrameId = null;
    return;
  }
  lastRenderedAt = -Infinity;
  scheduleFrame();
}

async function init() {
  resizeCanvas();
  window.addEventListener("resize", resizeCanvas);
  document.addEventListener("visibilitychange", handleVisibilityChange);

  const saved = await loadState();
  if (isUsableState(saved)) {
    const migrated = migrateGameState(saved);
    state = withStarterBattleCreatures(migrated);
    if (migrated !== saved) await saveState(state);
  }
  battlePartyIds = normalizeBattlePartyIds(await loadBattleParty());
  saveBattleParty(battlePartyIds);
  renderStatus(await loadStatus());
  updateHud();

  const savedFocus = await loadFocusSettings();
  if (savedFocus) focusSettings = { ...DEFAULT_FOCUS_SETTINGS, ...savedFocus };

  const savedTaskMode = await loadTaskMode();
  if (savedTaskMode) taskMode = savedTaskMode;

  updateTaskModeDisplay();
  startTaskTimerTick();
  startDripTimer();

  // Live-update: the worker writes, we re-render.
  subscribeState((next) => {
    if (isUsableState(next)) {
      const prevPrestige = state.prestigeCount ?? 0;
      const prevState = state;
      state = withStarterBattleCreatures(next);
      setBattlePartyIds(battlePartyIds);
      updateHud();
      const nextPrestige = state.prestigeCount ?? 0;
      if (nextPrestige > prevPrestige) {
        showPrestigeBanner(nextPrestige);
        applyPrestigeRewardGlow(prevState, state);
      }
    }
  });
  subscribeStatus(renderStatus);
  subscribeBattleParty((next) => {
    setBattlePartyIds(next, { persist: false });
  });

  subscribeFocusSettings((next) => {
    if (next) focusSettings = { ...DEFAULT_FOCUS_SETTINGS, ...next };
    updateTaskModeDisplay();
  });
  subscribeTaskMode((next) => {
    taskMode = next ?? { endsAt: null };
    updateTaskModeDisplay();
  });

  scheduleFrame();

  // First-run check — start onboarding if the tutorial has never been completed.
  const ob = await loadOnboarding();
  if (!ob?.completed) {
    onboarding.maybeStart();
  }
}

// ── Battle system ─────────────────────────────────────────────────────────────

function battlePartyCreatures() {
  const creatures = state?.creatures ?? [];
  const byId = new Map(creatures.map((c) => [c.id, c]));
  const ids = normalizeBattlePartyIds(battlePartyIds, creatures);
  if (!idsEqual(battlePartyIds, ids)) battlePartyIds = ids;
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

const battleController = createBattleController({
  elements: {
    openButton: els.battle,
    bar: els.battleBar,
    closeButton: els.battleClose,
    log: els.battleLog,
    controls: els.battleControls,
    phaseLabel: els.battlePhaseLabel,
    feedback: els.battleFeedback,
    mc: els.battleMc,
    options: els.battleOptions,
    modeNormal: els.battleModeNormal,
    modeEarTraining: els.battleModeEarTraining,
    earTrainingSubmenu: els.battleEarTrainingSubmenu,
    modeFree: els.battleModeFree,
    modeJourney: els.battleModeJourney,
    earModes: els.battleEarModes,
    earError: els.battleEarError,
    exIntervals: els.battleExIntervals,
    exChords: els.battleExChords,
    journey: els.battleJourney,
    journeyStage: els.battleJourneyStage,
    journeyPrev: els.battleJourneyPrev,
    journeyNext: els.battleJourneyNext,
    journeyName: els.battleJourneyName,
    journeyStars: els.battleJourneyStars,
    journeyBlurb: els.battleJourneyBlurb,
    start: els.battleStart,
    replay: els.battleReplay,
    replayTogether: els.battleReplayTogether,
    key: els.battleKey,
    instrumentPicker: els.battleInstrumentPicker,
    instBtns: els.battleInstBtns,
    result: els.battleResult,
    resultText: els.battleResultText,
    resultStars: els.battleResultStars,
    nextLevel: els.battleNextLevel,
    again: els.battleAgain,
    resultClose: els.battleResultClose,
  },
  renderer,
  getPartyCreatures: battlePartyCreatures,
  displayName,
  ensureSynth: earTrainingPanel.ensureSynth,
  stopAudio: earTrainingPanel.stopAudio,
  playTone: earTrainingPanel.playTone,
  playPrimer: earTrainingPanel.playPrimer,
  setInstrument: earTrainingPanel.setInstrument,
});

// ── Typing ────────────────────────────────────────────────────────────────────
// Read by typing: every correct word is credited as PP and spent right away on
// growth near where you're facing, and the reading is recorded on this forest's
// history. In the extension the service worker (single writer) does the earn;
// in the dev preview there is no worker, so it happens locally.

let devContributions = null; // dev-preview only: this forest's history so far
let devLifetime = null;      // dev-preview only: all-time history (Settings reads it)

function typingFocus() {
  return { x: renderer.getHeading(), halfWidth: renderer.getViewHalfWidth() * 0.85 };
}

async function creditTyping(credit) {
  const focus = typingFocus();
  if (hasRuntime) {
    chrome.runtime.sendMessage({ type: "typing-earn", ...credit, focus }).catch(() => {});
    return;
  }
  const pp = ppForChars(credit.chars);
  if (pp <= 0) return;
  if (devContributions == null) {
    devContributions = (await loadContributions()) ?? { focusPP: 0, domains: [], tasks: [], reading: [] };
  }
  if (devLifetime == null) {
    devLifetime = (await loadLifetime()) ?? { focusPP: 0, domains: [], tasks: [], reading: [] };
  }
  devContributions = addReadingContribution(devContributions, { ...credit, pp });
  devLifetime = addReadingContribution(devLifetime, { ...credit, pp });
  const prev = state.prestigeCount ?? 0;
  const prevState = state;
  state = earn(state, pp, { maxSteps: TYPING_STEPS_PER_WORD * Math.max(1, credit.words), focus });
  if (isForestComplete(state)) {
    state = prestige(state, { contributions: devContributions });
    devContributions = { focusPP: 0, domains: [], tasks: [], reading: [] };
  }
  updateHud();
  if ((state.prestigeCount ?? 0) > prev) {
    showPrestigeBanner(state.prestigeCount);
    applyPrestigeRewardGlow(prevState, state);
  }
  saveState(state);
  saveContributions(devContributions);
  saveLifetime(devLifetime);
}

const typingPanel = createTypingPanel({
  els: {
    dock: document.getElementById("typing-dock"),
    openBtn: document.getElementById("typing-open"),
    chooser: document.getElementById("typing-chooser"),
    chooserClose: document.getElementById("typing-chooser-close"),
    continueRow: document.getElementById("typing-continue-row"),
    searchForm: document.getElementById("typing-search-form"),
    search: document.getElementById("typing-search"),
    random: document.getElementById("typing-random"),
    topics: document.getElementById("typing-topics"),
    books: document.getElementById("typing-books"),
    status: document.getElementById("typing-status"),
    reader: document.getElementById("typing-reader"),
    source: document.getElementById("typing-source"),
    sectionSelect: document.getElementById("typing-section"),
    stats: document.getElementById("typing-stats"),
    skip: document.getElementById("typing-skip"),
    change: document.getElementById("typing-change"),
    close: document.getElementById("typing-close"),
    passage: document.getElementById("typing-passage"),
    figure: document.getElementById("typing-figure"),
    figureImg: document.getElementById("typing-figure-img"),
    figureCaption: document.getElementById("typing-figure-caption"),
    input: document.getElementById("typing-input"),
  },
  onCredit: (credit) => { creditTyping(credit); },
});

document.getElementById("typing-open")?.addEventListener("click", () => {
  if (typingPanel.isOpen()) typingPanel.close();
  else typingPanel.open();
});

// ── Onboarding ────────────────────────────────────────────────────────────────

async function grantPP(amount) {
  if (hasRuntime) {
    // Await the response so the SW finishes spending before the caller continues.
    // debugEarn spends immediately (no maxSteps cap), bypassing the drip bank.
    await chrome.runtime.sendMessage({ type: "debug-earn", amount }).catch(() => {});
  } else {
    state = earn(state, amount);
    updateHud();
    await saveState(state);
  }
}

const onboarding = createOnboarding({
  overlay: els.onboardingOverlay,
  coach: els.onboardingCoach,
  getState: () => state,
  setState: (next) => { state = next; updateHud(); },
  saveState,
  hasRuntime,
  els: { settings: els.settings, battle: els.battle },
  settingsPanel,
  saveFocusSettings,
  saveWhitelist,
  loadWhitelist,
  saveOnboarding,
  grantPP,
  grantReward,
  pickOnboardingChoices,
  pickFirstPlant,
  DEFAULT_FOCUS_SETTINGS,
  startTaskMode: async (durationMinutes, name) => {
    try {
      if (hasRuntime && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        await chrome.runtime.sendMessage({ type: 'start-task-mode', durationMinutes, name });
      }
    } catch { /* dev preview */ }
  },
});

// TODO(remove before release): dev skip button — bypasses tutorial and
// randomly grants one plant + one animal so a fresh first-run state is set.
els.onboardingSkipDev.addEventListener("click", async () => {
  const reward = randomReward(state);
  state = grantReward(state, { ...reward, timestamp: Date.now(), history: null });
  updateHud();
  await saveState(state);
  await saveOnboarding({ completed: true });
  els.onboardingOverlay.hidden = true;
  els.onboardingCoach.hidden = true;
});

init();
