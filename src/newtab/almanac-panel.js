import {
  buildProductivityDetail,
  buildSpriteCanvas,
  formatUnlockDate,
} from "./reward-detail.js";

export function createAlmanacPanel({ overlay, closeButton, list, getState, displayName, buildResearchView }) {
  const expandedEntries = new Set();

  function buildEntries() {
    const state = getState();
    return (state.unlockedPlants ?? []).map((plant) => {
      const historyEntry = (state.plantHistory ?? []).find((h) => h.type === plant);
      return {
        key: `plant-${plant}`,
        type: plant,
        label: displayName(plant),
        meta: "unlocked",
        unlockedAt: historyEntry?.unlockedAt ?? null,
        history: historyEntry?.history ?? null,
      };
    });
  }

  function render() {
    const entries = buildEntries();

    list.innerHTML = "";
    if (entries.length === 0) {
      const empty = document.createElement("div");
      empty.className = "almanac-empty";
      empty.textContent = "No prestige plants unlocked yet.";
      list.appendChild(empty);
      return;
    }

    for (const entry of entries) {
      const isExpanded = expandedEntries.has(entry.key);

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

      if (entry.meta) {
        const meta = document.createElement("span");
        meta.className = "almanac-meta";
        meta.textContent = entry.meta;
        right.appendChild(meta);
      }

      const chevron = document.createElement("span");
      chevron.className = "almanac-chevron";
      chevron.textContent = isExpanded ? "^" : "v";
      chevron.setAttribute("aria-hidden", "true");

      right.appendChild(chevron);
      header.append(name, right);

      const detail = document.createElement("div");
      detail.className = "almanac-entry-detail";
      if (!isExpanded) detail.hidden = true;

      const spriteWrap = document.createElement("div");
      spriteWrap.className = "almanac-sprite-wrap";
      const spriteCanvas = buildSpriteCanvas(entry.type);
      if (spriteCanvas) spriteWrap.appendChild(spriteCanvas);

      const dateEl = document.createElement("span");
      dateEl.className = "almanac-unlock-date";
      dateEl.textContent = `Unlocked: ${formatUnlockDate(entry.unlockedAt)}`;

      const detailBody = document.createElement("div");
      detailBody.className = "almanac-detail-body";
      detailBody.append(dateEl, buildProductivityDetail(entry.history));
      if (buildResearchView) detailBody.append(buildResearchView(entry.type));

      detail.append(spriteWrap, detailBody);

      header.addEventListener("click", () => {
        if (expandedEntries.has(entry.key)) expandedEntries.delete(entry.key);
        else expandedEntries.add(entry.key);
        render();
      });

      el.append(header, detail);
      list.appendChild(el);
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
