import { test } from "node:test";
import assert from "node:assert/strict";

import {
  SONGBIRD_INTERVALS,
  SONGBIRD_ROOT_HZ,
  forestCameraForViewport,
} from "../src/render/renderer.js";

test("songbird intervals are rooted on C4 and stay in the major-key set", () => {
  assert.equal(Math.round(SONGBIRD_ROOT_HZ * 1000) / 1000, 261.626);
  assert.deepEqual(SONGBIRD_INTERVALS, [2, 4, 5, 7, 9, 11, 12]);
});

test("big-sky camera lowers the horizon while keeping the forest field visible", () => {
  const normal = forestCameraForViewport(1280, 720, 1, 0);
  const bigSky = forestCameraForViewport(1280, 720, 1, 1);

  assert.ok(bigSky.groundTopY > normal.groundTopY + 75);
  assert.ok(bigSky.scale < normal.scale);
  assert.ok(bigSky.worldBottomY <= 720 - 10);
});
