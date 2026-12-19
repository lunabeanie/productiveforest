import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  dimsOf,
  pixelDims,
  gridToPixels,
  blankPixels,
  clonePixels,
  paletteColorsInGrid,
  paletteSwatches,
  inBounds,
  setPixel,
  floodFill,
  frameKey,
  isValidPixels,
  normalizeOverrides,
  resolveFramePixels,
} from '../src/render/spriteModel.js';

const PALETTE = { a: '#aaa', b: '#bbb', c: '#ccc' };

test('dimsOf reads width from row 0 (matches renderer)', () => {
  assert.deepEqual(dimsOf(['..', '..', '..']), { w: 2, h: 3 });
  assert.deepEqual(dimsOf([]), { w: 0, h: 0 });
});

test('pixelDims reports grid size', () => {
  assert.deepEqual(pixelDims(blankPixels(4, 2)), { w: 4, h: 2 });
  assert.deepEqual(pixelDims([]), { w: 0, h: 0 });
});

test('gridToPixels maps glyphs to colors, . to null, unknown to magenta', () => {
  const px = gridToPixels(['a.', 'bz'], PALETTE);
  assert.deepEqual(px, [
    ['#aaa', null],
    ['#bbb', '#f0f'], // z is not in palette -> error magenta
  ]);
});

test('blankPixels is all-null and the right size', () => {
  const px = blankPixels(3, 2);
  assert.equal(px.length, 2);
  assert.equal(px[0].length, 3);
  assert.ok(px.every((row) => row.every((c) => c === null)));
});

test('clonePixels deep-copies rows (no aliasing)', () => {
  const a = blankPixels(2, 2);
  const b = clonePixels(a);
  b[0][0] = '#fff';
  assert.equal(a[0][0], null);
});

test('paletteColorsInGrid returns first-seen unique colors, skipping transparent', () => {
  const colors = paletteColorsInGrid(['ab.', 'ba.', 'cc.'], PALETTE);
  assert.deepEqual(colors, ['#aaa', '#bbb', '#ccc']);
});

test('paletteSwatches de-dupes a palette by color', () => {
  const colors = paletteSwatches({ a: '#aaa', b: '#aaa', c: '#ccc' });
  assert.deepEqual(colors, ['#aaa', '#ccc']);
});

test('inBounds guards grid edges', () => {
  const px = blankPixels(2, 2);
  assert.ok(inBounds(px, 0, 0));
  assert.ok(inBounds(px, 1, 1));
  assert.ok(!inBounds(px, 2, 0));
  assert.ok(!inBounds(px, -1, 0));
});

test('setPixel is immutable and out-of-bounds is a no-op', () => {
  const a = blankPixels(2, 2);
  const b = setPixel(a, 0, 0, '#fff');
  assert.equal(a[0][0], null, 'original unchanged');
  assert.equal(b[0][0], '#fff');
  assert.equal(setPixel(a, 9, 9, '#fff'), a, 'oob returns same ref');
});

test('setPixel with null erases', () => {
  const a = setPixel(blankPixels(1, 1), 0, 0, '#fff');
  const b = setPixel(a, 0, 0, null);
  assert.equal(b[0][0], null);
});

test('floodFill replaces a contiguous region, leaving others', () => {
  // two transparent halves split by a column of color
  let px = [
    [null, '#aaa', null],
    [null, '#aaa', null],
  ];
  px = floodFill(px, 0, 0, '#fff');
  assert.deepEqual(px, [
    ['#fff', '#aaa', null],
    ['#fff', '#aaa', null],
  ]);
});

test('floodFill no-ops when target color already matches', () => {
  const px = blankPixels(2, 2);
  assert.equal(floodFill(px, 0, 0, null), px);
});

test('frameKey is stable type:frame', () => {
  assert.equal(frameKey('tree', 2), 'tree:2');
});

test('isValidPixels rejects ragged / non-string cells', () => {
  assert.ok(isValidPixels([[null, '#fff'], ['#000', null]]));
  assert.ok(!isValidPixels([]));
  assert.ok(!isValidPixels([[null], [null, null]]), 'ragged');
  assert.ok(!isValidPixels([[5]]), 'numeric cell');
  assert.ok(!isValidPixels('nope'));
});

test('normalizeOverrides drops corrupt entries and coerces enabled', () => {
  const out = normalizeOverrides({
    'tree:0': { pixels: [['#fff']], enabled: 1 },
    'tree:1': { pixels: 'bad' },
    junk: null,
  });
  assert.deepEqual(Object.keys(out), ['tree:0']);
  assert.equal(out['tree:0'].enabled, true);
});

test('normalizeOverrides tolerates junk input', () => {
  assert.deepEqual(normalizeOverrides(null), {});
  assert.deepEqual(normalizeOverrides('x'), {});
});

test('resolveFramePixels prefers an enabled override', () => {
  const overrides = { 'tree:0': { pixels: [['#fff']], enabled: true } };
  const px = resolveFramePixels('tree', 0, overrides, ['a'], PALETTE);
  assert.deepEqual(px, [['#fff']]);
});

test('resolveFramePixels falls back to default when override disabled or absent', () => {
  const overrides = { 'tree:0': { pixels: [['#fff']], enabled: false } };
  assert.deepEqual(
    resolveFramePixels('tree', 0, overrides, ['a'], PALETTE),
    [['#aaa']],
  );
  assert.deepEqual(
    resolveFramePixels('tree', 0, {}, ['a'], PALETTE),
    [['#aaa']],
  );
});

test('resolveFramePixels returns null when nothing to draw', () => {
  assert.equal(resolveFramePixels('tree', 0, {}, null, PALETTE), null);
});
