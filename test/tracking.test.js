import { test } from "node:test";
import assert from "node:assert/strict";

import { computeAccrual, MAX_FLUSH_MS } from "../src/core/tracking.js";

test("starting from no session begins one and credits nothing", () => {
  const r = computeAccrual(null, "github.com", 1000);
  assert.equal(r.accruedMs, 0);
  assert.equal(r.accruedDomain, null);
  assert.deepEqual(r.nextSession, { domain: "github.com", startedAt: 1000 });
});

test("a tick on the same domain credits elapsed and restarts the clock", () => {
  const session = { domain: "github.com", startedAt: 1000 };
  const r = computeAccrual(session, "github.com", 1000 + 60_000);
  assert.equal(r.accruedMs, 60_000);
  assert.equal(r.accruedDomain, "github.com");
  assert.deepEqual(r.nextSession, { domain: "github.com", startedAt: 61_000 });
});

test("switching domains credits the old one and opens a session for the new", () => {
  const session = { domain: "github.com", startedAt: 0 };
  const r = computeAccrual(session, "docs.google.com", 30_000);
  assert.equal(r.accruedMs, 30_000);
  assert.equal(r.accruedDomain, "github.com");
  assert.deepEqual(r.nextSession, { domain: "docs.google.com", startedAt: 30_000 });
});

test("losing focus / going idle credits the old session and stops tracking", () => {
  const session = { domain: "github.com", startedAt: 0 };
  const r = computeAccrual(session, null, 45_000);
  assert.equal(r.accruedMs, 45_000);
  assert.equal(r.accruedDomain, "github.com");
  assert.equal(r.nextSession, null);
});

test("no session and nothing qualifying is a no-op", () => {
  const r = computeAccrual(null, null, 5000);
  assert.equal(r.accruedMs, 0);
  assert.equal(r.accruedDomain, null);
  assert.equal(r.nextSession, null);
});

test("a single flush is capped so sleep/suspend can't be farmed", () => {
  const session = { domain: "github.com", startedAt: 0 };
  const r = computeAccrual(session, "github.com", 8 * 60 * 60 * 1000); // 8h gap
  assert.equal(r.accruedMs, MAX_FLUSH_MS, "credit clamped to the ceiling");
  // The clock still restarts at `now`, so we don't keep re-crediting the gap.
  assert.equal(r.nextSession.startedAt, 8 * 60 * 60 * 1000);
});

test("a clock that went backwards credits nothing (never negative)", () => {
  const session = { domain: "github.com", startedAt: 10_000 };
  const r = computeAccrual(session, "github.com", 9000);
  assert.equal(r.accruedMs, 0);
});

test("computeAccrual does not mutate the input session", () => {
  const session = { domain: "github.com", startedAt: 1000 };
  const frozen = Object.freeze({ ...session });
  computeAccrual(session, "docs.google.com", 5000);
  assert.deepEqual(session, frozen);
});
