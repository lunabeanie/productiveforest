// The service worker's `typing-earn` message, run against an in-memory fake of
// the chrome.* APIs it touches. storage.js reads `chrome` at import time, so the
// fake is installed before the adapter is imported.

import { test } from "node:test";
import assert from "node:assert/strict";

function area() {
  const data = {};
  return {
    data,
    async get(key) { return key in data ? { [key]: structuredClone(data[key]) } : {}; },
    async set(obj) { for (const [k, v] of Object.entries(obj)) data[k] = structuredClone(v); },
  };
}
const listener = () => ({ addListener() {}, removeListener() {} });
const local = area();
let onMessage = null;

globalThis.chrome = {
  storage: { local, session: area(), onChanged: listener() },
  alarms: { create() {}, async clear() {}, onAlarm: listener() },
  idle: { setDetectionInterval() {}, async queryState() { return "active"; }, onStateChanged: listener() },
  tabs: { async query() { return [{ url: "chrome-extension://x/src/newtab/newtab.html" }]; }, onActivated: listener(), onUpdated: listener(), onRemoved: listener() },
  windows: { async getLastFocused() { return null; }, onFocusChanged: listener() },
  runtime: {
    getURL: (p) => `chrome-extension://x/${p}`,
    onInstalled: listener(),
    onStartup: listener(),
    onMessage: { addListener(fn) { onMessage = fn; } },
  },
};

const { register } = await import("../src/adapters/tracking.js");
register();

function send(msg) {
  return new Promise((resolve) => {
    const keepOpen = onMessage(msg, {}, resolve);
    assert.equal(keepOpen, true, "async handlers must keep the channel open");
  });
}

test("typing-earn grows the forest near the focus and records the reading", async () => {
  const focus = { x: 500, halfWidth: 300 };
  for (let i = 0; i < 12; i++) {
    await send({ type: "typing-earn", chars: 6, words: 1, title: "The Odyssey", section: "Book I", source: "wikisource", url: "https://en.wikisource.org/wiki/The_Odyssey_(Butler)", focus });
  }
  const state = local.data["productive-forest:state"];
  assert.ok(state.forest.entities.length > 5, "typing should have planted things right away");
  assert.ok(state.totalPPEarned >= 12 * 6 * 0.5 - 1e-9);

  const contributions = local.data["productive-forest:contributions"];
  const lifetime = local.data["productive-forest:lifetime"];
  for (const c of [contributions, lifetime]) {
    assert.equal(c.reading.length, 1);
    assert.equal(c.reading[0].title, "The Odyssey");
    assert.equal(c.reading[0].words, 12);
    assert.deepEqual(c.reading[0].sections, ["Book I"]);
  }
});

test("typing-earn ignores empty or malformed messages", async () => {
  const before = local.data["productive-forest:state"].totalPPEarned;
  await send({ type: "typing-earn", chars: 0 });
  await send({ type: "typing-earn", chars: "lots" });
  assert.equal(local.data["productive-forest:state"].totalPPEarned, before);
});

test("typing-earn caps one message's characters", async () => {
  const before = local.data["productive-forest:state"].totalPPEarned;
  await send({ type: "typing-earn", chars: 1e9, words: 1, title: "x" });
  const gained = local.data["productive-forest:state"].totalPPEarned - before;
  assert.ok(gained <= 400 * 0.5 + 1e-9, `gained ${gained}`);
});
