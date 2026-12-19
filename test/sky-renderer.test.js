import { test } from "node:test";
import assert from "node:assert/strict";

import { galaxyDrawsDustLane, galaxyDustAlphaForRadius } from "../src/render/sky.js";

test("galaxy dust lanes fade out for tiny rendered galaxies", () => {
  assert.equal(galaxyDustAlphaForRadius(6, 1), 0);

  const medium = galaxyDustAlphaForRadius(12, 1);
  const large = galaxyDustAlphaForRadius(22, 1);
  assert.ok(medium > 0 && medium < large);
  assert.ok(large <= 0.16);
});

test("galaxy dust lanes only draw on edge-on profiles", () => {
  assert.equal(galaxyDrawsDustLane("edge-on-spiral"), true);
  assert.equal(galaxyDrawsDustLane("spiral"), false);
  assert.equal(galaxyDrawsDustLane("barred-spiral"), false);
  assert.equal(galaxyDrawsDustLane("starburst"), false);
});
