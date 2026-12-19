// Pure sprite/pixel-grid model — the shared, Node-tested core behind the
// in-game pixel editor and the renderer's custom-sprite overrides.
//
// Same discipline as src/core/*: no DOM, no Canvas, no chrome.*, no Date. It
// only knows two data shapes and how to convert between them:
//
//   char-grid   — the authored format in sprites.js: an array of equal-length
//                 strings, each character a PALETTE key, '.' = transparent.
//   pixel-grid  — the editor/override format: a 2D array `pixels[y][x]` whose
//                 cells are a CSS color string (e.g. '#3a7d2c') or null for
//                 transparent. Decoupled from PALETTE so custom art can use any
//                 color, which is the whole point of the editor.
//
// A custom override is `{ pixels, enabled }` stored per frame; the renderer
// shows the override when `enabled`, otherwise the default sprite converted via
// gridToPixels(). Keeping `pixels` around while `enabled` is false is what lets
// every frame toggle freely between its default and custom version.

// ---- dimensions ------------------------------------------------------------

// Dimensions of a char-grid stage. Width is taken from row 0 to match the
// renderer (see "Authoring sprites" in AGENTS.md), so callers see the same
// width the game draws.
export function dimsOf(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return { w: 0, h: 0 };
  return { w: rows[0].length, h: rows.length };
}

// Dimensions of a pixel-grid.
export function pixelDims(pixels) {
  if (!Array.isArray(pixels) || pixels.length === 0) return { w: 0, h: 0 };
  return { w: pixels[0].length, h: pixels.length };
}

// ---- conversions -----------------------------------------------------------

// Convert an authored char-grid to a pixel-grid using a palette map. Unknown
// glyphs fall back to the renderer's magenta error color so a bad sprite is
// still visible in the editor exactly as it is in game. '.' becomes null
// (transparent).
export function gridToPixels(rows, palette) {
  const { w, h } = dimsOf(rows);
  const out = [];
  for (let y = 0; y < h; y++) {
    const row = rows[y];
    const line = new Array(w);
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      if (ch === undefined || ch === '.') line[x] = null;
      else line[x] = palette[ch] || '#f0f';
    }
    out.push(line);
  }
  return out;
}

// A fully-transparent pixel-grid of the given size.
export function blankPixels(w, h) {
  const out = [];
  for (let y = 0; y < h; y++) out.push(new Array(w).fill(null));
  return out;
}

// Deep copy of a pixel-grid (rows are fresh arrays so edits don't alias).
export function clonePixels(pixels) {
  return pixels.map((row) => row.slice());
}

// ---- palettes (swatch sources for the editor) ------------------------------

// Ordered, de-duplicated list of the colors actually used by a char-grid —
// powers the "this sprite's colors" swatch row so editing a frame starts from
// its own palette. Order follows first appearance, scanning top-left to
// bottom-right.
export function paletteColorsInGrid(rows, palette) {
  const seen = new Set();
  const out = [];
  for (const row of rows || []) {
    for (const ch of row) {
      if (ch === '.' ) continue;
      const hex = palette[ch] || '#f0f';
      if (seen.has(hex)) continue;
      seen.add(hex);
      out.push(hex);
    }
  }
  return out;
}

// Ordered, de-duplicated list of every color in a palette map — the "expand to
// all game colors" swatch set.
export function paletteSwatches(palette) {
  const seen = new Set();
  const out = [];
  for (const key of Object.keys(palette)) {
    const hex = palette[key];
    if (seen.has(hex)) continue;
    seen.add(hex);
    out.push(hex);
  }
  return out;
}

// ---- editing primitives (pure, immutable) ----------------------------------

// In-bounds check for a pixel-grid coordinate.
export function inBounds(pixels, x, y) {
  return y >= 0 && y < pixels.length && x >= 0 && x < pixels[0].length;
}

// Return a NEW grid with one cell set to `color` (null erases). Out-of-bounds
// is a no-op that returns the original reference.
export function setPixel(pixels, x, y, color) {
  if (!inBounds(pixels, x, y)) return pixels;
  const out = clonePixels(pixels);
  out[y][x] = color ?? null;
  return out;
}

// Flood fill from (x,y): replace the contiguous region of cells matching the
// start cell's color with `color`. Returns a NEW grid. 4-connected. A no-op
// (returns the original) when the target color already matches or the start is
// out of bounds.
export function floodFill(pixels, x, y, color) {
  if (!inBounds(pixels, x, y)) return pixels;
  const target = pixels[y][x] ?? null;
  const next = color ?? null;
  if (target === next) return pixels;
  const out = clonePixels(pixels);
  const stack = [[x, y]];
  while (stack.length) {
    const [cx, cy] = stack.pop();
    if (!inBounds(out, cx, cy)) continue;
    if ((out[cy][cx] ?? null) !== target) continue;
    out[cy][cx] = next;
    stack.push([cx + 1, cy], [cx - 1, cy], [cx, cy + 1], [cx, cy - 1]);
  }
  return out;
}

// ---- override store --------------------------------------------------------

// Stable key for a (type, frame) override. Frame is the stage/animation index.
export function frameKey(type, frame) {
  return `${type}:${frame}`;
}

// Is this a structurally valid pixel-grid? (rectangular, cells are null or
// strings). Used to reject corrupt saved data on load.
export function isValidPixels(pixels) {
  if (!Array.isArray(pixels) || pixels.length === 0) return false;
  const w = Array.isArray(pixels[0]) ? pixels[0].length : -1;
  if (w <= 0) return false;
  for (const row of pixels) {
    if (!Array.isArray(row) || row.length !== w) return false;
    for (const cell of row) {
      if (cell !== null && typeof cell !== 'string') return false;
    }
  }
  return true;
}

// Sanitize a raw saved overrides map: drop entries whose pixels are corrupt,
// coerce `enabled` to a boolean. Returns a fresh plain object so the result is
// safe to hand to the renderer. Junk input yields {}.
export function normalizeOverrides(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(raw)) {
    const ov = raw[key];
    if (!ov || typeof ov !== 'object') continue;
    if (!isValidPixels(ov.pixels)) continue;
    out[key] = { pixels: ov.pixels, enabled: !!ov.enabled };
  }
  return out;
}

// Resolve the pixel-grid to draw for a frame: the override's pixels when one is
// enabled, otherwise the supplied default char-grid converted to pixels. The
// caller passes the already-stage-clamped default rows (the renderer has
// spriteFor for that) so this stays free of the sprite registry. Returns null
// when there's nothing to draw.
export function resolveFramePixels(type, frame, overrides, defaultRows, palette) {
  const ov = overrides && overrides[frameKey(type, frame)];
  if (ov && ov.enabled && isValidPixels(ov.pixels)) return ov.pixels;
  if (!defaultRows) return null;
  return gridToPixels(defaultRows, palette);
}
