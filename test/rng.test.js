import { test } from "node:test";
import assert from "node:assert/strict";

import { mulberry32, mixSeed, hashString } from "../src/core/rng.js";

test("mulberry32 yields floats in [0, 1)", () => {
  const rng = mulberry32(12345);
  for (let i = 0; i < 1000; i++) {
    const v = rng();
    assert.ok(v >= 0 && v < 1, `out of range: ${v}`);
  }
});

test("mulberry32 is deterministic for a given seed", () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  for (let i = 0; i < 50; i++) {
    assert.equal(a(), b());
  }
});

test("different seeds produce different streams", () => {
  const a = mulberry32(1);
  const b = mulberry32(2);
  assert.notEqual(a(), b());
});

test("mixSeed and hashString return unsigned 32-bit ints", () => {
  for (const v of [mixSeed(1, 2), mixSeed(999, 0), hashString("forest")]) {
    assert.ok(Number.isInteger(v));
    assert.ok(v >= 0 && v <= 0xffffffff);
  }
});

test("hashString is stable and seeds are distinct per input", () => {
  assert.equal(hashString("docs"), hashString("docs"));
  assert.notEqual(hashString("docs"), hashString("sheets"));
});
