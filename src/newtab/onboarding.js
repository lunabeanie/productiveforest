// First-run onboarding controller.
//
// Owns the tutorial spine: welcome → tracking choice → watch it grow →
// prestige expectation → reward (free plant + choose 1 of 3 animals) → release.
//
// Presentation is hybrid: modal cards for narrative beats, coachmark pointer
// bubbles for the two "find this button" moments (settings ⚙ and battle ⚒).
// Never reads or writes core game state except through the passed seams.

import { buildSpriteCanvas } from "./reward-detail.js";

const STEPS = {
  WELCOME:      'welcome',
  TRACKING:     'tracking',
  TRACK_CHOICE: 'track-choice',
  IDLE_INFO:    'idle-info',
  TIMER:        'timer',
  GROWING:      'growing',
  PRESTIGE:     'prestige',
  REWARD:       'reward',
  RELEASE:      'release',
};

export function createOnboarding({
  overlay,
  coach,
  getState,
  setState,
  saveState,
  hasRuntime,
  els,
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
  startTaskMode,
}) {
  let active = false;
  let currentStep = null;
  let chosenAnimal = null;
  let plantChoice = null;
  let animalChoices = [];
  let highlightedEl = null;

  const titleEl    = overlay.querySelector('.ob-title');
  const bodyEl     = overlay.querySelector('.ob-body');
  const nextBtn    = overlay.querySelector('.ob-next');
  const choiceEl   = overlay.querySelector('.ob-choices');
  const coachBubble = coach.querySelector('.ob-coach-bubble');
  const coachText   = coach.querySelector('.ob-coach-text');
  const coachArrow  = coach.querySelector('.ob-coach-arrow');
  const coachNext   = coach.querySelector('.ob-coach-next');

  // ── Helpers ──────────────────────────────────────────────────────────────────

  function clearHighlight() {
    if (highlightedEl) {
      highlightedEl.classList.remove('ob-highlighted');
      highlightedEl = null;
    }
  }

  function showCard({ title, body, nextLabel = 'Next ▶', showChoices = false, seeThrough = false }) {
    clearHighlight();
    coach.hidden = true;
    titleEl.textContent = title;
    bodyEl.innerHTML = body;
    nextBtn.textContent = nextLabel;
    nextBtn.hidden = false;
    choiceEl.hidden = !showChoices;
    overlay.classList.toggle('ob-see-through', seeThrough);
    overlay.hidden = false;
  }

  function hideCard() {
    overlay.hidden = true;
  }

  // Anchor the bubble above (or below if near the bottom) a target element.
  // Also applies a gold glow ring to the target so it's clearly indicated.
  function positionBubble(targetEl) {
    const rect = targetEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const bubbleW = 280;

    // Horizontal: center on the target, clamp inside viewport
    let left = rect.left + rect.width / 2 - bubbleW / 2;
    left = Math.max(8, Math.min(vw - bubbleW - 8, left));

    // Vertical: prefer above; fall back to below if near top
    const spaceAbove = rect.top;
    let top, arrowBelow;
    if (spaceAbove >= 110) {
      top = rect.top - 110;
      arrowBelow = true;
    } else {
      top = rect.bottom + 14;
      arrowBelow = false;
    }

    coachBubble.style.left = left + 'px';
    coachBubble.style.top  = top + 'px';

    // Arrow points toward the target button
    const arrowX = Math.max(6, Math.min(bubbleW - 24, rect.left + rect.width / 2 - left - 8));
    coachArrow.style.left = arrowX + 'px';
    if (arrowBelow) {
      coachArrow.style.bottom = '-11px';
      coachArrow.style.top = 'auto';
      coachArrow.style.transform = 'none';
    } else {
      coachArrow.style.top = '-11px';
      coachArrow.style.bottom = 'auto';
      coachArrow.style.transform = 'rotate(180deg)';
    }
  }

  function showCoachmark(targetEl, text, nextLabel = 'Got it ▶') {
    hideCard();
    coachText.textContent = text;
    if (coachNext) coachNext.textContent = nextLabel;

    // Highlight the target button through the dim backdrop
    clearHighlight();
    targetEl.classList.add('ob-highlighted');
    highlightedEl = targetEl;

    positionBubble(targetEl);
    coach.hidden = false;
  }

  // ── Steps ────────────────────────────────────────────────────────────────────

  async function stepWelcome() {
    currentStep = STEPS.WELCOME;
    showCard({
      title: 'Welcome to your forest',
      body: `
        <p>Your forest grows while you stay productive.</p>
        <p>Free forever — no paywalls, no educational time gating.</p>
      `,
      nextLabel: "Let's go ▶",
    });
  }

  async function stepTracking() {
    currentStep = STEPS.TRACKING;
    showCard({
      title: 'Set up productivity tracking',
      body: `<p>Choose how your forest should grow — you can change this any time in ⚙ Settings.</p>`,
      nextLabel: 'Set productivity options ▶',
    });
  }

  async function stepTrackingChoice() {
    currentStep = STEPS.TRACK_CHOICE;
    showCard({
      title: 'How should your forest grow?',
      body: `
        <p>Pick one to continue — you can change this any time in ⚙ Settings.</p>
        <div class="ob-track-opts">
          <button class="ob-track-btn" id="ob-track-activity">
            <strong>Track my activity</strong>
            <span>Forest grows while your mouse and keyboard are active</span>
          </button>
          <button class="ob-track-btn" id="ob-track-site">
            <strong>Whitelist a site</strong>
            <span>Forest grows while you have that site focused in Chrome</span>
          </button>
          <button class="ob-track-btn" id="ob-track-timer">
            <strong>Set a productivity timer</strong>
            <span>Lock in a session and let your forest grow for the duration</span>
          </button>
          <button class="ob-track-btn ob-track-skip" id="ob-track-skip">
            Not right now
            <span>(your forest will not grow until you set up a tracker)</span>
          </button>
        </div>
      `,
    });
    nextBtn.hidden = true;

    overlay.querySelector('#ob-track-activity').addEventListener('click', async () => {
      await saveFocusSettings({
        ...DEFAULT_FOCUS_SETTINGS,
        idleTracker: true,
        whitelistTracking: false,
      });
      stepIdleInfo();
    }, { once: true });

    overlay.querySelector('#ob-track-site').addEventListener('click', () => {
      hideCard();
      settingsPanel.open();
      if (!settingsPanel.onSave) {
        const waiter = () => {
          if (!settingsPanel.isOpen()) {
            window.removeEventListener('click', waiter, true);
            stepGrowing();
          }
        };
        setTimeout(() => window.addEventListener('click', waiter, true), 300);
      }
    }, { once: true });

    overlay.querySelector('#ob-track-timer').addEventListener('click', () => {
      stepTimer();
    }, { once: true });

    overlay.querySelector('#ob-track-skip').addEventListener('click', () => {
      stepGrowing();
    }, { once: true });
  }

  async function stepIdleInfo() {
    currentStep = STEPS.IDLE_INFO;
    showCard({
      title: 'Activity tracking is on',
      body: `
        <p>Forest grows while your mouse or keyboard is active.</p>
        <p>Pauses after <strong>1 min</strong> of inactivity — adjust anytime in ⚙ Settings.</p>
      `,
    });
  }

  async function stepTimer() {
    currentStep = STEPS.TIMER;
    showCard({
      title: 'Set a productivity timer',
      body: `
        <p>Lock in a session — your forest grows for the full duration.</p>
        <div class="ob-timer-form">
          <div class="ob-timer-row">
            <label class="ob-timer-label">Minutes</label>
            <input class="ob-timer-input" id="ob-timer-mins" type="number" min="1" max="240" value="10">
          </div>
          <div class="ob-timer-row">
            <label class="ob-timer-label">Activity</label>
            <input class="ob-timer-activity" id="ob-timer-activity" type="text" value="Starting my forest!" maxlength="60">
          </div>
        </div>
      `,
      nextLabel: 'Lock In & Save ▶',
    });
  }

  async function stepGrowing() {
    currentStep = STEPS.GROWING;
    await grantPP(80);
    showCard({
      title: 'Watch it grow',
      body: `
        <p>Your forest just got a boost — watch a few plants take root.</p>
        <p>Every 30 seconds of real activity grows the forest.</p>
      `,
      seeThrough: true,
    });
  }

  async function stepPrestige() {
    currentStep = STEPS.PRESTIGE;
    showCard({
      title: 'Fill the forest, earn rewards',
      body: `
        <p>A full forest takes ~<strong>45 minutes</strong> of productive time.</p>
        <p>Fill it up to unlock a new plant and animal — it resets and you keep everything.</p>
      `,
    });
  }

  async function stepReward() {
    currentStep = STEPS.REWARD;
    const state = getState();
    plantChoice = pickFirstPlant(state);
    animalChoices = pickOnboardingChoices(state, { count: 3 });

    // Set card HTML first (no canvas in the string — we append it directly below)
    showCard({
      title: "Here's your first gift",
      body: `
        <p>You've unlocked <strong>${formatName(plantChoice)}</strong> — it'll start appearing in your next forest.</p>
        <div class="ob-reward-plant" id="ob-plant-preview">
          <span class="ob-reward-plant-name">${formatName(plantChoice)}</span>
        </div>
        <p>Now choose one animal for your party:</p>
      `,
      showChoices: true,
    });
    nextBtn.hidden = true;

    // Append the plant canvas directly (outerHTML loses pixel data)
    const plantCanvas = buildSpriteCanvas(plantChoice);
    if (plantCanvas) {
      const wrap = bodyEl.querySelector('#ob-plant-preview');
      wrap?.insertBefore(plantCanvas, wrap.firstChild);
    }

    // Build animal choice cards
    choiceEl.innerHTML = '';
    for (const type of animalChoices) {
      const btn = document.createElement('button');
      btn.className = 'ob-animal-card';
      btn.dataset.type = type;

      const spriteCanvas = buildSpriteCanvas(type);
      if (spriteCanvas) btn.appendChild(spriteCanvas);

      const label = document.createElement('span');
      label.textContent = formatName(type);
      btn.appendChild(label);

      btn.addEventListener('click', () => {
        chosenAnimal = type;
        choiceEl.querySelectorAll('.ob-animal-card').forEach((b) => {
          b.classList.toggle('selected', b.dataset.type === type);
        });
        nextBtn.hidden = false;
      }, { once: true });

      choiceEl.appendChild(btn);
    }
  }

  async function applyReward() {
    if (!plantChoice || !chosenAnimal) return;
    const state = getState();
    const newState = grantReward(state, {
      plantType: plantChoice,
      creatureType: chosenAnimal,
      timestamp: Date.now(),
      history: null,
    });
    setState(newState);
    await saveState(newState);
  }

  async function stepRelease() {
    currentStep = STEPS.RELEASE;
    await applyReward();
    showCard({
      title: 'Your forest awaits',
      body: `
        <p>Keep this on your second screen — a calm forest that rewards your focus.</p>
        <p>When it fills, you unlock your next plant and animal.</p>
      `,
      nextLabel: 'Start growing ▶',
    });
  }

  function formatName(type) {
    return String(type)
      .split('-')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }

  // ── Next / advance ────────────────────────────────────────────────────────────

  async function advance() {
    switch (currentStep) {
      case STEPS.WELCOME:      return stepTracking();
      case STEPS.TRACKING:     return stepTrackingChoice();
      case STEPS.TRACK_CHOICE: return stepGrowing(); // fallback if panel-close path used
      case STEPS.IDLE_INFO:    return stepGrowing();
      case STEPS.TIMER: {
        const mins = parseInt(overlay.querySelector('#ob-timer-mins')?.value || '10', 10);
        const name = (overlay.querySelector('#ob-timer-activity')?.value || 'Starting my forest!').trim();
        if (startTaskMode) await startTaskMode(mins || 10, name || 'Starting my forest!');
        return stepGrowing();
      }
      case STEPS.GROWING:      return stepPrestige();
      case STEPS.PRESTIGE:     return stepReward();
      case STEPS.REWARD:       return chosenAnimal ? stepRelease() : null;
      case STEPS.RELEASE:      return finish();
      default: return;
    }
  }

  nextBtn.addEventListener('click', advance);
  if (coachNext) coachNext.addEventListener('click', advance);

  window.addEventListener('resize', () => {
    if (!coach.hidden && highlightedEl) positionBubble(highlightedEl);
  });

  // ── Finish ────────────────────────────────────────────────────────────────────

  async function finish() {
    hideCard();
    coach.hidden = true;
    clearHighlight();
    active = false;
    await saveOnboarding({ completed: true });
  }

  // ── Public API ────────────────────────────────────────────────────────────────

  function maybeStart() {
    active = true;
    stepWelcome();
  }

  return { maybeStart, isActive: () => active };
}
