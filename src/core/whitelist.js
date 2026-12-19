// Whitelist — decides whether a URL counts as "productive".
//
// PURE: no DOM, no chrome.*. The tracking adapter reads the active tab's URL
// and asks here; keeping the matching rules in plain data + functions means
// they are unit-testable and (later) reusable on other platforms.
//
// Matching rules for an entry E against a host H:
//   - exact:      H === E
//   - subdomain:  H ends with "." + E      (so "github.com" also covers
//                                            "gist.github.com")
//   - wildcard:   a leading "*." is stripped, then the same exact-or-subdomain
//                 rule applies (so "*.wikipedia.org" covers "wikipedia.org"
//                 and "en.wikipedia.org").
//
// Note this is deliberately specific: an entry of "docs.google.com" matches
// docs.google.com and its subdomains, but NOT bare "google.com" (search) or a
// sibling like "mail.google.com". That keeps the signal honest.

// Default productive domains (outline §3). Editable in Phase 2's options page;
// baked in for Phase 1. *.wikipedia.org is included (reading counts).
export const DEFAULT_WHITELIST = [
  'docs.google.com',
  'sheets.google.com',
  'slides.google.com',
  'drive.google.com',
  'duolingo.com',
  'github.com',
  'notion.so',
  'overleaf.com',
  '*.wikipedia.org',
];

// Extract the bare hostname of an http(s) URL, lowercased. Returns null for
// anything that isn't a real web page (chrome://, file://, the extension's own
// pages, malformed input) so those never accrue time.
export function domainOf(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  // Strip a trailing dot (fully-qualified form) for stable matching.
  return parsed.hostname.toLowerCase().replace(/\.$/, '');
}

function hostMatchesEntry(host, entry) {
  let suffix = String(entry).toLowerCase().trim();
  if (suffix.startsWith('*.')) suffix = suffix.slice(2);
  if (!suffix) return false;
  return host === suffix || host.endsWith('.' + suffix);
}

// True when `url` is on the productive whitelist.
export function isWhitelisted(url, list = DEFAULT_WHITELIST) {
  const host = domainOf(url);
  if (!host) return false;
  return list.some((entry) => hostMatchesEntry(host, entry));
}

