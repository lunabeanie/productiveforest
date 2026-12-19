// Creature stats popup — shown when the player clicks an animal in the forest
// or battle scene. Displays the animal's name, sprite, HP, abilities (with
// descriptions), and — during battle — its live buffs/debuffs with descriptions.
// Hovering over a status-effect icon on the canvas shows a lightweight tooltip
// (managed separately in newtab.js via renderer.getStatusIconAt).
//
// Pure DOM/CSS module: no game-state writes, no chrome.*, no canvas drawing.

import { activeSkillsForType, passiveSkillsForType } from "../battle/skills.js";
import { getStatusEffect } from "../battle/statusEffects.js";
import { BATTLE_DEFAULTS, BATTLE_TYPE_STATS, battleUnitName } from "../battle/battle.js";
import { buildSpriteCanvas } from "./reward-detail.js";

// One popup at a time — the module keeps a reference to the live DOM node.
let popupEl = null;
let currentCreatureId = null;

function statsForType(type) {
  return { ...BATTLE_DEFAULTS, ...(BATTLE_TYPE_STATS[type] ?? {}) };
}

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

function buildAbilityCard(skill, tagText, tagClass) {
  const card = el("div", "creature-popup-ability");
  card.classList.add(tagClass);

  const header = el("div", "creature-popup-ability-header");
  header.append(el("span", "creature-popup-ability-name", skill.name));

  const tag = el("span", "creature-popup-ability-tag", tagText);
  if (tagClass.includes("passive")) tag.classList.add("creature-popup-ability-tag--passive");
  header.appendChild(tag);

  if (skill.baseDamage > 0) {
    header.appendChild(el("span", "creature-popup-ability-dmg", `${skill.baseDamage} dmg`));
  }
  card.appendChild(header);
  card.appendChild(el("p", "creature-popup-ability-desc", skill.description ?? ""));
  return card;
}

function buildEffectPill(effect) {
  const def = getStatusEffect(effect.id);
  const pill = el("div", `creature-popup-effect creature-popup-effect--${effect.kind}`);

  const nameEl = el("span", "creature-popup-effect-name", effect.name);
  if ((effect.stacks ?? 1) > 1) {
    nameEl.appendChild(el("span", "creature-popup-effect-stacks", ` ×${effect.stacks}`));
  }
  pill.appendChild(nameEl);

  const desc = def?.description ?? "";
  if (desc) pill.appendChild(el("p", "creature-popup-effect-desc", desc));

  return pill;
}

function buildContent(type, unit) {
  const base = statsForType(type);
  const hp = unit?.hp ?? base.maxHp;
  const maxHp = unit?.maxHp ?? base.maxHp;
  const effects = unit?.effects ?? [];
  const actives = activeSkillsForType(type);
  const passives = passiveSkillsForType(type);

  const wrap = el("div", "creature-popup-inner");

  // ── Header: sprite + name ──────────────────────────────────────────────────
  const header = el("div", "creature-popup-header");
  const sprite = buildSpriteCanvas(type);
  if (sprite) { sprite.className = "creature-popup-sprite"; header.appendChild(sprite); }
  header.appendChild(el("div", "creature-popup-name", battleUnitName(type)));
  wrap.appendChild(header);

  // ── HP bar ─────────────────────────────────────────────────────────────────
  const statsRow = el("div", "creature-popup-stats");
  const hpLabel = el("div", "creature-popup-hp-label");
  hpLabel.append(el("span", "creature-popup-hp-value", `${hp}`), el("span", "creature-popup-hp-max", ` / ${maxHp} HP`));
  const barTrack = el("div", "creature-popup-hp-track");
  const barFill = el("div", "creature-popup-hp-fill");
  barFill.style.width = `${Math.max(0, Math.min(100, (hp / maxHp) * 100))}%`;
  barFill.style.backgroundColor = hp / maxHp > 0.5 ? "#3dbb6a" : hp / maxHp > 0.25 ? "#e8a030" : "#bb3d3d";
  barTrack.appendChild(barFill);
  statsRow.append(hpLabel, barTrack);
  wrap.appendChild(statsRow);

  // ── Abilities ──────────────────────────────────────────────────────────────
  const abSection = el("div", "creature-popup-section");
  abSection.appendChild(el("div", "creature-popup-section-label", "Abilities"));
  const abList = el("div", "creature-popup-abilities");
  for (const skill of actives) {
    const tag = skill.range === "ranged" ? "Ranged" : "Melee";
    abList.appendChild(buildAbilityCard(skill, tag, "creature-popup-ability--active"));
  }
  for (const skill of passives) {
    abList.appendChild(buildAbilityCard(skill, "Passive", "creature-popup-ability--passive"));
  }
  abSection.appendChild(abList);
  wrap.appendChild(abSection);

  // ── Active status effects (battle only) ────────────────────────────────────
  if (effects.length > 0) {
    const fxSection = el("div", "creature-popup-section");
    fxSection.appendChild(el("div", "creature-popup-section-label", "Status Effects"));
    const fxList = el("div", "creature-popup-effects");
    for (const effect of effects) fxList.appendChild(buildEffectPill(effect));
    fxSection.appendChild(fxList);
    wrap.appendChild(fxSection);
  }

  return wrap;
}

function positionPopup(popup, box, canvas) {
  const rect = canvas.getBoundingClientRect();
  const scale = rect.width / canvas.width;

  // Creature centre in viewport coords
  const cx = rect.left + (box.x + box.w / 2) * scale;
  const cy = rect.top + (box.y + box.h / 2) * scale;
  const creatureRight = rect.left + (box.x + box.w) * scale;
  const creatureLeft  = rect.left + box.x * scale;

  const margin = 10;
  const popW = 280;
  const vw = window.innerWidth;
  const vh = window.innerHeight;

  // Prefer right of creature; fall back to left.
  let left = creatureRight + margin;
  if (left + popW > vw - margin) left = creatureLeft - popW - margin;
  left = Math.max(margin, Math.min(vw - popW - margin, left));

  // Vertically centred on creature, clamped.
  const popH = Math.min(480, vh - margin * 2);
  let top = cy - popH / 2;
  top = Math.max(margin, Math.min(vh - margin, top));

  popup.style.left   = `${left}px`;
  popup.style.top    = `${top}px`;
  popup.style.maxHeight = `${vh - top - margin}px`;
}

// ── Public API ─────────────────────────────────────────────────────────────────

export function openCreaturePopup({ id, type, box, canvas, getUnit }) {
  closeCreaturePopup();
  currentCreatureId = id;

  const unit = getUnit?.(id) ?? null;

  popupEl = el("div", "creature-popup");
  popupEl.setAttribute("role", "dialog");
  popupEl.setAttribute("aria-label", `${battleUnitName(type)} stats`);

  // Close button
  const closeBtn = el("button", "creature-popup-close", "×");
  closeBtn.setAttribute("aria-label", "Close");
  closeBtn.addEventListener("click", closeCreaturePopup);
  popupEl.appendChild(closeBtn);

  popupEl.appendChild(buildContent(type, unit));
  document.body.appendChild(popupEl);
  positionPopup(popupEl, box, canvas);

  // Clicking outside the popup closes it.
  setTimeout(() => {
    document.addEventListener("click", outsideClickHandler, { capture: true, once: true });
    document.addEventListener("keydown", escHandler, { once: true });
  }, 0);
}

export function closeCreaturePopup() {
  if (!popupEl) return;
  popupEl.remove();
  popupEl = null;
  currentCreatureId = null;
}

export function isCreaturePopupOpen() { return popupEl !== null; }
export function currentPopupCreatureId() { return currentCreatureId; }

function outsideClickHandler(event) {
  if (popupEl && !popupEl.contains(event.target)) closeCreaturePopup();
  else if (popupEl) {
    // Re-register for the next outside click.
    document.addEventListener("click", outsideClickHandler, { capture: true, once: true });
  }
}

function escHandler(event) {
  if (event.key === "Escape") closeCreaturePopup();
  else if (popupEl) document.addEventListener("keydown", escHandler, { once: true });
}
