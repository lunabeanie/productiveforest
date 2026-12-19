import { MAX_STAGE } from "../core/forest.js";
import { formatPPDuration, summarizeContributions } from "../core/productivity.js";
import { PALETTE, spriteFor } from "../render/sprites.js";

// Dandelion stage 4 is a bare stem, so collection previews show the poof stage.
function previewStageFor(type) {
  if (type === "dandelion") return 3;
  return MAX_STAGE[type] ?? 0;
}

export function buildSpriteCanvas(type) {
  const rows = spriteFor(type, previewStageFor(type));
  if (!rows) return null;

  const pixel = 4;
  const canvas = document.createElement("canvas");
  canvas.width = rows[0].length * pixel;
  canvas.height = rows.length * pixel;
  canvas.className = "almanac-sprite";

  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = false;

  for (let ry = 0; ry < rows.length; ry++) {
    for (let rx = 0; rx < rows[ry].length; rx++) {
      const ch = rows[ry][rx];
      if (ch === ".") continue;
      ctx.fillStyle = PALETTE[ch] || "#f0f";
      ctx.fillRect(rx * pixel, ry * pixel, pixel, pixel);
    }
  }

  return canvas;
}

export function formatUnlockDate(timestamp) {
  if (!timestamp) return "-";
  return new Date(timestamp).toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

function limitedActivityRows(entries, limit = 5) {
  if (entries.length <= limit) return entries;
  const visible = entries.slice(0, Math.max(1, limit - 1));
  const otherPP = entries.slice(visible.length).reduce((sum, entry) => sum + entry.pp, 0);
  return [...visible, { label: "Other", pp: otherPP }];
}

function appendActivitySection(parent, title, entries) {
  if (entries.length === 0) return;

  const section = document.createElement("div");
  section.className = "almanac-productivity-section";

  const heading = document.createElement("p");
  heading.className = "almanac-productivity-heading";
  heading.textContent = title;
  section.appendChild(heading);

  for (const entry of limitedActivityRows(entries)) {
    const row = document.createElement("div");
    row.className = "almanac-productivity-row";

    const label = document.createElement("span");
    label.className = "almanac-productivity-label";
    label.textContent = entry.label;
    label.title = entry.label;

    const time = document.createElement("span");
    time.className = "almanac-productivity-time";
    time.textContent = formatPPDuration(entry.pp);

    row.append(label, time);
    section.appendChild(row);
  }

  parent.appendChild(section);
}

export function buildProductivityDetail(history) {
  const summary = summarizeContributions(history);
  const wrap = document.createElement("div");
  wrap.className = "almanac-productivity";

  const title = document.createElement("p");
  title.className = "almanac-productivity-title";
  title.textContent = "Grew from";
  wrap.appendChild(title);

  if (!summary.hasHistory) {
    const empty = document.createElement("p");
    empty.className = "almanac-productivity-empty";
    empty.textContent = "No productivity history recorded for this unlock.";
    wrap.appendChild(empty);
    return wrap;
  }

  if (!summary.hasProductivity) {
    const empty = document.createElement("p");
    empty.className = "almanac-productivity-empty";
    empty.textContent = "No productive time was recorded for this forest.";
    wrap.appendChild(empty);
    return wrap;
  }

  const stats = document.createElement("div");
  stats.className = "almanac-productivity-stats";
  const statItems = [
    ["Total", summary.totalPP],
    ["Focus", summary.totalFocusPP],
    ["Task", summary.taskPP],
  ];

  for (const [labelText, pp] of statItems) {
    const item = document.createElement("div");
    item.className = "almanac-productivity-stat";

    const value = document.createElement("span");
    value.className = "almanac-productivity-value";
    value.textContent = formatPPDuration(pp);

    const label = document.createElement("span");
    label.className = "almanac-productivity-stat-label";
    label.textContent = labelText;

    item.append(value, label);
    stats.appendChild(item);
  }
  wrap.appendChild(stats);

  const focusEntries = [...summary.domainEntries];
  if (summary.focusPP >= 1) {
    focusEntries.push({ label: "General focus", pp: summary.focusPP });
    focusEntries.sort((a, b) => b.pp - a.pp || a.label.localeCompare(b.label));
  }

  appendActivitySection(wrap, "Tasks", summary.taskEntries);
  appendActivitySection(wrap, "Focus", focusEntries);

  return wrap;
}
