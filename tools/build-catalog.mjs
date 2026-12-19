// build-catalog.mjs — one-time data build for the astronomy feature.
//
// Reads the HYG database (tools/hygdata_v42.csv.gz) and emits a small, bundled
// star catalog at src/astronomy/catalog.json in the shape the astronomy module
// expects. We never hand-type coordinates: this filters/converts the source.
//
// Run:  node tools/build-catalog.mjs
//
// Notes on the source format:
//   - RA is in HOURS (0..24); our engine wants degrees, so RA_deg = RA_hours*15.
//   - Dec is already in degrees. mag = apparent magnitude (smaller = brighter).
//   - `proper` is the common name (only a few hundred stars have one).

import fs from 'fs';
import zlib from 'zlib';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  buildStarResolver,
  collectConstellationEndpointIds,
  resolveConstellationStar,
} from './constellation-resolver.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const SRC = path.join(here, 'hygdata_v42.csv.gz');
const CONSTELLATION_SRC = path.join(here, 'iau-constellations.raw.json');
const OUT = path.join(root, 'src', 'astronomy', 'catalog.json');

// What to include: any star with a proper name, OR brighter than this cutoff
// (so constellation shapes still have their anchor stars even if unnamed).
const MAG_CUTOFF = 4.0;

// --- minimal CSV line parser (handles quoted fields with commas) ------------
function parseLine(line) {
  const out = [];
  let cur = '', inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else inQ = false; }
      else cur += ch;
    } else {
      if (ch === '"') inQ = true;
      else if (ch === ',') { out.push(cur); cur = ''; }
      else cur += ch;
    }
  }
  out.push(cur);
  return out;
}

const text = zlib.gunzipSync(fs.readFileSync(SRC)).toString('utf8');
const lines = text.split(/\r?\n/);
const header = parseLine(lines[0]).map((h) => h.replace(/^"|"$/g, ''));
const col = {};
header.forEach((h, i) => { col[h] = i; });

const allStars = [];
for (let i = 1; i < lines.length; i++) {
  if (!lines[i]) continue;
  const c = parseLine(lines[i]);
  const proper = c[col.proper];
  const mag = parseFloat(c[col.mag]);

  const raHours = parseFloat(c[col.ra]);
  const dec = parseFloat(c[col.dec]);
  if (!Number.isFinite(raHours) || !Number.isFinite(dec)) continue;

  allStars.push({
    hip: c[col.hip] ? Number(c[col.hip]) : null,
    hd: c[col.hd] ? Number(c[col.hd]) : null,
    name: proper || null,
    bayer: c[col.bayer] || null,
    flam: c[col.flam] || null,
    con: c[col.con] || null,
    ra: +(raHours * 15).toFixed(3), // hours -> degrees
    dec: +dec.toFixed(3),
    mag: Number.isFinite(mag) ? mag : null,
    spect: c[col.spect] || null,
  });
}

const constellationEndpointHips = new Set();
let constellationEndpointsResolved = 0;
let constellationEndpointCount = 0;
if (fs.existsSync(CONSTELLATION_SRC)) {
  const rawConstellations = JSON.parse(fs.readFileSync(CONSTELLATION_SRC, 'utf8'));
  const resolver = buildStarResolver(allStars);
  const endpointIds = collectConstellationEndpointIds(rawConstellations);
  constellationEndpointCount = endpointIds.size;
  for (const id of endpointIds) {
    const star = resolveConstellationStar(id, resolver);
    if (star?.hip) {
      constellationEndpointHips.add(star.hip);
      constellationEndpointsResolved++;
    }
  }
}

const stars = allStars.filter((s) => {
  if (s.name === 'Sol') return false; // skip the Sun
  const named = !!(s.name && s.name.length);
  const bright = Number.isFinite(s.mag) && s.mag <= MAG_CUTOFF;
  const constellationEndpoint = s.hip && constellationEndpointHips.has(s.hip);
  return named || bright || constellationEndpoint;
});

stars.sort((a, b) => (a.mag ?? 99) - (b.mag ?? 99));

// --- cross-validate against our trusted Big Dipper values -------------------
const KNOWN = { Dubhe: [165.93, 61.75], Merak: [165.46, 56.38], Alkaid: [206.88, 49.31], Mizar: [200.98, 54.92] };
let checks = 0, fails = 0;
for (const [nm, [ra, dec]] of Object.entries(KNOWN)) {
  const s = stars.find((x) => x.name === nm);
  if (!s) { console.log('  ! missing', nm); fails++; continue; }
  const dRa = Math.abs(s.ra - ra), dDec = Math.abs(s.dec - dec);
  checks++;
  if (dRa > 0.5 || dDec > 0.5) { console.log(`  ! ${nm} off: ours ${ra}/${dec} vs HYG ${s.ra}/${s.dec}`); fails++; }
  else console.log(`  ok ${nm}: ${s.ra}/${s.dec}`);
}

const named = stars.filter((s) => s.name).length;
const constellationEndpointStars = stars.filter((s) => s.hip && constellationEndpointHips.has(s.hip)).length;
fs.writeFileSync(OUT, JSON.stringify({
  source: 'HYG v4.2',
  magCutoff: MAG_CUTOFF,
  count: stars.length,
  named,
  constellationEndpointCount,
  constellationEndpointsResolved,
  constellationEndpointStars,
  stars,
}, null, 0));
console.log(`\nWrote ${stars.length} stars (${named} named) -> ${path.relative(root, OUT)}`);
if (constellationEndpointCount) {
  console.log(`Constellation endpoints: ${constellationEndpointsResolved}/${constellationEndpointCount} source ids resolved; ${constellationEndpointStars} retained in catalog.`);
}
console.log(`Validation: ${checks - fails}/${checks} Big Dipper checks passed.`);
console.log('\nBrightest 10:');
for (const s of stars.slice(0, 10)) console.log('  ' + (s.name || s.bayer + ' ' + s.con).padEnd(16), 'mag', s.mag, 'RA', s.ra, 'Dec', s.dec);
