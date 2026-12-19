import { PP_PER_MINUTE } from '../core/economy.js';
import { formatPPDuration, summarizeContributions } from '../core/productivity.js';
import { DEFAULT_WHITELIST, domainOf } from '../core/whitelist.js';
import {
  loadWhitelist,
  saveWhitelist,
  loadFocusSettings,
  saveFocusSettings,
  DEFAULT_FOCUS_SETTINGS,
  loadTaskMode,
  saveTaskMode,
  subscribeTaskMode,
  loadLifetime,
} from '../adapters/storage.js';

const FULL_FOREST_PP = 2760;

export function createSettingsPanel({ overlay, closeButton, els, hasRuntime }) {
  let list = [...DEFAULT_WHITELIST];
  let pendingFocus = { ...DEFAULT_FOCUS_SETTINGS };
  let taskMode = { endsAt: null };
  let lockInPending = false;
  let cachedLifetime = null;

  // ---- Rate ---------------------------------------------------------------

  function renderRate() {
    const perHour = PP_PER_MINUTE * 60;
    const hoursToFill = Math.round(FULL_FOREST_PP / perHour);
    els.ratePerMin.textContent = PP_PER_MINUTE;
    els.ratePerHour.textContent = perHour;
    els.rateFullHours.textContent = `~${hoursToFill}`;
  }

  // ---- Productivity --------------------------------------------------------

  function renderProductivity(lifetime) {
    if (lifetime !== undefined) cachedLifetime = lifetime;
    const summary = summarizeContributions(cachedLifetime);

    if (!summary.hasProductivity) {
      els.productivityEmpty.hidden = false;
      els.productivityStats.hidden = true;
      return;
    }

    els.productivityEmpty.hidden = true;
    els.productivityStats.hidden = false;

    els.prodTotalTime.textContent = formatPPDuration(summary.totalPP);
    els.prodFocusTime.textContent = summary.totalFocusPP >= 1 ? formatPPDuration(summary.totalFocusPP) : '—';
    els.prodTaskTime.textContent = summary.taskPP >= 1 ? formatPPDuration(summary.taskPP) : '—';

    if (els.prodWordsTyped) {
      els.prodWordsTyped.textContent = summary.readingWords > 0 ? summary.readingWords.toLocaleString() : '—';
    }

    const rows = [...summary.readingEntries, ...summary.activityEntries];
    if (rows.length > 0) {
      els.prodActivities.hidden = false;
      els.prodActivityList.innerHTML = '';
      for (const entry of rows) {
        const row = document.createElement('div');
        row.className = 'prod-activity-row';

        const name = document.createElement('span');
        name.className = 'prod-activity-name';
        name.textContent = entry.label;
        name.title = entry.label;

        const time = document.createElement('span');
        time.className = 'prod-activity-time';
        time.textContent = entry.kind === 'reading'
          ? `${entry.words.toLocaleString()} words`
          : formatPPDuration(entry.pp);

        row.append(name, time);
        els.prodActivityList.appendChild(row);
      }
    } else {
      els.prodActivities.hidden = true;
    }
  }

  // ---- Chips ---------------------------------------------------------------

  function renderChips() {
    els.chips.innerHTML = '';
    for (const domain of list) {
      const chip = document.createElement('span');
      chip.className = 'chip';
      chip.textContent = domain;

      const btn = document.createElement('button');
      btn.className = 'chip-remove';
      btn.title = `Remove ${domain}`;
      btn.textContent = 'x';
      btn.addEventListener('click', () => removeDomain(domain));

      chip.appendChild(btn);
      els.chips.appendChild(chip);
    }
  }

  function showError(msg) {
    els.error.textContent = msg;
    els.error.hidden = false;
  }

  function clearError() {
    els.error.hidden = true;
  }

  function normalizeInput(raw) {
    let s = String(raw).trim().toLowerCase();
    s = s.replace(/^https?:\/\//, '');
    s = s.replace(/[/?#].*$/, '');
    s = s.replace(/:\d+$/, '');
    s = s.replace(/\.$/, '');
    return s;
  }

  function isValidEntry(entry) {
    return /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(entry);
  }

  async function addDomain(raw) {
    clearError();
    const entry = normalizeInput(raw);
    if (!entry) return;
    if (!isValidEntry(entry)) {
      showError(`"${entry}" doesn't look like a valid domain.`);
      return;
    }
    if (list.includes(entry)) {
      showError(`${entry} is already in the list.`);
      return;
    }
    list = [...list, entry];
    els.input.value = '';
    renderChips();
    await saveWhitelist(list);
  }

  async function removeDomain(domain) {
    list = list.filter((d) => d !== domain);
    renderChips();
    await saveWhitelist(list);
  }

  // ---- Focus Options -------------------------------------------------------

  function setToggle(btn, isOn) {
    btn.setAttribute('aria-checked', String(isOn));
  }

  function renderFocusOptions() {
    setToggle(els.idleTrackerToggle, pendingFocus.idleTracker);
    setToggle(els.whitelistTrackingToggle, pendingFocus.whitelistTracking);
    els.idleThreshold.value = pendingFocus.idleThreshold ?? DEFAULT_FOCUS_SETTINGS.idleThreshold;
    els.taskDuration.value = pendingFocus.taskDuration;
  }

  function isTaskActive() {
    return taskMode && taskMode.endsAt != null && taskMode.endsAt > Date.now();
  }

  function renderTaskMode() {
    const active = isTaskActive();
    els.cancelTaskBtn.disabled = !active;
    els.cancelTaskBtn.title = active
      ? 'Cancel the timer and resume normal Focus Options. No extra PP is awarded.'
      : 'No timed task is currently running.';
  }

  function hasActivity() {
    return els.activityInput.value.trim().length > 0;
  }

  function renderLockInBtn() {
    const enabled = hasActivity();
    els.lockInBtn.disabled = !enabled;
    els.lockInBtn.title = enabled ? '' : 'Enter an activity name first.';
  }

  function setLockInState(locked) {
    lockInPending = locked;
    els.lockInBtn.textContent = locked ? 'Locked In ✓' : 'Lock In Task';
    els.lockInBtn.classList.toggle('locked', locked);
    renderLockInBtn();
  }

  function showFocusStatus(msg) {
    els.focusStatus.textContent = msg;
    els.focusStatus.hidden = false;
    clearTimeout(showFocusStatus._timer);
    showFocusStatus._timer = setTimeout(() => { els.focusStatus.hidden = true; }, 3000);
  }

  // ---- Event wiring --------------------------------------------------------

  els.idleTrackerToggle.addEventListener('click', () => {
    pendingFocus = { ...pendingFocus, idleTracker: !pendingFocus.idleTracker };
    setToggle(els.idleTrackerToggle, pendingFocus.idleTracker);
  });

  els.whitelistTrackingToggle.addEventListener('click', () => {
    pendingFocus = { ...pendingFocus, whitelistTracking: !pendingFocus.whitelistTracking };
    setToggle(els.whitelistTrackingToggle, pendingFocus.whitelistTracking);
  });

  els.idleThreshold.addEventListener('input', () => {
    const val = Math.max(15, Math.min(3600, parseInt(els.idleThreshold.value, 10) || DEFAULT_FOCUS_SETTINGS.idleThreshold));
    pendingFocus = { ...pendingFocus, idleThreshold: val };
  });

  els.taskDuration.addEventListener('input', () => {
    if (lockInPending) setLockInState(false);
  });

  els.activityInput.addEventListener('input', () => {
    if (lockInPending && !hasActivity()) setLockInState(false);
    renderLockInBtn();
  });

  els.lockInBtn.addEventListener('click', () => setLockInState(!lockInPending));

  els.cancelTaskBtn.addEventListener('click', async () => {
    if (!isTaskActive()) return;
    try {
      if (hasRuntime && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
        await chrome.runtime.sendMessage({ type: 'cancel-task-mode' });
      } else {
        await saveTaskMode({ endsAt: null });
      }
    } catch { /* dev preview */ }
    taskMode = { endsAt: null };
    setLockInState(false);
    renderTaskMode();
    showFocusStatus('Task Mode canceled. Normal Focus Options resumed.');
  });

  els.saveSettingsBtn.addEventListener('click', async () => {
    const duration = Math.max(1, parseInt(els.taskDuration.value, 10) || DEFAULT_FOCUS_SETTINGS.taskDuration);
    els.taskDuration.value = duration;
    const threshold = Math.max(15, Math.min(3600, parseInt(els.idleThreshold.value, 10) || DEFAULT_FOCUS_SETTINGS.idleThreshold));
    els.idleThreshold.value = threshold;
    pendingFocus = {
      ...pendingFocus,
      taskDuration: duration,
      idleThreshold: threshold,
      idleEnabled: pendingFocus.idleTracker,
    };

    await saveFocusSettings(pendingFocus);

    if (lockInPending) {
      const activityName = els.activityInput.value.trim();
      try {
        if (hasRuntime && typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) {
          await chrome.runtime.sendMessage({ type: 'start-task-mode', durationMinutes: duration, name: activityName });
        }
      } catch { /* dev preview */ }
      taskMode = { endsAt: Date.now() + duration * 60 * 1000, name: activityName };
      setLockInState(false);
      renderTaskMode();
      showFocusStatus(`Task Mode started — ${duration} min timer running.`);
    } else {
      showFocusStatus('Settings saved.');
    }

    els.saveSettingsBtn.textContent = 'Saved ✓';
    setTimeout(() => { els.saveSettingsBtn.textContent = 'Save Settings'; }, 1500);
  });

  els.addBtn.addEventListener('click', () => addDomain(els.input.value));

  els.input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addDomain(els.input.value);
    if (e.key === 'Escape') { els.input.value = ''; clearError(); }
  });

  els.input.addEventListener('input', clearError);

  els.addCurrentBtn.addEventListener('click', async () => {
    try {
      const tabs = await chrome.tabs.query({ active: true });
      const webTab = tabs.find((t) => t.url && /^https?:\/\//.test(t.url));
      if (!webTab) { showError("Couldn't find an active web tab to add."); return; }
      const domain = domainOf(webTab.url);
      if (!domain) { showError("That tab doesn't have a usable domain."); return; }
      els.input.value = domain;
      els.input.focus();
      clearError();
    } catch {
      showError("Couldn't read the current tab.");
    }
  });

  els.restoreBtn.addEventListener('click', async () => {
    if (!confirm('Restore the default whitelist? Your custom entries will be lost.')) return;
    list = [...DEFAULT_WHITELIST];
    renderChips();
    await saveWhitelist(null);
  });

  if (!hasRuntime || typeof chrome === 'undefined' || !chrome.tabs) {
    els.addCurrentBtn.disabled = true;
    els.addCurrentBtn.title = 'Only available in the extension';
  }

  subscribeTaskMode((next) => {
    taskMode = next ?? { endsAt: null };
    renderTaskMode();
  });

  closeButton.addEventListener('click', close);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });

  // ---- Open / close / render -----------------------------------------------

  async function open() {
    const stored = await loadWhitelist();
    if (Array.isArray(stored)) list = stored;
    renderChips();
    renderRate();

    const storedFocus = await loadFocusSettings();
    if (storedFocus) pendingFocus = { ...DEFAULT_FOCUS_SETTINGS, ...storedFocus };
    renderFocusOptions();

    const storedTaskMode = await loadTaskMode();
    if (storedTaskMode) taskMode = storedTaskMode;
    renderTaskMode();
    renderLockInBtn();

    renderProductivity(await loadLifetime());

    overlay.hidden = false;
  }

  function close() {
    overlay.hidden = true;
  }

  function isOpen() {
    return !overlay.hidden;
  }

  function render() {
    renderProductivity();
  }

  return { open, close, isOpen, render };
}
