const GREEK_TO_HYG = {
  alf: 'alp',
  bet: 'bet',
  gam: 'gam',
  del: 'del',
  eps: 'eps',
  zet: 'zet',
  eta: 'eta',
  tet: 'the',
  iot: 'iot',
  kap: 'kap',
  lam: 'lam',
  mu: 'mu',
  nu: 'nu',
  ksi: 'xi',
  omi: 'omi',
  pi: 'pi',
  rho: 'rho',
  sig: 'sig',
  tau: 'tau',
  ups: 'ups',
  phi: 'phi',
  chi: 'chi',
  psi: 'psi',
  ome: 'ome',
};

function bayerKey(value) {
  const raw = String(value || '').trim().toLowerCase();
  if (!raw) return '';
  const cleaned = raw.replace(/\./g, '').replace(/\s+/g, '').replace(/-/g, '');
  const m = cleaned.match(/^([a-z]+)(\d*)$/);
  if (!m) return cleaned;
  const base = GREEK_TO_HYG[m[1]] || m[1];
  const suffix = m[2] ? String(Number(m[2])) : '';
  return `${base}${suffix}`;
}

function key(con, value) {
  return `${con || ''}:${value || ''}`;
}

function add(map, k, star) {
  if (!k || k.endsWith(':')) return;
  const list = map.get(k);
  if (list) list.push(star);
  else map.set(k, [star]);
}

function best(list) {
  if (!list || !list.length) return null;
  return [...list].sort((a, b) => {
    const am = Number.isFinite(a.mag) ? a.mag : 99;
    const bm = Number.isFinite(b.mag) ? b.mag : 99;
    if (am !== bm) return am - bm;
    return (a.hip || 999999999) - (b.hip || 999999999);
  })[0];
}

function parseStarDesignation(id) {
  const text = String(id || '').trim();
  const hd = text.match(/^HD\s+(\d+)$/i);
  if (hd) return { kind: 'hd', hd: Number(hd[1]) };

  if (!text.startsWith('*')) return { kind: 'unsupported' };
  const parts = text.slice(1).trim().split(/\s+/);
  const conIndex = parts.findIndex((part) => /^[A-Z][A-Za-z]{2}$/.test(part));
  if (conIndex <= 0) return { kind: 'unsupported' };

  const designation = parts.slice(0, conIndex).join('');
  const con = parts[conIndex];
  if (/^\d+$/.test(designation)) return { kind: 'flamsteed', con, flam: Number(designation) };
  return { kind: 'bayer', con, bayer: bayerKey(designation) };
}

export function buildStarResolver(stars) {
  const byHip = new Map();
  const byHd = new Map();
  const byFlam = new Map();
  const byBayer = new Map();

  for (const star of stars) {
    if (star.hip) byHip.set(Number(star.hip), star);
    if (star.hd) byHd.set(Number(star.hd), star);
    add(byFlam, key(star.con, star.flam ? Number(star.flam) : ''), star);
    add(byBayer, key(star.con, bayerKey(star.bayer)), star);
  }

  return { byHip, byHd, byFlam, byBayer };
}

export function resolveConstellationStar(id, resolver) {
  const parsed = parseStarDesignation(id);
  if (parsed.kind === 'hd') return resolver.byHd.get(parsed.hd) || null;
  if (parsed.kind === 'flamsteed') return best(resolver.byFlam.get(key(parsed.con, parsed.flam)));
  if (parsed.kind === 'bayer') return best(resolver.byBayer.get(key(parsed.con, parsed.bayer)));
  return null;
}

export function collectConstellationEndpointIds(raw) {
  const ids = new Set();
  for (const constellation of raw?.constellations || []) {
    for (const line of constellation.lines || []) {
      for (const id of line) ids.add(id);
    }
  }
  return ids;
}
