import { test } from "node:test";
import assert from "node:assert/strict";

import { PALETTE } from "../src/render/sprites.js";
import { ABILITY_FRAMES, IMPACT_FRAMES, PROJECTILE_FRAMES } from "../src/render/abilityFrames.js";

// Same discipline as sprites.test.js, applied to ability FX art: every frame
// must be rectangular (equal-width rows) and use only PALETTE keys or '.'. A
// short row renders undefined -> magenta; a stray non-palette char does too.
// This guards hand-authored glyphs/projectiles the same way sprites are guarded.
const REGISTRIES = {
  ABILITY_FRAMES,
  IMPACT_FRAMES,
  PROJECTILE_FRAMES,
};

test("every ability-FX frame has equal-length, non-empty rows", () => {
  for (const [registry, table] of Object.entries(REGISTRIES)) {
    for (const [key, frames] of Object.entries(table)) {
      assert.ok(Array.isArray(frames) && frames.length > 0, `${registry}.${key} has frames`);
      frames.forEach((rows, f) => {
        assert.ok(rows.length > 0, `${registry}.${key} frame ${f} has rows`);
        const w = rows[0].length;
        assert.ok(w > 0, `${registry}.${key} frame ${f} is non-empty`);
        rows.forEach((row, i) => {
          assert.equal(row.length, w, `${registry}.${key} frame ${f} row ${i} width mismatch`);
        });
      });
    }
  }
});

test("every ability-FX pixel is transparent or a known palette key", () => {
  for (const [registry, table] of Object.entries(REGISTRIES)) {
    for (const [key, frames] of Object.entries(table)) {
      frames.forEach((rows, f) => {
        for (const row of rows) {
          for (const ch of row) {
            assert.ok(ch === "." || ch in PALETTE, `${registry}.${key} frame ${f}: '${ch}' missing from PALETTE`);
          }
        }
      });
    }
  }
});
