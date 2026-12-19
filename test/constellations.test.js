import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'src', 'astronomy', 'catalog.json'), 'utf8'));
const data = JSON.parse(fs.readFileSync(path.join(root, 'src', 'astronomy', 'constellations.json'), 'utf8'));
const hips = new Set(catalog.stars.map((s) => s.hip).filter(Boolean));

test('constellation catalog contains resolved line figures', () => {
  assert.equal(data.count, data.constellations.length);
  assert.ok(data.count >= 80, 'expected most IAU line figures');
  assert.ok(data.segmentCount > 600, 'expected a substantial line catalog');
});

test('constellation line endpoints exist in the bundled star catalog', () => {
  for (const constellation of data.constellations) {
    for (const line of constellation.lines) {
      assert.ok(line.length >= 2, `${constellation.id} has a short line`);
      for (const hip of line) {
        assert.ok(hips.has(hip), `${constellation.id} references missing HIP ${hip}`);
      }
    }
  }
});

test('Lyra line stars are retained even when dimmer than the bright-star cutoff', () => {
  const lyra = data.constellations.find((c) => c.id === 'Lyr');
  assert.ok(lyra, 'Lyra should be present');
  assert.deepEqual(lyra.missing, []);
  for (const hip of [91262, 91919, 91971, 92791, 93194, 92420]) {
    assert.ok(hips.has(hip), `Lyra endpoint HIP ${hip} should be in the star catalog`);
  }
});
