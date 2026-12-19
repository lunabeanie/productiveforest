import {
  buildProductivityDetail,
  buildSpriteCanvas,
  formatUnlockDate,
} from "./reward-detail.js";
import { activeSkillsForType, passiveSkillsForType } from "../battle/skills.js";
import { BATTLE_TYPE_STATS } from "../battle/battle.js";

export function createAnimalsPanel({
  overlay,
  closeButton,
  partyList,
  animalsList,
  getState,
  getPartyIds,
  setPartyIds,
  normalizePartyIds,
  idsEqual,
  displayName,
  maxPartySize,
  defaultStats,
  onOpenResearch,
}) {
  const expandedEntries = new Set();

  function buildCreatureEntries() {
    const creatures = getState().creatures ?? [];
    const typeTotals = {};
    for (const creature of creatures) {
      typeTotals[creature.type] = (typeTotals[creature.type] ?? 0) + 1;
    }

    const typeCounters = {};
    return creatures.map((creature) => {
      typeCounters[creature.type] = (typeCounters[creature.type] ?? 0) + 1;
      const duplicateNumber = typeCounters[creature.type];
      return {
        id: creature.id,
        key: `animal-${creature.id}`,
        type: creature.type,
        label: typeTotals[creature.type] > 1
          ? `${displayName(creature.type)} #${duplicateNumber}`
          : displayName(creature.type),
        unlockedAt: creature.unlockedAt ?? null,
        history: creature.history ?? null,
        stats: { ...defaultStats, ...(BATTLE_TYPE_STATS[creature.type] ?? {}), ...(creature.stats ?? {}) },
      };
    });
  }

  function currentPartyIds(creatures) {
    const ids = getPartyIds();
    const normalized = normalizePartyIds(ids, creatures);
    if (!idsEqual(ids, normalized)) setPartyIds(normalized, { persist: false });
    return normalized;
  }

  function buildAnimalStats(stats) {
    const wrap = document.createElement("div");
    wrap.className = "animal-stats";

    // HP only — there is no "Attack" stat (damage comes from each ability's
    // Base Damage). Other per-creature stats can be added here later.
    for (const [label, value] of [["HP", stats.maxHp]]) {
      const item = document.createElement("div");
      item.className = "animal-stat";

      const valueEl = document.createElement("span");
      valueEl.className = "animal-stat-value";
      valueEl.textContent = value;

      const labelEl = document.createElement("span");
      labelEl.className = "animal-stat-label";
      labelEl.textContent = label;

      item.append(valueEl, labelEl);
      wrap.appendChild(item);
    }

    return wrap;
  }

  function buildAbilities(type) {
    const actives = activeSkillsForType(type);
    const passives = passiveSkillsForType(type);
    const wrap = document.createElement("div");
    wrap.className = "animal-abilities";

    for (const skill of actives) {
      const card = document.createElement("div");
      card.className = "ability-card ability-card--active";

      const header = document.createElement("div");
      header.className = "ability-card-header";

      const nameEl = document.createElement("span");
      nameEl.className = "ability-name";
      nameEl.textContent = skill.name;

      const tagEl = document.createElement("span");
      tagEl.className = "ability-tag";
      tagEl.textContent = skill.range === "ranged" ? "Ranged" : "Melee";

      header.append(nameEl, tagEl);

      const desc = document.createElement("p");
      desc.className = "ability-desc";
      desc.textContent = skill.description ?? "";

      card.append(header, desc);
      wrap.appendChild(card);
    }

    for (const skill of passives) {
      const card = document.createElement("div");
      card.className = "ability-card ability-card--passive";

      const header = document.createElement("div");
      header.className = "ability-card-header";

      const nameEl = document.createElement("span");
      nameEl.className = "ability-name";
      nameEl.textContent = skill.name;

      const tagEl = document.createElement("span");
      tagEl.className = "ability-tag ability-tag--passive";
      tagEl.textContent = "Passive";

      header.append(nameEl, tagEl);

      const desc = document.createElement("p");
      desc.className = "ability-desc";
      desc.textContent = skill.description ?? "";

      card.append(header, desc);
      wrap.appendChild(card);
    }

    return wrap;
  }

  function buildAnimalDetail(entry) {
    const detail = document.createElement("div");
    detail.className = "almanac-entry-detail";

    const spriteWrap = document.createElement("div");
    spriteWrap.className = "almanac-sprite-wrap";
    const spriteCanvas = buildSpriteCanvas(entry.type);
    if (spriteCanvas) spriteWrap.appendChild(spriteCanvas);

    const dateEl = document.createElement("span");
    dateEl.className = "almanac-unlock-date";
    dateEl.textContent = `Unlocked: ${formatUnlockDate(entry.unlockedAt)}`;

    const detailBody = document.createElement("div");
    detailBody.className = "almanac-detail-body";
    detailBody.append(buildAnimalStats(entry.stats), buildAbilities(entry.type), dateEl, buildProductivityDetail(entry.history));

    detail.append(spriteWrap, detailBody);
    return detail;
  }

  function renderAnimalEntry(entry, { mode, partyIds, partyFull }) {
    const isExpanded = expandedEntries.has(entry.key);
    const inParty = partyIds.includes(entry.id);

    const el = document.createElement("div");
    el.className = "almanac-entry";

    const header = document.createElement("button");
    header.className = "almanac-entry-header";
    header.type = "button";
    header.setAttribute("aria-expanded", String(isExpanded));

    const name = document.createElement("span");
    name.className = "almanac-name";
    name.textContent = entry.label;

    const right = document.createElement("span");
    right.className = "almanac-entry-right";

    const meta = document.createElement("span");
    meta.className = "almanac-meta";
    meta.textContent = `${entry.stats.maxHp} HP`;
    right.appendChild(meta);

    if (onOpenResearch) {
      const journal = document.createElement("button");
      journal.className = "animal-journal";
      journal.type = "button";
      journal.title = "Research this animal";
      journal.setAttribute("aria-label", `Research ${entry.label}`);
      journal.textContent = "\u{1F4D4}"; // 📔
      journal.addEventListener("click", (event) => {
        event.stopPropagation();
        onOpenResearch(entry.type);
      });
      right.appendChild(journal);
    }

    const action = document.createElement("button");
    action.className = "animal-action";
    action.type = "button";
    if (mode === "party") {
      action.textContent = "Remove";
      action.addEventListener("click", (event) => {
        event.stopPropagation();
        setPartyIds(getPartyIds().filter((id) => id !== entry.id));
      });
    } else {
      action.textContent = inParty ? "In Party" : "Add";
      action.disabled = inParty || partyFull;
      action.addEventListener("click", (event) => {
        event.stopPropagation();
        if (!inParty && !partyFull) setPartyIds([...getPartyIds(), entry.id]);
      });
    }
    right.appendChild(action);

    const chevron = document.createElement("span");
    chevron.className = "almanac-chevron";
    chevron.textContent = isExpanded ? "^" : "v";
    chevron.setAttribute("aria-hidden", "true");
    right.appendChild(chevron);

    header.append(name, right);

    const detail = buildAnimalDetail(entry);
    if (!isExpanded) detail.hidden = true;

    header.addEventListener("click", () => {
      if (expandedEntries.has(entry.key)) expandedEntries.delete(entry.key);
      else expandedEntries.add(entry.key);
      render();
    });

    el.append(header, detail);
    return el;
  }

  function render() {
    const creatures = getState().creatures ?? [];
    const entries = buildCreatureEntries();
    const byId = new Map(entries.map((entry) => [entry.id, entry]));
    const partyIds = currentPartyIds(creatures);
    const partyEntries = partyIds.map((id) => byId.get(id)).filter(Boolean);
    const partyFull = partyEntries.length >= maxPartySize;

    partyList.innerHTML = "";
    if (partyEntries.length === 0) {
      const empty = document.createElement("div");
      empty.className = "almanac-empty";
      empty.textContent = "No animals selected.";
      partyList.appendChild(empty);
    } else {
      for (const entry of partyEntries) {
        partyList.appendChild(renderAnimalEntry(entry, { mode: "party", partyIds, partyFull }));
      }
    }

    animalsList.innerHTML = "";
    if (entries.length === 0) {
      const empty = document.createElement("div");
      empty.className = "almanac-empty";
      empty.textContent = "No animals unlocked yet.";
      animalsList.appendChild(empty);
      return;
    }

    for (const entry of entries) {
      animalsList.appendChild(renderAnimalEntry(entry, { mode: "owned", partyIds, partyFull }));
    }
  }

  function open() {
    render();
    overlay.hidden = false;
  }

  function close() {
    overlay.hidden = true;
  }

  function isOpen() {
    return !overlay.hidden;
  }

  closeButton.addEventListener("click", close);
  overlay.addEventListener("click", (event) => {
    if (event.target === overlay) close();
  });

  return { render, open, close, isOpen };
}
