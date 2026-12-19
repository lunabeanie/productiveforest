// Tracking — the pure session reducer for honest, event-bounded accrual.
//
// PURE: no DOM, no chrome.*. MV3 service workers are ephemeral, so we don't
// keep a running timer. Instead the tracking adapter computes a single
// "current qualifying domain" (whitelisted + active tab + focused window +
// not idle) and calls computeAccrual() on every relevant event AND on a
// periodic tick. This reducer decides how many milliseconds of credit to bank
// and what the next session looks like — so all the timing policy lives here,
// deterministic and unit-testable.
//
// A session is either:
//   null                          — not currently tracking
//   { domain, startedAt }         — tracking `domain` since `startedAt` (ms)

// Largest chunk of time a single flush may credit. Under normal operation a
// flush happens at least once per alarm tick (~30s), so this ceiling is never
// reached; it only clamps pathological gaps — chiefly system sleep/suspend,
// where `now - startedAt` could be hours. Honest by construction: a machine
// that slept can't wake up and farm hours of PP.
export const MAX_FLUSH_MS = 120_000;

// Given the current session, the domain that currently qualifies (or null),
// and the wall-clock `now`, return how much time to credit and the next
// session. The credited time always belongs to the *prior* session's domain;
// a fresh session for `currentDomain` starts at `now`.
//
// Returns { accruedMs, accruedDomain, nextSession }. Never mutates inputs.
export function computeAccrual(session, currentDomain, now, maxFlushMs = MAX_FLUSH_MS) {
  let accruedMs = 0;
  let accruedDomain = null;

  if (session && session.domain) {
    const elapsed = now - session.startedAt;
    accruedMs = Math.min(Math.max(0, elapsed), maxFlushMs);
    accruedDomain = session.domain;
  }

  const nextSession = currentDomain
    ? { domain: currentDomain, startedAt: now }
    : null;

  return { accruedMs, accruedDomain, nextSession };
}
