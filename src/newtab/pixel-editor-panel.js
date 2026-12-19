// In-game pixel-art editor (viewer-side, renderer-only).
//
// Lets the player redraw any sprite frame (a plant growth stage, an animal
// animation frame, etc.) and override the default art with their own. The
// overrides are stored as pixel-grids (hex / null cells) via the storage seam
// and pushed into the renderer; they never touch core game state. The pure
// model + conversions live in src/render/spriteModel.js (Node-tested); this file
// is just the DOM/canvas presentation, like the other panel modules.
//
// Flow: pick a sprite (filtered to unlocked plants/animals) -> load the current
// art or a blank canvas -> draw -> frame tabs let you move between frames ->
// toggle "Show custom in game" to control visibility -> Save.

import {
  SPRITES,
  PALETTE,
  spriteFor,
  spriteFrameCount,
  spriteTypes,
} from "../render/sprites.js";
import {
  dimsOf,
  gridToPixels,
  blankPixels,
  clonePixels,
  paletteColorsInGrid,
  paletteSwatches,
  setPixel,
  floodFill,
  frameKey,
} from "../render/spriteModel.js";
import { PLANT_CATEGORIES } from "../core/forest.js";
import { PRESTIGE_CREATURES } from "../core/economy.js";

const MAX_CANVAS_PX = 420;
const ALL_SWATCHES = paletteSwatches(PALETTE);
const INTERNAL_SPRITE_TYPES = new Set(["berry-bare", "dandelion-poof"]);
const STARTER_CREATURE_TYPES = new Set(["squirrel", "bunny"]);

// Build base/prestige plant entity type sets once at module load.
const _basePlantEntityTypes = new Set();
const _prestigePlantEntityTypes = new Set();
for (const cat of Object.values(PLANT_CATEGORIES)) {
  for (const m of cat.members) {
    if (m.unlock) _prestigePlantEntityTypes.add(m.type);
    else _basePlantEntityTypes.add(m.type);
  }
}
const _creatureSet = new Set(PRESTIGE_CREATURES);

export function createPixelEditor({
  overlay,
  closeButton,
  body,
  getOverrides,
  setOverrides,
  displayName,
  getState,
}) {
  // ---- working state -------------------------------------------------------
  let view = "picker"; // 'picker' | 'editor'
  let selType = "tree";
  let selFrame = 0;
  let startBlank = false;

  // editor session
  let pixels = null; // current grid being drawn (hex|null)
  let cell = 16; // px per pixel-cell on screen
  let tool = "pencil"; // pencil|eraser|fill|eyedropper
  let brushSize = 1; // 1–5 cells
  let color = "#5a3a22";
  let showAllColors = false;
  let drawing = false;
  let lastCell = null;
  const undoStack = [];
  const redoStack = [];

  let canvasEl = null;
  let cctx = null;

  const name = (t) => (displayName ? displayName(t) : t) || t;

  // ---- unlocked types filter -----------------------------------------------
  function availableSpriteTypes() {
    const s = getState?.() ?? {};
    const unlockedPlants = new Set(s.unlockedPlants ?? []);
    const ownedTypes = new Set([
      ...(s.creatures ?? []).map((c) => c.type),
      ...STARTER_CREATURE_TYPES,
    ]);

    return spriteTypes().filter((t) => {
      if (INTERNAL_SPRITE_TYPES.has(t)) return false;
      if (_creatureSet.has(t)) return ownedTypes.has(t);
      for (const entityType of _basePlantEntityTypes) {
        if (t === entityType || t.startsWith(entityType + "-")) return true;
      }
      for (const entityType of _prestigePlantEntityTypes) {
        if (t === entityType || t.startsWith(entityType + "-")) {
          return unlockedPlants.has(entityType) || unlockedPlants.has(t);
        }
      }
      return false;
    });
  }

  // ---- override helpers ----------------------------------------------------
  function overrideFor(type, frame) {
    const map = getOverrides() || {};
    return map[frameKey(type, frame)] || null;
  }

  function writeOverride(type, frame, entry) {
    const map = { ...(getOverrides() || {}) };
    const key = frameKey(type, frame);
    if (entry) map[key] = entry;
    else delete map[key];
    setOverrides(map);
  }

  function defaultPixels(type, frame) {
    const rows = spriteFor(type, frame);
    return rows ? gridToPixels(rows, PALETTE) : null;
  }

  // ---- picker view ---------------------------------------------------------
  function renderPicker() {
    body.innerHTML = "";
    const wrap = el("div", "pe-picker");

    const available = availableSpriteTypes();
    if (!available.includes(selType)) {
      selType = available[0] ?? "tree";
    }

    wrap.appendChild(field("Sprite", buildTypeSelect(available)));
    wrap.appendChild(field("Start from", buildStartChoice()));

    const open = el("button", "btn-primary pe-open");
    open.type = "button";
    open.textContent = "Open canvas";
    open.addEventListener("click", openEditor);
    wrap.appendChild(open);

    body.appendChild(wrap);
  }

  function buildTypeSelect(available) {
    const sel = el("select", "pe-select");
    for (const t of available) {
      const opt = document.createElement("option");
      opt.value = t;
      const frames = spriteFrameCount(t);
      opt.textContent = `${name(t)} (${frames} frame${frames === 1 ? "" : "s"})`;
      if (t === selType) opt.selected = true;
      sel.appendChild(opt);
    }
    sel.addEventListener("change", () => {
      selType = sel.value;
    });
    return sel;
  }

  function buildStartChoice() {
    const wrap = el("div", "pe-radios");
    const mk = (val, label) => {
      const id = `pe-start-${val}`;
      const r = document.createElement("input");
      r.type = "radio";
      r.name = "pe-start";
      r.id = id;
      r.value = val;
      r.checked = (val === "blank") === startBlank;
      r.addEventListener("change", () => {
        startBlank = val === "blank";
      });
      const lab = document.createElement("label");
      lab.htmlFor = id;
      lab.textContent = label;
      const line = el("div", "pe-radio");
      line.append(r, lab);
      return line;
    };
    wrap.append(
      mk("current", "Load current sprite"),
      mk("blank", "Blank canvas"),
    );
    return wrap;
  }

  // ---- editor view ---------------------------------------------------------
  function openEditor() {
    selFrame = 0;
    loadFramePixels(startBlank);

    const rows = spriteFor(selType, selFrame);
    const own = rows ? paletteColorsInGrid(rows, PALETTE) : [];
    if (own.length) color = own[0];

    undoStack.length = 0;
    redoStack.length = 0;
    showAllColors = false;
    tool = "pencil";
    view = "editor";
    renderEditor(own);
  }

  function loadFramePixels(useBlank = false) {
    const ov = overrideFor(selType, selFrame);
    const def = defaultPixels(selType, selFrame);
    if (!useBlank && ov && ov.pixels) {
      pixels = clonePixels(ov.pixels);
    } else if (!useBlank && def) {
      pixels = clonePixels(def);
    } else {
      const dims = def
        ? { w: def[0].length, h: def.length }
        : dimsOf(spriteFor(selType, selFrame) || []);
      pixels = blankPixels(dims.w || 8, dims.h || 8);
    }
  }

  function switchFrame(newFrame) {
    if (newFrame === selFrame) return;
    selFrame = newFrame;
    loadFramePixels(false);
    undoStack.length = 0;
    redoStack.length = 0;

    const rows = spriteFor(selType, selFrame);
    const own = rows ? paletteColorsInGrid(rows, PALETTE) : [];
    renderEditor(own);
  }

  function renderEditor(ownColors) {
    body.innerHTML = "";
    const wrap = el("div", "pe-editor");

    wrap.appendChild(buildEditorTop());
    wrap.appendChild(buildToolbar());

    // canvas
    const w = pixels[0].length;
    const h = pixels.length;
    cell = Math.max(6, Math.floor(MAX_CANVAS_PX / Math.max(w, h)));
    canvasEl = document.createElement("canvas");
    canvasEl.className = "pe-canvas";
    canvasEl.width = w * cell;
    canvasEl.height = h * cell;
    cctx = canvasEl.getContext("2d");
    cctx.imageSmoothingEnabled = false;
    wireCanvasPointer();
    const stage = el("div", "pe-canvas-stage");
    stage.appendChild(canvasEl);
    wrap.appendChild(stage);

    wrap.appendChild(buildPalette(ownColors || []));
    wrap.appendChild(buildFooter());

    body.appendChild(wrap);
    redrawCanvas();
  }

  function buildEditorTop() {
    const top = el("div", "pe-editor-top");

    const back = el("button", "btn-ghost pe-back");
    back.type = "button";
    back.textContent = "‹ Back";
    back.addEventListener("click", () => {
      view = "picker";
      renderPicker();
    });
    top.appendChild(back);

    const nameSpan = el("span", "pe-editor-sprite-name");
    nameSpan.textContent = name(selType);
    top.appendChild(nameSpan);

    const frameCount = Math.max(1, spriteFrameCount(selType));
    if (frameCount > 1) {
      const tabs = el("div", "pe-frame-tabs");
      for (let i = 0; i < frameCount; i++) {
        const ov = overrideFor(selType, i);
        const tab = el("button", "pe-frame-tab");
        tab.type = "button";
        tab.textContent = String(i + 1);
        tab.title = `Frame ${i + 1}${ov ? (ov.enabled ? " · custom" : " · custom (off)") : ""}`;
        if (i === selFrame) tab.classList.add("pe-frame-tab--active");
        if (ov) tab.classList.add("pe-frame-tab--custom");
        const fi = i;
        tab.addEventListener("click", () => switchFrame(fi));
        tabs.appendChild(tab);
      }
      top.appendChild(tabs);
    }

    return top;
  }

  function buildToolbar() {
    const wrap = el("div", "pe-toolbar-wrap");

    // Tool buttons row
    const bar = el("div", "pe-toolbar");
    const tools = [
      ["pencil", "✏ Pencil"],
      ["eraser", "⌫ Eraser"],
      ["fill", "🪣 Fill"],
      ["eyedropper", "💧 Pick"],
    ];
    for (const [id, label] of tools) {
      const b = el("button", "pe-tool");
      b.type = "button";
      b.dataset.tool = id;
      b.textContent = label;
      if (id === tool) b.classList.add("pe-tool--active");
      b.addEventListener("click", () => {
        tool = id;
        bar.querySelectorAll(".pe-tool[data-tool]").forEach((x) =>
          x.classList.toggle("pe-tool--active", x.dataset.tool === tool),
        );
      });
      bar.appendChild(b);
    }
    const undo = el("button", "pe-tool");
    undo.type = "button";
    undo.textContent = "↶ Undo";
    undo.addEventListener("click", doUndo);
    const redo = el("button", "pe-tool");
    redo.type = "button";
    redo.textContent = "↷ Redo";
    redo.addEventListener("click", doRedo);
    bar.append(undo, redo);

    // Brush size row
    const sizeRow = el("div", "pe-brush-row");
    const sizeLabel = el("span", "pe-brush-label");
    sizeLabel.textContent = "Size:";
    sizeRow.appendChild(sizeLabel);
    for (let s = 1; s <= 5; s++) {
      const b = el("button", "pe-tool pe-brush-btn");
      b.type = "button";
      b.textContent = String(s);
      b.title = `${s}×${s} brush`;
      if (s === brushSize) b.classList.add("pe-tool--active");
      const sz = s;
      b.addEventListener("click", () => {
        brushSize = sz;
        sizeRow.querySelectorAll(".pe-brush-btn").forEach((x) =>
          x.classList.toggle("pe-tool--active", Number(x.textContent) === brushSize),
        );
      });
      sizeRow.appendChild(b);
    }

    wrap.append(bar, sizeRow);
    return wrap;
  }

  function buildPalette(ownColors) {
    const wrap = el("div", "pe-palette");

    const current = el("span", "pe-current");
    current.style.background = color;
    current.title = "Current color";

    const swatchRow = el("div", "pe-swatches");
    const addSwatch = (hex) => {
      const s = el("button", "pe-swatch");
      s.type = "button";
      s.style.background = hex;
      s.title = hex;
      if (hex === color) s.classList.add("pe-swatch--active");
      s.addEventListener("click", () => {
        color = hex;
        current.style.background = color;
        swatchRow
          .querySelectorAll(".pe-swatch")
          .forEach((x) => x.classList.toggle("pe-swatch--active", x.title === color));
      });
      swatchRow.appendChild(s);
    };
    const list = showAllColors ? ALL_SWATCHES : ownColors.length ? ownColors : ALL_SWATCHES;
    for (const hex of list) addSwatch(hex);

    const controls = el("div", "pe-palette-controls");
    controls.appendChild(current);

    const expand = el("button", "pe-tool");
    expand.type = "button";
    expand.textContent = showAllColors ? "Sprite colors" : "All game colors";
    expand.addEventListener("click", () => {
      showAllColors = !showAllColors;
      wrap.replaceWith(buildPalette(ownColors));
    });
    controls.appendChild(expand);

    const picker = document.createElement("input");
    picker.type = "color";
    picker.className = "pe-color-input";
    picker.value = /^#[0-9a-f]{6}$/i.test(color) ? color : "#ffffff";
    picker.title = "Custom color";
    picker.addEventListener("input", () => {
      color = picker.value;
      current.style.background = color;
    });
    controls.appendChild(picker);

    wrap.append(controls, swatchRow);
    return wrap;
  }

  function buildFooter() {
    const foot = el("div", "pe-footer");

    const ov = overrideFor(selType, selFrame);
    const enabled = !!(ov && ov.enabled);

    // Styled toggle (matches Focus Options toggle-btn)
    const toggleRow = el("div", "pe-footer-toggle");
    const toggleLabel = el("span", "pe-footer-toggle-label");
    toggleLabel.textContent = "Show custom in game";
    const toggleBtn = el("button", "toggle-btn");
    toggleBtn.type = "button";
    toggleBtn.setAttribute("aria-checked", String(enabled));
    toggleBtn.addEventListener("click", () => {
      const next = toggleBtn.getAttribute("aria-checked") !== "true";
      toggleBtn.setAttribute("aria-checked", String(next));
      writeOverride(selType, selFrame, {
        pixels: clonePixels(pixels),
        enabled: next,
      });
    });
    toggleRow.append(toggleLabel, toggleBtn);

    const save = el("button", "btn-primary pe-save");
    save.type = "button";
    save.textContent = "Save";
    save.addEventListener("click", () => {
      writeOverride(selType, selFrame, {
        pixels: clonePixels(pixels),
        enabled: true,
      });
      toggleBtn.setAttribute("aria-checked", "true");
      flash(save, "Saved ✓");
    });

    foot.append(toggleRow, save);
    return foot;
  }

  // ---- canvas drawing ------------------------------------------------------
  function redrawCanvas() {
    if (!cctx) return;
    const w = pixels[0].length;
    const h = pixels.length;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const c = pixels[y][x];
        cctx.fillStyle = c || ((x + y) % 2 === 0 ? "#3a3a3a" : "#2c2c2c");
        cctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }
    if (cell >= 8) {
      cctx.strokeStyle = "rgba(255,255,255,0.08)";
      cctx.lineWidth = 1;
      cctx.beginPath();
      for (let x = 0; x <= w; x++) {
        cctx.moveTo(x * cell + 0.5, 0);
        cctx.lineTo(x * cell + 0.5, h * cell);
      }
      for (let y = 0; y <= h; y++) {
        cctx.moveTo(0, y * cell + 0.5);
        cctx.lineTo(w * cell, y * cell + 0.5);
      }
      cctx.stroke();
    }
  }

  function cellAt(ev) {
    const rect = canvasEl.getBoundingClientRect();
    const w = pixels[0].length;
    const h = pixels.length;
    const x = Math.floor(((ev.clientX - rect.left) / rect.width) * w);
    const y = Math.floor(((ev.clientY - rect.top) / rect.height) * h);
    return { x, y };
  }

  function applyToolAt(cx, cy) {
    if (cx < 0 || cy < 0 || cx >= pixels[0].length || cy >= pixels.length) return;
    if (tool === "eyedropper") {
      const c = pixels[cy][cx];
      if (c) {
        color = c;
        const cur = body.querySelector(".pe-current");
        if (cur) cur.style.background = color;
      }
      return;
    }
    if (tool === "fill") {
      pixels = floodFill(pixels, cx, cy, color);
      redrawCanvas();
      return;
    }
    const next = tool === "eraser" ? null : color;
    const half = Math.floor(brushSize / 2);
    for (let dy = -half; dy <= half; dy++) {
      for (let dx = -half; dx <= half; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= pixels[0].length || y >= pixels.length) continue;
        pixels = setPixel(pixels, x, y, next);
      }
    }
    redrawCanvas();
  }

  function wireCanvasPointer() {
    canvasEl.addEventListener("pointerdown", (ev) => {
      ev.preventDefault();
      const { x, y } = cellAt(ev);
      if (tool !== "eyedropper") pushUndo();
      drawing = true;
      lastCell = `${x},${y}`;
      canvasEl.setPointerCapture?.(ev.pointerId);
      applyToolAt(x, y);
      if (tool === "eyedropper") drawing = false;
    });
    canvasEl.addEventListener("pointermove", (ev) => {
      if (!drawing || tool === "fill" || tool === "eyedropper") return;
      const { x, y } = cellAt(ev);
      const key = `${x},${y}`;
      if (key === lastCell) return;
      lastCell = key;
      applyToolAt(x, y);
    });
    const end = () => {
      drawing = false;
      lastCell = null;
    };
    canvasEl.addEventListener("pointerup", end);
    canvasEl.addEventListener("pointercancel", end);
    canvasEl.addEventListener("pointerleave", () => {
      if (drawing) drawing = false;
    });
  }

  // ---- undo/redo -----------------------------------------------------------
  function pushUndo() {
    undoStack.push(clonePixels(pixels));
    if (undoStack.length > 100) undoStack.shift();
    redoStack.length = 0;
  }
  function doUndo() {
    if (!undoStack.length) return;
    redoStack.push(clonePixels(pixels));
    pixels = undoStack.pop();
    redrawCanvas();
  }
  function doRedo() {
    if (!redoStack.length) return;
    undoStack.push(clonePixels(pixels));
    pixels = redoStack.pop();
    redrawCanvas();
  }

  // ---- small DOM helpers ---------------------------------------------------
  function el(tag, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }
  function field(label, control) {
    const f = el("div", "pe-field");
    const l = el("label", "pe-field-label");
    l.textContent = label;
    f.append(l, control);
    return f;
  }
  function flash(btn, text) {
    const prev = btn.textContent;
    btn.textContent = text;
    btn.disabled = true;
    setTimeout(() => {
      btn.textContent = prev;
      btn.disabled = false;
    }, 900);
  }

  // ---- open/close ----------------------------------------------------------
  function open() {
    view = "picker";
    renderPicker();
    overlay.hidden = false;
  }
  function close() {
    overlay.hidden = true;
  }
  function isOpen() {
    return !overlay.hidden;
  }

  closeButton?.addEventListener("click", close);
  overlay.addEventListener("click", (ev) => {
    if (ev.target === overlay) close();
  });

  return { open, close, isOpen };
}
