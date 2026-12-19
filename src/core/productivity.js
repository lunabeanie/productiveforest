import { PP_PER_MINUTE } from './economy.js';

function safePP(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

function sortEntries(entries) {
  return entries.sort((a, b) => {
    if (b.pp !== a.pp) return b.pp - a.pp;
    return a.label.localeCompare(b.label);
  });
}

export function ppToMinutes(pp) {
  return safePP(pp) / PP_PER_MINUTE;
}

export function formatPPDuration(pp) {
  const safe = safePP(pp);
  if (safe <= 0) return '0m';

  const totalMins = Math.floor(ppToMinutes(safe));
  if (totalMins < 1) return '< 1m';
  if (totalMins < 60) return `${totalMins}m`;

  const hours = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return mins === 0 ? `${hours}h` : `${hours}h ${mins}m`;
}

// Strip subdomains for display: docs.google.com -> google.com.
// Keeps the last two labels, matching the existing options-page behavior.
export function mainDomainFromHost(domain) {
  const cleaned = String(domain ?? '').trim().toLowerCase().replace(/\.$/, '');
  const parts = cleaned.split('.').filter(Boolean);
  if (parts.length === 0) return '(unknown site)';
  return parts.length > 2 ? parts.slice(-2).join('.') : parts.join('.');
}

// Reading contributions — what you typed grew this forest. One entry per work
// (an article title or a book title), with the sections you typed in it, the
// PP it earned, and how many correct words you typed. Pure: returns a new
// contributions object, never mutates `base`.
//   reading: [{ title, source, url, sections: string[], pp, words }]
export function addReadingContribution(base, { title, section = '', source = '', url = '', pp = 0, words = 0 } = {}) {
  const cleanTitle = String(title ?? '').trim() || '(untitled reading)';
  const gained = safePP(pp);
  const wordCount = Math.max(0, Math.floor(Number(words) || 0));
  const reading = Array.isArray(base?.reading) ? base.reading : [];
  const existing = reading.find((r) => r.title === cleanTitle);
  const sectionName = String(section ?? '').trim();
  const merge = (r) => ({
    ...r,
    source: r.source || source,
    url: r.url || url,
    sections: sectionName && !r.sections.includes(sectionName) ? [...r.sections, sectionName] : r.sections,
    pp: r.pp + gained,
    words: r.words + wordCount,
  });
  const next = existing
    ? reading.map((r) => (r === existing ? merge(r) : r))
    : [...reading, merge({ title: cleanTitle, source, url, sections: [], pp: 0, words: 0 })];
  return { ...(base ?? { focusPP: 0, domains: [], tasks: [] }), reading: next };
}

export function summarizeContributions(contributions) {
  const focusPP = safePP(contributions?.focusPP);
  const domainMap = new Map();
  const taskMap = new Map();
  const readingEntries = [];
  for (const entry of contributions?.reading ?? []) {
    const pp = safePP(entry?.pp);
    if (pp <= 0) continue;
    readingEntries.push({
      kind: 'reading',
      label: String(entry?.title ?? '').trim() || '(untitled reading)',
      pp,
      words: Math.max(0, Math.floor(Number(entry?.words) || 0)),
      sections: Array.isArray(entry?.sections) ? [...entry.sections] : [],
      source: entry?.source ?? '',
      url: entry?.url ?? '',
    });
  }
  sortEntries(readingEntries);
  const readingPP = readingEntries.reduce((sum, entry) => sum + entry.pp, 0);
  const readingWords = readingEntries.reduce((sum, entry) => sum + entry.words, 0);

  for (const entry of contributions?.domains ?? []) {
    const pp = safePP(entry?.pp);
    if (pp <= 0) continue;
    const label = mainDomainFromHost(entry?.domain);
    domainMap.set(label, (domainMap.get(label) ?? 0) + pp);
  }

  for (const entry of contributions?.tasks ?? []) {
    const pp = safePP(entry?.pp);
    if (pp <= 0) continue;
    const label = String(entry?.name ?? '').trim() || '(unnamed)';
    taskMap.set(label, (taskMap.get(label) ?? 0) + pp);
  }

  const domainEntries = sortEntries(
    [...domainMap.entries()].map(([label, pp]) => ({ kind: 'domain', label, pp })),
  );
  const taskEntries = sortEntries(
    [...taskMap.entries()].map(([label, pp]) => ({ kind: 'task', label, pp })),
  );

  const domainPP = domainEntries.reduce((sum, entry) => sum + entry.pp, 0);
  const taskPP = taskEntries.reduce((sum, entry) => sum + entry.pp, 0);
  const totalFocusPP = focusPP + domainPP;
  const totalPP = totalFocusPP + taskPP + readingPP;

  return {
    hasHistory: contributions != null,
    hasProductivity: totalPP >= 1,
    focusPP,
    domainPP,
    taskPP,
    readingPP,
    readingWords,
    totalFocusPP,
    totalPP,
    domainEntries,
    taskEntries,
    readingEntries,
    activityEntries: sortEntries([...domainEntries, ...taskEntries]),
  };
}
