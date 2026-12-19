import { test } from "node:test";
import assert from "node:assert/strict";

import { SPRITES, PALETTE } from "../src/render/sprites.js";
import { ENTITY, MAX_STAGE } from "../src/core/forest.js";

test("every sprite grid has equal-length, non-empty rows within each stage", () => {
  for (const [name, stages] of Object.entries(SPRITES)) {
    stages.forEach((rows, stage) => {
      assert.ok(rows.length > 0, `${name} stage ${stage} has rows`);
      const w = rows[0].length;
      assert.ok(w > 0, `${name} stage ${stage} is non-empty`);
      rows.forEach((row, i) => {
        assert.equal(row.length, w, `${name} stage ${stage} row ${i} width mismatch`);
      });
    });
  }
});

test("every sprite pixel is transparent or a known palette key", () => {
  for (const [name, stages] of Object.entries(SPRITES)) {
    stages.forEach((rows, stage) => {
      for (const row of rows) {
        for (const ch of row) {
          assert.ok(ch === "." || ch in PALETTE, `${name} stage ${stage}: '${ch}' missing from PALETTE`);
        }
      }
    });
  }
});

test("every plant type has sprites for all of its stages", () => {
  // Tulip renders via colour variants, not a plain 'tulip' key.
  const variantKeys = { tulip: ["tulip-red", "tulip-purple", "tulip-golden"] };
  for (const type of Object.values(ENTITY)) {
    const keys = variantKeys[type] ?? [type];
    for (const key of keys) {
      const stages = SPRITES[key];
      assert.ok(stages, `sprite exists for ${key}`);
      assert.ok(
        stages.length >= MAX_STAGE[type] + 1,
        `${key} has at least ${MAX_STAGE[type] + 1} stages`,
      );
    }
  }
});
