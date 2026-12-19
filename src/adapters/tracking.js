// Tracking adapter — the service-worker brain that turns real browsing into PP.
//
// Adapter layer: this is where chrome.tabs / chrome.windows / chrome.idle /
// chrome.alarms meet the pure reducers. It computes a single "current
// qualifying domain" from the active Focus Options,
// feeds it to computeAccrual(), converts credited time to PP via the economy,
// and persists. The service worker is the SINGLE WRITER of game state; open
// forest tabs are viewers that live-update via chrome.storage.onChanged.
//
// MV3 workers are ephemeral, so there is no running timer: we flush on every
// relevant event and on a 30-second alarm, and persist the in-progress session
// to chrome.storage.session so a respawned worker resumes correctly.

import { ppFromActiveMs, createGameState, earn, spend, isForestComplete, migrateGameState, prestige, DRIP_MS, GROWTH_STEPS_PER_DRIP } from '../core/economy.js';
import { isWhitelisted, domainOf, DEFAULT_WHITELIST } from '../core/whitelist.js';
import { computeAccrual } from '../core/tracking.js';
import { addReadingContribution } from '../core/productivity.js';
import { ppForChars, TYPING_STEPS_PER_WORD } from '../typing/typing.js';
import {
  loadState,
  saveState,
  loadSession,
  saveSession,
  loadStatus,
  saveStatus,
  loadWhitelist,
  subscribeWhitelist,
  loadFocusSettings,
  subscribeFocusSettings,
  DEFAULT_FOCUS_SETTINGS,
  loadTaskMode,
  saveTaskMode,
  subscribeTaskMode,
  loadContributions,
  saveContributions,
  loadLifetime,
  saveLifetime,
  loadLastGrowAt,
  saveLastGrowAt,
} from './storage.js';

const ALARM = 'forest-tick';
const ALARM_TASK_END = 'task-mode-end';
const IDLE_SECONDS_DEFAULT = 120;
const TASK_MODE_DOMAIN = 'task mode';
export const TRACKING_ALARM_PERIOD_MINUTES = 0.5;
// Max ms of drip backlog to consider per release call. Caps edge cases (e.g. SW
// restart) without changing normal behaviour — PP affordability already limits
// how many steps actually land.
const MAX_DRIP_LOOKBACK_MS = DRIP_MS * 8;

// Active whitelist — starts as the default, updated from storage once loaded
// and kept current via subscribeWhitelist. Using a let here (not a constant)
// is intentional: the options page writes the user's list and the SW must pick
// it up without restarting.
let activeWhitelist = DEFAULT_WHITELIST;

// Focus settings and task mode — mirrored in-memory like the whitelist.
let activeFocusSettings = { ...DEFAULT_FOCUS_SETTINGS };
let activeTaskMode = { endsAt: null, name: null };

function normalizeFocusSettings(stored) {
  return {
    ...DEFAULT_FOCUS_SETTINGS,
    ...(stored ?? {}),
  };
}

function isTaskModeActive(now) {
  return activeTaskMode.endsAt != null && now < activeTaskMode.endsAt;
}

// PP generation is enabled when at least one source is active.
function ppGenerationEnabled(now) {
  return activeFocusSettings.idleTracker ||
    activeFocusSettings.whitelistTracking ||
    isTaskModeActive(now);
}

// In-memory mirrors so a warm worker avoids re-reading storage every event.
// `undefined` means "not loaded yet this worker lifetime" (cold start).
let inMemorySession;
let inMemoryStatus;
// Per-prestige-cycle and lifetime contribution accumulators.
let inMemoryContributions;
let inMemoryLifetime;
// Timestamp of the last drip-growth release; null = not yet loaded this lifetime.
let inMemoryLastGrowAt = null;

// Serialize all writes through one tiny async lock. JS is single-threaded but
// the load→modify→save dance is async, so without this two events could
// interleave and clobber each other's read-modify-write of the game state.
let lock = Promise.resolve();
function withLock(fn) {
  const run = lock.then(fn, fn);
  lock = run.then(() => {}, () => {});
  return run;
}

function emptyContributions() {
  return { focusPP: 0, domains: [], tasks: [], reading: [] };
}

// Most characters one typing-earn message may credit. The page sends one
// message per finished word, so this only guards against a malformed message.
const MAX_TYPING_CHARS_PER_MESSAGE = 400;

// Return a new contributions object with `pp` added to the right bucket.
// source: 'task' | 'focus'. domain is the qualifying hostname from resolveDomain
// (a whitelisted site hostname or 'idle-tracker') — only meaningful for focus earns.
function addToContributions(base, source, domain, taskName, pp) {
  if (source === 'task') {
    const name = taskName || '';
    const found = base.tasks.find((t) => t.name === name);
    const tasks = found
      ? base.tasks.map((t) => t.name === name ? { name, pp: t.pp + pp } : t)
      : [...base.tasks, { name, pp }];
    return { ...base, tasks };
  }
  if (source === 'focus') {
    if (domain && domain !== 'idle-tracker') {
      // Whitelisted site: accumulate per full hostname so the display layer
      // can strip subdomains while keeping internal data precise.
      const existing = (base.domains ?? []).find((d) => d.domain === domain);
      const domains = existing
        ? (base.domains ?? []).map((d) => d.domain === domain ? { domain, pp: d.pp + pp } : d)
        : [...(base.domains ?? []), { domain, pp }];
      return { ...base, domains };
    }
    // Idle-tracker or unattributed focus goes into the general pool.
    return { ...base, focusPP: base.focusPP + pp };
  }
  return base;
}

// Check idle state only. Returns true when the machine is actively in use.
async function isNotIdle() {
  const threshold = activeFocusSettings.idleThreshold ?? IDLE_SECONDS_DEFAULT;
  try {
    return (await chrome.idle.queryState(threshold)) === 'active';
  } catch {
    return true; // treat query failure as active
  }
}

// True only when at least one forest page is open in some tab/window. This is
// the master gate on ALL tracking and growth: a closed forest page means zero
// accrual and zero growth, no matter the Focus Options. We detect it directly
// from the tab list (not a page heartbeat) so it stays accurate even when Chrome
// throttles or freezes a backgrounded forest tab's timers. Fails CLOSED (returns
// false) if the tabs API is unavailable, so privacy is the safe default.
async function isForestPageOpen() {
  try {
    const base = chrome.runtime.getURL('src/newtab/newtab.html');
    const tabs = await chrome.tabs.query({ url: base });
    return Array.isArray(tabs) && tabs.length > 0;
  } catch {
    return false;
  }
}

// Returns the focused active-tab URL, or null if no Chrome window has focus.
async function focusedTabUrl() {
  let win;
  try {
    win = await chrome.windows.getLastFocused();
  } catch {
    return null;
  }
  if (!win || !win.focused) return null;

  let tabs;
  try {
    tabs = await chrome.tabs.query({ active: true, windowId: win.id });
  } catch {
    return null;
  }
  return (tabs && tabs[0] && tabs[0].url) || null;
}

// Whitelisted Website Tracking: focused window + whitelisted site. When Idle
// Activity Tracking is also enabled, activity is required too.
async function currentQualifyingDomain({ requireActivity } = {}) {
  if (requireActivity && !(await isNotIdle())) return null;
  const url = await focusedTabUrl();
  if (!url) return null;
  return isWhitelisted(url, activeWhitelist) ? domainOf(url) : null;
}

// Idle Tracker: machine actively in use — no focus or whitelist requirement.
async function currentQualifyingDomainIdleTracker() {
  if (!(await isNotIdle())) return null;
  return 'idle-tracker';
}

// Task Mode: a committed timer earns PP regardless of Focus Options, idle
// state, current site, or focused window.
async function currentQualifyingDomainTaskMode() {
  return TASK_MODE_DOMAIN;
}

// Pick the right domain resolver based on which PP sources are active.
// Whitelist tracking takes precedence when both passive sources are ON. In
// that combined mode, idle activity becomes an additional requirement.
async function resolveDomain(now) {
  if (!ppGenerationEnabled(now)) return null;
  if (isTaskModeActive(now)) return currentQualifyingDomainTaskMode();

  if (activeFocusSettings.whitelistTracking) {
    return currentQualifyingDomain({
      requireActivity: activeFocusSettings.idleTracker,
    });
  }

  // Idle tracker only: earn PP whenever the machine is actively in use.
  if (activeFocusSettings.idleTracker) return currentQualifyingDomainIdleTracker();

  return null;
}

// Credit PP into the game state. NOT locked — callers must already hold it.
// Banks all earned PP (maxSteps: 0) so releaseGrowth can spend it on a smooth
// drip cadence. source: 'task' | 'focus' | null (null = debug, not tracked).
async function earnInto(pp, { source = null, domain = null, taskName = null } = {}) {
  if (pp <= 0) return;

  let state = migrateGameState((await loadState()) ?? createGameState());

  // Load contribution accumulators lazily on first earn per worker lifetime.
  if (inMemoryContributions === undefined) {
    inMemoryContributions = (await loadContributions()) ?? emptyContributions();
  }
  if (inMemoryLifetime === undefined) {
    inMemoryLifetime = (await loadLifetime()) ?? emptyContributions();
  }

  // Accumulate only for real (non-debug) earns.
  if (source) {
    inMemoryContributions = addToContributions(inMemoryContributions, source, domain, taskName, pp);
    inMemoryLifetime = addToContributions(inMemoryLifetime, source, domain, taskName, pp);
  }

  // Bank PP without spending — releaseGrowth handles the timed drip.
  state = earn(state, pp, { maxSteps: 0 });

  await saveState(state);
  if (source) {
    await saveContributions(inMemoryContributions);
    await saveLifetime(inMemoryLifetime);
  }
}

// Spend banked PP on growth steps that are "due" based on wall-clock time.
// NOT locked — callers must already hold it. Called from both flush() (30s
// alarm) and the grow-tick message handler (page-open drip) — but only ever
// while a forest page is open; flush() skips it entirely when none is.
async function _releaseGrowthUnlocked(now) {
  // Lazy-load the last-release timestamp. Subtract one DRIP_MS on first load
  // so the very first call yields one step rather than skipping it.
  if (inMemoryLastGrowAt === null) {
    inMemoryLastGrowAt = (await loadLastGrowAt()) ?? (now - DRIP_MS);
  }

  const elapsed = Math.min(now - inMemoryLastGrowAt, MAX_DRIP_LOOKBACK_MS);
  const stepsDue = Math.floor(elapsed / DRIP_MS);

  // Advance the clock by exactly the time consumed, carrying the fractional
  // remainder forward. Do NOT jump to `now` — that resets the carry and causes
  // rapid flush() calls (tab switch, focus change) to reset the drip cadence.
  inMemoryLastGrowAt += stepsDue * DRIP_MS;
  await saveLastGrowAt(inMemoryLastGrowAt);

  if (stepsDue <= 0) return;

  let state = migrateGameState((await loadState()) ?? createGameState());
  if (state.pp <= 0) return;

  // Lazy-load contributions if not already cached.
  if (inMemoryContributions === undefined) {
    inMemoryContributions = (await loadContributions()) ?? emptyContributions();
  }

  const result = spend(state.forest, state.pp, { maxSteps: stepsDue * GROWTH_STEPS_PER_DRIP });
  if (result.steps.length === 0) return;

  state = { ...state, forest: result.forest, pp: result.pp };

  if (isForestComplete(state)) {
    state = prestige(state, { contributions: inMemoryContributions });
    inMemoryContributions = emptyContributions();
    await saveContributions(inMemoryContributions);
  }

  await saveState(state);
}

function localDateString(now) {
  const d = new Date(now);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

// Update the viewer-facing readout. NOT locked — callers hold the lock. Only
// persists when something actually changed, to keep storage writes modest.
async function updateStatus(now, domain, earnedNow) {
  const today = localDateString(now);
  let status =
    inMemoryStatus ?? (await loadStatus()) ?? { date: today, todayPP: 0, domain: null };
  if (status.date !== today) status = { date: today, todayPP: 0, domain: null };

  const next = {
    date: today,
    todayPP: status.todayPP + earnedNow,
    domain: domain ?? null,
  };
  if (
    !inMemoryStatus ||
    inMemoryStatus.date !== next.date ||
    inMemoryStatus.todayPP !== next.todayPP ||
    inMemoryStatus.domain !== next.domain
  ) {
    inMemoryStatus = next;
    await saveStatus(next);
  }
}

// The one operation: figure out what qualifies now, bank the elapsed time, and
// roll the session + status forward. Idempotent enough to call on any event.
function flush() {
  return withLock(async () => {
    const now = Date.now();

    // Expire task mode if its timer has run out.
    if (activeTaskMode.endsAt != null && now >= activeTaskMode.endsAt) {
      activeTaskMode = { endsAt: null, name: null };
      await saveTaskMode({ endsAt: null });
    }

    // Master gate: a closed forest page means zero tracking and zero growth.
    // With no open page the qualifying domain is forced to null, which closes
    // any in-progress session (crediting only the small tail up to this flush)
    // and credits nothing thereafter — so leaving the forest closed for an hour
    // accrues nothing, and nothing grows in the background.
    const pageOpen = await isForestPageOpen();

    const domain = pageOpen ? await resolveDomain(now) : null;
    const session =
      inMemorySession !== undefined ? inMemorySession : await loadSession();

    const { accruedMs, accruedDomain, nextSession } = computeAccrual(session, domain, now);

    inMemorySession = nextSession;
    await saveSession(nextSession);

    const earnedNow = ppFromActiveMs(accruedMs);

    // Determine which productivity bucket this earn belongs to.
    const isTask = accruedDomain === TASK_MODE_DOMAIN;
    const source = accruedDomain ? (isTask ? 'task' : 'focus') : null;
    const earnedTaskName = isTask ? (activeTaskMode.name ?? '') : null;

    await earnInto(earnedNow, { source, domain: accruedDomain, taskName: earnedTaskName });
    await updateStatus(now, domain, earnedNow);

    // Release growth only while a forest page is open. When it is closed, hold
    // the drip clock at `now` so no backlog builds up to burst-release on the
    // next open — growth simply pauses with the page.
    if (pageOpen) {
      await _releaseGrowthUnlocked(now);
    } else {
      inMemoryLastGrowAt = now;
      await saveLastGrowAt(now);
    }
  });
}

// Start a task mode session for `durationMinutes` with an activity `name`.
// Replaces any existing session.
function startTaskMode(durationMinutes, name) {
  return withLock(async () => {
    const now = Date.now();
    const endsAt = now + Math.max(1, durationMinutes) * 60 * 1000;
    const taskName = String(name || '').trim();
    activeTaskMode = { endsAt, name: taskName };
    await saveTaskMode({ endsAt, name: taskName });
    // One-shot alarm so the SW wakes precisely at expiry to clean up.
    try {
      chrome.alarms.create(ALARM_TASK_END, { when: endsAt });
    } catch { /* alarm API unavailable in dev */ }

    const session =
      inMemorySession !== undefined ? inMemorySession : await loadSession();
    const domain = await resolveDomain(now);
    const { accruedMs, accruedDomain, nextSession } = computeAccrual(session, domain, now);

    inMemorySession = nextSession;
    await saveSession(nextSession);

    const earnedNow = ppFromActiveMs(accruedMs);
    const isTask = accruedDomain === TASK_MODE_DOMAIN;
    const source = accruedDomain ? (isTask ? 'task' : 'focus') : null;
    await earnInto(earnedNow, {
      source,
      domain: accruedDomain,
      taskName: isTask ? taskName : null,
    });
    await updateStatus(now, domain, earnedNow);
  });
}

// Cancel only the active timer. Growth already earned by prior task ticks stays,
// but cancel does not cash out the partial interval since the last tick.
function cancelTaskMode() {
  return withLock(async () => {
    const now = Date.now();
    activeTaskMode = { endsAt: null, name: null };
    await saveTaskMode({ endsAt: null });
    try {
      await chrome.alarms.clear(ALARM_TASK_END);
    } catch { /* alarm API unavailable in dev */ }

    const domain = await resolveDomain(now);
    const nextSession = domain ? { domain, startedAt: now } : null;

    inMemorySession = nextSession;
    await saveSession(nextSession);
    await updateStatus(now, domain, 0);
  });
}

// Typing: the forest page credits correctly typed words from a reading. Typing
// always earns — it is explicit effort, like Task Mode, so it ignores Focus
// Options — and it spends growth *immediately*, biased toward the slice of the
// ring the player is facing (`focus`), so each word visibly grows something on
// screen. Any PP the capped steps can't use stays banked and drips as usual.
function typingEarn(msg) {
  return withLock(async () => {
    const now = Date.now();
    const chars = Math.min(MAX_TYPING_CHARS_PER_MESSAGE, Math.max(0, Number(msg?.chars) || 0));
    const words = Math.max(1, Math.floor(Number(msg?.words) || 1));
    const pp = ppForChars(chars);
    if (pp <= 0) return;

    if (inMemoryContributions === undefined) {
      inMemoryContributions = (await loadContributions()) ?? emptyContributions();
    }
    if (inMemoryLifetime === undefined) {
      inMemoryLifetime = (await loadLifetime()) ?? emptyContributions();
    }
    const reading = {
      title: msg?.title,
      section: msg?.section,
      source: msg?.source,
      url: msg?.url,
      pp,
      words,
    };
    inMemoryContributions = addReadingContribution(inMemoryContributions, reading);
    inMemoryLifetime = addReadingContribution(inMemoryLifetime, reading);

    let state = migrateGameState((await loadState()) ?? createGameState());
    state = earn(state, pp, { maxSteps: TYPING_STEPS_PER_WORD * words, focus: msg?.focus ?? null });

    if (isForestComplete(state)) {
      state = prestige(state, { contributions: inMemoryContributions });
      inMemoryContributions = emptyContributions();
    }

    await saveState(state);
    await saveContributions(inMemoryContributions);
    await saveLifetime(inMemoryLifetime);
    await updateStatus(now, inMemoryStatus?.domain ?? null, pp);
  });
}

// Debug "+PP": the new-tab page routes its button here so the SW stays the
// single writer. Credited as a flat earn, outside the time-tracking path.
function debugEarn(amount) {
  return withLock(async () => {
    const pp = Math.max(0, Number(amount) || 0);
    if (pp <= 0) return;
    // Debug earn bypasses the drip — spend immediately (no maxSteps cap).
    // Not tracked toward productivity history (source = null).
    let state = migrateGameState((await loadState()) ?? createGameState());
    state = earn(state, pp);
    if (inMemoryContributions === undefined) {
      inMemoryContributions = (await loadContributions()) ?? emptyContributions();
    }
    if (isForestComplete(state)) {
      state = prestige(state, { contributions: inMemoryContributions });
      inMemoryContributions = emptyContributions();
      await saveContributions(inMemoryContributions);
    }
    await saveState(state);
  });
}

// Debug reset: wipe all state back to a fresh run. The SW stays the single
// writer so the new-tab viewer picks up the cleared state via onChanged.
function debugReset() {
  return withLock(async () => {
    inMemorySession = null;
    inMemoryStatus = null;
    inMemoryContributions = emptyContributions();
    inMemoryLifetime = emptyContributions();
    await saveSession(null);
    await saveStatus(null);
    await saveState(createGameState());
    await saveContributions(inMemoryContributions);
    await saveLifetime(inMemoryLifetime);
  });
}

// Register all listeners synchronously at worker startup so the worker can be
// woken by any of them. Safe to call once from background.js.
export function register() {
  // Load the user's saved whitelist (if any) and keep it current.
  loadWhitelist().then((stored) => {
    if (Array.isArray(stored)) activeWhitelist = stored;
  });
  subscribeWhitelist((stored) => {
    activeWhitelist = Array.isArray(stored) ? stored : DEFAULT_WHITELIST;
  });

  // Load focus settings and task mode state, keep them current.
  loadFocusSettings().then((stored) => {
    activeFocusSettings = normalizeFocusSettings(stored);
  });
  subscribeFocusSettings((stored) => {
    activeFocusSettings = normalizeFocusSettings(stored);
    try {
      const threshold = activeFocusSettings.idleThreshold ?? IDLE_SECONDS_DEFAULT;
      chrome.idle.setDetectionInterval(threshold);
    } catch { /* no idle permission */ }
  });
  loadTaskMode().then((stored) => {
    if (stored && stored.endsAt != null) activeTaskMode = stored;
  });
  subscribeTaskMode((stored) => {
    activeTaskMode = stored ?? { endsAt: null, name: null };
  });

  // Idle threshold + periodic tick. setDetectionInterval/create are idempotent.
  try {
    const threshold = activeFocusSettings.idleThreshold ?? IDLE_SECONDS_DEFAULT;
    chrome.idle.setDetectionInterval(threshold);
  } catch {
    /* idle permission missing — tracking still works, just no idle guard */
  }
  chrome.alarms.create(ALARM, { periodInMinutes: TRACKING_ALARM_PERIOD_MINUTES });

  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === ALARM || alarm.name === ALARM_TASK_END) flush();
  });

  // Active tab / URL / focus / idle all change what qualifies → re-evaluate.
  chrome.tabs.onActivated.addListener(() => flush());
  chrome.tabs.onUpdated.addListener((_id, changeInfo, tab) => {
    if (tab && tab.active && (changeInfo.url || changeInfo.status === 'complete')) {
      flush();
    }
  });
  chrome.windows.onFocusChanged.addListener(() => flush());
  chrome.idle.onStateChanged.addListener(() => flush());
  // Closing a tab can take the last forest page with it. Re-evaluate so tracking
  // and growth stop immediately when no forest page remains open (the active-tab
  // case already re-evaluates via onActivated; this also covers background ones).
  chrome.tabs.onRemoved.addListener(() => flush());

  // Fresh-install / browser-start: make sure the tick exists and take a first
  // reading so a session opens promptly if a productive tab is already up.
  chrome.runtime.onInstalled.addListener(() => {
    chrome.alarms.create(ALARM, { periodInMinutes: TRACKING_ALARM_PERIOD_MINUTES });
    flush();
  });
  chrome.runtime.onStartup.addListener(() => {
    chrome.alarms.create(ALARM, { periodInMinutes: TRACKING_ALARM_PERIOD_MINUTES });
    flush();
  });

  // Messages from UI pages (the SW stays the single writer).
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === 'debug-earn') {
      debugEarn(msg.amount).then(() => sendResponse({ ok: true }));
      return true;
    }
    if (msg && msg.type === 'debug-reset') {
      debugReset().then(() => sendResponse({ ok: true }));
      return true;
    }
    if (msg && msg.type === 'start-task-mode') {
      startTaskMode(Number(msg.durationMinutes) || 25, msg.name || '')
        .then(() => sendResponse({ ok: true }));
      return true;
    }
    if (msg && msg.type === 'cancel-task-mode') {
      cancelTaskMode().then(() => sendResponse({ ok: true }));
      return true;
    }
    if (msg && msg.type === 'typing-earn') {
      typingEarn(msg).then(() => sendResponse({ ok: true }));
      return true;
    }
    if (msg && msg.type === 'grow-tick') {
      // Page-open drip: release one step's worth of banked PP.
      withLock(() => _releaseGrowthUnlocked(Date.now()))
        .then(() => sendResponse({ ok: true }));
      return true;
    }
  });
}
