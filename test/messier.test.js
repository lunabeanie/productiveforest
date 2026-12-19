import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(fs.readFileSync(path.join(here, '..', 'src', 'astronomy', 'messier.json'), 'utf8'));

test('messier catalog has all 110 objects', () => {
  assert.equal(data.count, 110);
  assert.equal(data.objects.length, 110);
});

test('every object has valid coordinates and a category', () => {
  const cats = new Set(['globular', 'open', 'galaxy', 'nebula', 'other']);
  for (const o of data.objects) {
    assert.ok(/^M\d+$/.test(o.id), `bad id ${o.id}`);
    assert.ok(o.ra >= 0 && o.ra < 360, `${o.id} ra ${o.ra}`);
    assert.ok(o.dec >= -90 && o.dec <= 90, `${o.id} dec ${o.dec}`);
    assert.ok(cats.has(o.category), `${o.id} category ${o.category}`);
  }
});

test('M1–M110 ids are all present and unique', () => {
  const ids = new Set(data.objects.map((o) => o.id));
  assert.equal(ids.size, 110);
  for (let i = 1; i <= 110; i++) assert.ok(ids.has('M' + i), `missing M${i}`);
});

test('spot-check: M31 Andromeda is at the right place', () => {
  const m31 = data.objects.find((o) => o.id === 'M31');
  assert.ok(Math.abs(m31.ra - 10.68) < 0.1, `ra ${m31.ra}`);
  assert.ok(Math.abs(m31.dec - 41.27) < 0.1, `dec ${m31.dec}`);
  assert.equal(m31.category, 'galaxy');
});

test('catalog parses major and minor apparent sizes', () => {
  const m31 = data.objects.find((o) => o.id === 'M31');
  const m33 = data.objects.find((o) => o.id === 'M33');
  assert.ok(Math.abs(m31.sizeArcmin - 190.2) < 0.01, `M31 major ${m31.sizeArcmin}`);
  assert.ok(Math.abs(m31.sizeMinorArcmin - 60) < 0.01, `M31 minor ${m31.sizeMinorArcmin}`);
  assert.ok(Math.abs(m33.sizeArcmin - 70.8) < 0.01, `M33 major ${m33.sizeArcmin}`);
  assert.ok(Math.abs(m33.sizeMinorArcmin - 41.7) < 0.01, `M33 minor ${m33.sizeMinorArcmin}`);
});

test('supernova remnant is rendered with nebula-like objects', () => {
  const m1 = data.objects.find((o) => o.id === 'M1');
  assert.equal(m1.type, 'Supernova remnant');
  assert.equal(m1.category, 'nebula');
});

test('only true miscellany remains in the other category', () => {
  const others = data.objects.filter((o) => o.category === 'other').map((o) => o.id).sort();
  assert.deepEqual(others, ['M24', 'M40', 'M73']);
});
