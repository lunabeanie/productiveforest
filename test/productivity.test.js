import { test } from "node:test";
import assert from "node:assert/strict";

import {
  formatPPDuration,
  mainDomainFromHost,
  ppToMinutes,
  summarizeContributions,
} from "../src/core/productivity.js";

test("ppToMinutes and formatPPDuration use the published PP rate", () => {
  // Import PP_PER_MINUTE indirectly through the conversion — one minute of PP
  // should equal exactly one minute. Use 96 (the current rate) directly so the
  // assertion stays tightly coupled to the rate defined in economy.js.
  const ONE_MIN = 96;
  assert.equal(ppToMinutes(ONE_MIN), 1);
  assert.equal(formatPPDuration(0), "0m");
  assert.equal(formatPPDuration(10), "< 1m");
  assert.equal(formatPPDuration(ONE_MIN), "1m");
  assert.equal(formatPPDuration(ONE_MIN * 65), "1h 5m");
});

test("mainDomainFromHost strips subdomains for display", () => {
  assert.equal(mainDomainFromHost("docs.google.com"), "google.com");
  assert.equal(mainDomainFromHost("GITHUB.COM."), "github.com");
  assert.equal(mainDomainFromHost("localhost"), "localhost");
  assert.equal(mainDomainFromHost(""), "(unknown site)");
});

test("summarizeContributions aggregates totals and display rows", () => {
  const summary = summarizeContributions({
    focusPP: 46,
    domains: [
      { domain: "docs.google.com", pp: 92 },
      { domain: "mail.google.com", pp: 46 },
      { domain: "github.com", pp: 138 },
    ],
    tasks: [
      { name: "Writing", pp: 184 },
      { name: "Planning", pp: 46 },
      { name: "Writing", pp: 46 },
    ],
  });

  assert.equal(summary.hasHistory, true);
  assert.equal(summary.totalFocusPP, 322);
  assert.equal(summary.taskPP, 276);
  assert.equal(summary.totalPP, 598);
  assert.deepEqual(summary.domainEntries, [
    { kind: "domain", label: "github.com", pp: 138 },
    { kind: "domain", label: "google.com", pp: 138 },
  ]);
  assert.deepEqual(summary.taskEntries, [
    { kind: "task", label: "Writing", pp: 230 },
    { kind: "task", label: "Planning", pp: 46 },
  ]);
});

test("summarizeContributions handles older null histories", () => {
  const summary = summarizeContributions(null);

  assert.equal(summary.hasHistory, false);
  assert.equal(summary.hasProductivity, false);
  assert.equal(summary.totalPP, 0);
  assert.deepEqual(summary.activityEntries, []);
});
