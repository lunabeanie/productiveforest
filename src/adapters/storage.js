// Storage adapter — load/save the game state and the tracking side-channels.
//
// This is the ONLY place chrome.* is touched, so core stays pure. When
// chrome.storage isn't available (e.g. opening the page directly over http
// during development) it falls back to localStorage / memory. Either way the
// data never leaves the device.
//
// Three pieces of state live here:
//   KEY         (local)   — the game state (the forest). The service worker is
//                           the single writer; the new-tab page is a viewer.
//   SESSION_KEY (session) — the in-progress tracking session {domain,startedAt}.
//                           Service-worker-internal; survives SW suspension so a
//                           respawned worker resumes crediting from the real
//                           start. Cleared when the browser restarts.
//   STATUS_KEY  (local)   — a small viewer-facing readout {date,todayPP,domain}
//                           for the live "🌿 growing — <domain>" indicator.

const KEY = 'productive-forest:state';
const SESSION_KEY = 'productive-forest:session';
const STATUS_KEY = 'productive-forest:status';

const hasChromeStorage =
  typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
const hasChromeSession =
  typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session;

// ---- Game state (local) ----------------------------------------------------

export async function loadState() {
  return loadLocal(KEY);
}

export async function saveState(state) {
  return saveLocal(KEY, state);
}

// Subscribe to game-state changes (viewers re-render on this). Returns an
// unsubscribe function.
export function subscribeState(callback) {
  return onLocalKey(KEY, callback);
}

// ---- Live status readout (local) -------------------------------------------

export async function loadStatus() {
  return loadLocal(STATUS_KEY);
}

export async function saveStatus(status) {
  return saveLocal(STATUS_KEY, status);
}

export function subscribeStatus(callback) {
  return onLocalKey(STATUS_KEY, callback);
}

// ---- Whitelist (local) -----------------------------------------------------
// null means "not customised yet — use DEFAULT_WHITELIST". An array (including
// an empty one) is the user's explicit list and overrides the default entirely.

const WHITELIST_KEY = 'productive-forest:whitelist';

export async function loadWhitelist() {
  return loadLocal(WHITELIST_KEY);
}

export async function saveWhitelist(list) {
  return saveLocal(WHITELIST_KEY, list);
}

export function subscribeWhitelist(callback) {
  return onLocalKey(WHITELIST_KEY, callback);
}

// ---- Tracking session (session storage) ------------------------------------

let memorySession = null; // fallback when chrome.storage.session is unavailable
let memoryLastGrowAt = null;

export async function loadSession() {
  try {
    if (hasChromeSession) {
      const out = await chrome.storage.session.get(SESSION_KEY);
      return out[SESSION_KEY] ?? null;
    }
    return memorySession;
  } catch (err) {
    console.warn('[forest] loadSession failed:', err);
    return null;
  }
}

export async function saveSession(session) {
  try {
    if (hasChromeSession) {
      await chrome.storage.session.set({ [SESSION_KEY]: session });
    } else {
      memorySession = session;
    }
  } catch (err) {
    console.warn('[forest] saveSession failed:', err);
  }
}

// Timestamp of the last drip-growth release. Lives in session storage so it
// resets on browser restart (which is fine — the drip just starts fresh).
const LAST_GROW_KEY = 'productive-forest:last-grow-at';

export async function loadLastGrowAt() {
  try {
    if (hasChromeSession) {
      const out = await chrome.storage.session.get(LAST_GROW_KEY);
      return out[LAST_GROW_KEY] ?? null;
    }
    return memoryLastGrowAt;
  } catch {
    return null;
  }
}

export async function saveLastGrowAt(ts) {
  try {
    if (hasChromeSession) {
      await chrome.storage.session.set({ [LAST_GROW_KEY]: ts });
    } else {
      memoryLastGrowAt = ts;
    }
  } catch {}
}

// ---- Focus settings (local) -----------------------------------------------
// Controls whether passive PP sources are active; also stores default task duration.

const FOCUS_SETTINGS_KEY = 'productive-forest:focus-settings';

export const DEFAULT_FOCUS_SETTINGS = {
  idleTracker: true,
  whitelistTracking: true,
  taskDuration: 25,
  idleEnabled: true,
  idleThreshold: 120,
};

export async function loadFocusSettings() {
  return loadLocal(FOCUS_SETTINGS_KEY);
}

export async function saveFocusSettings(settings) {
  return saveLocal(FOCUS_SETTINGS_KEY, settings);
}

export function subscribeFocusSettings(callback) {
  return onLocalKey(FOCUS_SETTINGS_KEY, callback);
}

// ---- Task mode (local) ----------------------------------------------------
// { endsAt: number | null } — endsAt is a Unix ms timestamp; null means inactive.

const TASK_MODE_KEY = 'productive-forest:task-mode';
const BATTLE_PARTY_KEY = 'productive-forest:battle-party';

export async function loadTaskMode() {
  return loadLocal(TASK_MODE_KEY);
}

export async function saveTaskMode(taskMode) {
  return saveLocal(TASK_MODE_KEY, taskMode);
}

export function subscribeTaskMode(callback) {
  return onLocalKey(TASK_MODE_KEY, callback);
}

// ---- Battle party (local) --------------------------------------------------
// Array of creature ids selected for battle. The viewer owns this preference;
// the service worker still remains the single writer of game-state growth.

export async function loadBattleParty() {
  return loadLocal(BATTLE_PARTY_KEY);
}

export async function saveBattleParty(ids) {
  return saveLocal(BATTLE_PARTY_KEY, ids);
}

export function subscribeBattleParty(callback) {
  return onLocalKey(BATTLE_PARTY_KEY, callback);
}

// ---- Custom sprites (local) ------------------------------------------------
// Player-drawn pixel-art overrides from the in-game editor. A flat map keyed by
// `${type}:${frame}` -> { pixels, enabled }. Viewer-side only (like the battle
// party); never affects core game state — it's purely visual. See
// src/render/spriteModel.js for the shape and the renderer override resolver.

const CUSTOM_SPRITES_KEY = 'productive-forest:custom-sprites';

export async function loadCustomSprites() {
  return loadLocal(CUSTOM_SPRITES_KEY);
}

export async function saveCustomSprites(map) {
  return saveLocal(CUSTOM_SPRITES_KEY, map);
}

export function subscribeCustomSprites(callback) {
  return onLocalKey(CUSTOM_SPRITES_KEY, callback);
}

// ---- Research journal (local) ----------------------------------------------
// Player-entered "Busy Badges" research progress. Viewer-side only (like the
// battle party / custom sprites); never affects core game state. Shape lives in
// src/research/research.js: { entries: { [category:itemKey]: { values, locked,
// completedAt } } }.

const RESEARCH_KEY = 'productive-forest:research';

export async function loadResearch() {
  return loadLocal(RESEARCH_KEY);
}

export async function saveResearch(progress) {
  return saveLocal(RESEARCH_KEY, progress);
}

export function subscribeResearch(callback) {
  return onLocalKey(RESEARCH_KEY, callback);
}

// ---- Contribution tracking (local) ----------------------------------------
// currentForestContributions: PP earned this prestige cycle, split by source.
// lifetime: cumulative totals, never resets.
// Shape: { focusPP: number, tasks: [{ name: string, pp: number }] }

const CONTRIBUTIONS_KEY = 'productive-forest:contributions';
const LIFETIME_KEY = 'productive-forest:lifetime';

export async function loadContributions() {
  return loadLocal(CONTRIBUTIONS_KEY);
}

export async function saveContributions(data) {
  return saveLocal(CONTRIBUTIONS_KEY, data);
}

export async function loadLifetime() {
  return loadLocal(LIFETIME_KEY);
}

export async function saveLifetime(data) {
  return saveLocal(LIFETIME_KEY, data);
}

// ---- Onboarding flag (local) -----------------------------------------------
// { completed: boolean } — set once when the first-run tutorial finishes.

const ONBOARDING_KEY = 'productive-forest:onboarding';

export async function loadOnboarding() {
  return loadLocal(ONBOARDING_KEY);
}

export async function saveOnboarding(data) {
  return saveLocal(ONBOARDING_KEY, data);
}

export function subscribeOnboarding(callback) {
  return onLocalKey(ONBOARDING_KEY, callback);
}

// ---- Reading bookmarks (viewer-side, typing panel) -------------------------
// { last: { kind: 'wiki'|'book', id }, works: { [workKey]: { section, para } } }
// Where you left off in each article/book. Never affects core game state.

const READING_PROGRESS_KEY = 'productive-forest:reading-progress';

export async function loadReadingProgress() {
  return loadLocal(READING_PROGRESS_KEY);
}

export async function saveReadingProgress(data) {
  return saveLocal(READING_PROGRESS_KEY, data);
}

// ---- Shared local-storage plumbing -----------------------------------------

async function loadLocal(key) {
  try {
    if (hasChromeStorage) {
      const out = await chrome.storage.local.get(key);
      return out[key] ?? null;
    }
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch (err) {
    console.warn('[forest] load failed:', key, err);
    return null;
  }
}

async function saveLocal(key, value) {
  try {
    if (hasChromeStorage) {
      await chrome.storage.local.set({ [key]: value });
    } else {
      localStorage.setItem(key, JSON.stringify(value));
    }
  } catch (err) {
    console.warn('[forest] save failed:', key, err);
  }
}

// Call `callback(newValue)` whenever a single local key changes. Inside the
// extension this rides chrome.storage.onChanged (the SW writes, viewers hear
// it). Outside it, the dev fallback uses cross-tab `storage` events (same-tab
// writes don't fire one — that's fine, the writer already has the value).
function onLocalKey(key, callback) {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    const handler = (changes, area) => {
      if (area === 'local' && changes[key]) {
        callback(changes[key].newValue ?? null);
      }
    };
    chrome.storage.onChanged.addListener(handler);
    return () => chrome.storage.onChanged.removeListener(handler);
  }
  if (typeof window !== 'undefined') {
    const handler = (e) => {
      if (e.key !== key) return;
      try {
        callback(e.newValue ? JSON.parse(e.newValue) : null);
      } catch {
        callback(null);
      }
    };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }
  return () => {};
}
