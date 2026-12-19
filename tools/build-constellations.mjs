// build-constellations.mjs — bundle IAU constellation-line figures.
//
// Reads tools/iau-constellations.raw.json and resolves its SIMBAD-ish star
// identifiers against our bundled HYG-derived catalog. Run build-catalog first:
//
//   node tools/build-catalog.mjs
//   node tools/build-constellations.mjs

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { buildStarResolver, resolveConstellationStar } from './constellation-resolver.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const RAW = path.join(here, 'iau-constellations.raw.json');
const CATALOG = path.join(root, 'src', 'astronomy', 'catalog.json');
const OUT = path.join(root, 'src', 'astronomy', 'constellations.json');

const raw = JSON.parse(fs.readFileSync(RAW, 'utf8'));
const catalog = JSON.parse(fs.readFileSync(CATALOG, 'utf8'));
const resolver = buildStarResolver(catalog.stars);

function englishName(constellation) {
  return constellation.names?.find((n) => n.english)?.english
    || constellation.names?.[0]?.native
    || constellation.IAU;
}

function pushRun(lines, run) {
  if (run.length >= 2) lines.push(run);
}

const constellations = [];
const unresolved = new Map();
let sourceEndpoints = 0;
let resolvedEndpoints = 0;
let segmentCount = 0;

for (const source of raw.constellations || []) {
  const lines = [];
  const missing = new Set();
  for (const sourceLine of source.lines || []) {
    let run = [];
    for (const id of sourceLine) {
      sourceEndpoints++;
      const star = resolveConstellationStar(id, resolver);
      if (!star?.hip) {
        missing.add(id);
        unresolved.set(id, (unresolved.get(id) || 0) + 1);
        pushRun(lines, run);
        run = [];
        continue;
      }
      resolvedEndpoints++;
      run.push(star.hip);
    }
    pushRun(lines, run);
  }
  segmentCount += lines.reduce((sum, line) => sum + Math.max(0, line.length - 1), 0);
  if (!lines.length) continue;
  constellations.push({
    id: source.IAU,
    name: englishName(source),
    lines,
    missing: [...missing].sort(),
  });
}

constellations.sort((a, b) => a.id.localeCompare(b.id));

const out = {
  source: {
    stars: catalog.source,
    lines: 'doinab/constellation-lines IAU.json',
    lineLicence: raw.licence || 'CC BY-SA',
  },
  count: constellations.length,
  sourceEndpointCount: sourceEndpoints,
  resolvedEndpointCount: resolvedEndpoints,
  unresolvedEndpointCount: unresolved.size,
  segmentCount,
  unresolved: [...unresolved.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([id, uses]) => ({ id, uses })),
  constellations,
};

fs.writeFileSync(OUT, JSON.stringify(out, null, 0));
console.log(`Wrote ${constellations.length} constellations (${segmentCount} line segments) -> ${path.relative(root, OUT)}`);
console.log(`Resolved ${resolvedEndpoints}/${sourceEndpoints} line endpoints; ${unresolved.size} unique endpoint ids unresolved.`);
