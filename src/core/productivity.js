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

export function summarizeContributions(contributions) {
  const focusPP = safePP(contributions?.focusPP);
  const domainMap = new Map();
  const taskMap = new Map();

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
  const totalPP = totalFocusPP + taskPP;

  return {
    hasHistory: contributions != null,
    hasProductivity: totalPP >= 1,
    focusPP,
    domainPP,
    taskPP,
    totalFocusPP,
    totalPP,
    domainEntries,
    taskEntries,
    activityEntries: sortEntries([...domainEntries, ...taskEntries]),
  };
}
