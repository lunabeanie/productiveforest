import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  equatorialToHorizontal, projectDome, projectHorizon, projectSkyCamera,
  galaxyKindForType, generateCluster, generateGalaxy, generateNebula, nebulaKindForType,
  norm360, STAR_VIEW,
} from '../src/astronomy/astronomy.js';

const close = (a, b, eps = 0.01) => Math.abs(a - b) <= eps;

test('equatorialToHorizontal: celestial pole sits at altitude == latitude', () => {
  for (const lat of [0, 23, 40, 70]) {
    const { altitude } = equatorialToHorizontal(0, 90, lat, 123);
    assert.ok(close(altitude, lat), `pole alt ${altitude} != lat ${lat}`);
  }
});

test('equatorialToHorizontal: equator star on the meridian -> alt 90-lat, due south', () => {
  const { altitude, azimuth } = equatorialToHorizontal(180, 0, 40, 180);
  assert.ok(close(altitude, 50), `alt ${altitude}`);
  assert.ok(close(azimuth, 180), `az ${azimuth}`);
});

test('norm360 wraps into [0,360)', () => {
  assert.equal(norm360(370), 10);
  assert.equal(norm360(-10), 350);
  assert.equal(norm360(0), 0);
});

test('projectDome: zenith at centre, horizon at rim', () => {
  const zenith = projectDome(90, 123);
  assert.ok(close(zenith.x, 0) && close(zenith.y, 0), 'zenith should be centre');
  const horizon = projectDome(0, 0);
  assert.ok(close(horizon.r, 1), 'horizon should be at r=1');
  assert.equal(projectDome(-5, 0).visible, false);
});

test('projectHorizon: star at look direction maps to screen centre', () => {
  const p = projectHorizon(45, 180, { lookAz: 180, fovDeg: 200 });
  assert.ok(close(p.x, 0.5), `x ${p.x}`);
  assert.ok(close(p.y, 0.5), `y ${p.y}`); // alt 45 of 90 -> halfway up
  assert.equal(p.visible, true);
});

test('projectHorizon: below horizon or outside FOV is not visible', () => {
  assert.equal(projectHorizon(-2, 180, { lookAz: 180, fovDeg: 200 }).visible, false);
  // 150 deg away from look direction, FOV half is 100 -> outside
  assert.equal(projectHorizon(30, 330, { lookAz: 180, fovDeg: 200 }).visible, false);
});

test('projectHorizon: azimuth increases x left->right within the band', () => {
  const left = projectHorizon(30, 140, { lookAz: 180, fovDeg: 200 });
  const right = projectHorizon(30, 220, { lookAz: 180, fovDeg: 200 });
  assert.ok(left.x < 0.5 && right.x > 0.5, `${left.x} / ${right.x}`);
});

test('STAR_VIEW has a sane default latitude', () => {
  assert.equal(typeof STAR_VIEW.latitude, 'number');
  assert.ok(STAR_VIEW.latitude >= -90 && STAR_VIEW.latitude <= 90);
});

const cam = { lookAz: 180, lookAlt: 30, fovDeg: 110, aspect: 0.5 };

test('projectSkyCamera: star at the look direction maps to centre', () => {
  const p = projectSkyCamera(30, 180, cam);
  assert.ok(close(p.x, 0.5, 0.001) && close(p.y, 0.5, 0.001), `${p.x}/${p.y}`);
  assert.equal(p.visible, true);
});

test('projectSkyCamera: a star behind the camera is not visible', () => {
  // Looking south; a star due north is behind you.
  assert.equal(projectSkyCamera(30, 0, cam).visible, false);
});

test('projectSkyCamera: higher-altitude star maps to the upper half', () => {
  const p = projectSkyCamera(45, 180, cam); // 15 deg above look centre
  assert.ok(p.visible && p.y < 0.5, `y ${p.y}`);
});

test('projectSkyCamera: facing south, a westward star is on the right', () => {
  const p = projectSkyCamera(30, 220, cam); // toward WSW
  assert.ok(p.visible && p.x > 0.5, `x ${p.x}`);
});

test('projectSkyCamera: tilting the look up brings the zenith into view', () => {
  // With look near the zenith, a star overhead should be visible and central-ish.
  const p = projectSkyCamera(88, 180, { ...cam, lookAlt: 85 });
  assert.equal(p.visible, true);
});

const meanR = (pts) => pts.reduce((a, p) => a + Math.hypot(p.x, p.y), 0) / pts.length;

test('generateCluster: deterministic for a given seed', () => {
  assert.deepEqual(generateCluster(12345, 'globular'), generateCluster(12345, 'globular'));
  assert.deepEqual(generateCluster(7, 'open'), generateCluster(7, 'open'));
});

test('generateCluster: different seeds give different patterns', () => {
  assert.notDeepEqual(generateCluster(1, 'globular'), generateCluster(2, 'globular'));
});

test('generateCluster: all points lie within the unit disk', () => {
  for (const kind of ['globular', 'open']) {
    for (const p of generateCluster(99, kind)) {
      assert.ok(Math.hypot(p.x, p.y) <= 1.0001, `${kind} point out of disk`);
      assert.ok(p.b >= 0 && p.b <= 1, `brightness ${p.b}`);
    }
  }
});

test('generateCluster: globulars are denser and more centrally concentrated', () => {
  const glob = generateCluster(42, 'globular');
  const open = generateCluster(42, 'open');
  assert.ok(glob.length > open.length, 'globular should have more stars');
  assert.ok(meanR(glob) < meanR(open), 'globular should be more central');
});

test('galaxyKindForType maps broad Messier galaxy types', () => {
  assert.equal(galaxyKindForType('Spiral galaxy'), 'spiral');
  assert.equal(galaxyKindForType('Barred spiral galaxy'), 'barred-spiral');
  assert.equal(galaxyKindForType('Elliptical galaxy'), 'elliptical');
  assert.equal(galaxyKindForType('Lenticular galaxy'), 'lenticular');
  assert.equal(galaxyKindForType('Starburst galaxy'), 'starburst');
});

test('generateGalaxy: deterministic and normalized', () => {
  const a = generateGalaxy(99, 'Barred spiral galaxy');
  assert.deepEqual(a, generateGalaxy(99, 'Barred spiral galaxy'));
  assert.equal(a.kind, 'barred-spiral');
  assert.ok(a.points.length > 100, 'galaxy should have enough points to read');
  for (const p of a.points) {
    assert.ok(Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1, `point out of bounds ${p.x}/${p.y}`);
    assert.ok(p.b >= 0 && p.b <= 1, `brightness ${p.b}`);
    assert.ok(p.size >= 1, `size ${p.size}`);
  }
});

test('generateGalaxy: notable edge-on spirals get an elongated profile', () => {
  const m31 = generateGalaxy(31, 'Spiral galaxy', 'M31');
  assert.equal(m31.kind, 'spiral');
  assert.equal(m31.profile, 'edge-on-spiral');
  const ySpread = meanR(m31.points.map((p) => ({ x: 0, y: p.y })));
  const xSpread = meanR(m31.points.map((p) => ({ x: p.x, y: 0 })));
  assert.ok(xSpread > ySpread * 2, `expected elongated disk, got ${xSpread}/${ySpread}`);
});

test('nebulaKindForType maps broad Messier nebula types', () => {
  assert.equal(nebulaKindForType('H II region nebula'), 'emission');
  assert.equal(nebulaKindForType('Nebula with cluster'), 'emission');
  assert.equal(nebulaKindForType('Diffuse nebula'), 'reflection');
  assert.equal(nebulaKindForType('Planetary nebula'), 'planetary');
  assert.equal(nebulaKindForType('Supernova remnant'), 'remnant');
});

test('generateNebula: deterministic and normalized', () => {
  const a = generateNebula(42, 'Planetary nebula', 'M57');
  assert.deepEqual(a, generateNebula(42, 'Planetary nebula', 'M57'));
  assert.equal(a.kind, 'planetary');
  assert.equal(a.profile, 'ring');
  assert.ok(a.clouds.length > 50, 'nebula should have enough cloud points to read');
  for (const p of [...a.clouds, ...a.stars]) {
    assert.ok(Math.abs(p.x) <= 1 && Math.abs(p.y) <= 1, `point out of bounds ${p.x}/${p.y}`);
    assert.ok(p.b >= 0 && p.b <= 1, `brightness ${p.b}`);
  }
});

test('generateNebula: notable nebula profiles are distinct', () => {
  assert.equal(generateNebula(1, 'Planetary nebula', 'M27').profile, 'dumbbell');
  assert.equal(generateNebula(1, 'Planetary nebula', 'M97').profile, 'owl');
  assert.equal(generateNebula(1, 'H II region nebula', 'M20').profile, 'trifid');
  assert.equal(generateNebula(1, 'Supernova remnant', 'M1').profile, 'filament');
});
